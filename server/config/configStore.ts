import fs from 'fs';
import path from 'path';
import type { ChatQualitySettings } from '../../src/types/chat.ts';
import {
  DEFAULT_APP_ICON,
  DEFAULT_EMBLEMS,
  DEFAULT_FALCON_AVATAR_ICON,
  DEFAULT_FALCON_CHAT_BANNER,
  type EmblemsConfig
} from '../../src/utils/emblemsSystem.ts';
import {
  computeAppIconCacheVersion,
  isCustomAppIconUrl,
  resolveHeadIconLinks
} from '../../src/utils/appIconSync.ts';
import { dehydrateEmblemsConfigForIdb } from '../../src/utils/clientDeltaCache.ts';
import { DEFAULT_CHAT_QUALITY_SETTINGS, clampChatQualitySettings } from '../../src/utils/networkQualityEngine.ts';
import { DEFAULT_ROLES_CONFIG, evaluateRolePermission, type RoleDefinition } from '../../src/utils/permissions.ts';
import { getThemeLuminance, type ThemeFullStyle } from '../../src/constants/themeStyles.ts';
import { THEME_STYLES } from '../../src/constants/themeStylesMap.ts';
import { exportWatchTogetherStates, hydrateWatchTogetherStates, type WatchTogetherState } from '../audio/sfuAdapter.ts';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import { dataManager } from '../data/dataAdapter.ts';
import { clearAppIconRenderCache } from '../media/appIconBuilder.ts';
import {
  adminPanelUsers,
  computeVersionHash,
  DEFAULT_MONITORED_WORDS,
  DEFAULT_SEED_SHORTCUTS,
  getOrComputeCachedVersionHash,
  getRegisteredMember,
  getRegisteredMembersVersionString,
  getServerIo,
  invalidateConfigVersionCache,
  ROOT_DIR,
  roomPinnedMessages,
  roomPinnedMessagesMulti,
  roomPollsMap,
  roomSettingsMap,
  serverRuntimeHooks,
  serverState,
  users,
  wallPosts
} from '../state/serverState.ts';
import type {
  ChatRoom,
  ChatShortcut,
  CompiledChatShortcut,
  GeneralWelcomeSettings,
  GlobalAppearance,
  LikesThresholdSettings,
  MembershipDesignCatalog,
  MessageRetentionLimits,
  MonitorEvent,
  RecentLoginEntry,
  RolePermissions,
  RoomSettings,
  ServerSecuritySettings,
  StaffMemo,
  StoredRoomPoll
} from '../types.ts';
import { serverLogger as logger } from '../utils/logger.ts';
import { scheduleCompactLocalJsonMirror } from '../utils/passwordAndMediaUtils.ts';
import { clampMessageRetentionLimits, RETENTION_HARD_CAPS } from '../utils/retentionAndMediaPolicy.ts';
import { sanitizeText } from '../utils/textAndCssSanitizers.ts';

const ROOM_POLLS_COLLECTION = 'room_polls';
const ROOM_PINNED_COLLECTION = 'room_pinned_messages';
const WATCH_TOGETHER_COLLECTION = 'watch_together_states';

export function getRoleLevel(roleId?: string): number {
  if (!roleId) return 0;
  const clean = roleId.trim().toLowerCase();
  const found = serverState.rolesConfig.find((r) => r.id.toLowerCase() === clean);
  if (found) return found.level;
  if (clean === 'hassan') return 100000;
  if (clean === 'admin') return 100;
  if (clean === 'super') return 75;
  if (clean === 'member') return 50;
  if (clean === 'guest') return 10;
  return 20;
}

export function isSupremeHassan(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const r = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return typeof r === 'string' && r.trim().toLowerCase() === 'hassan';
}

export function isUsernameSupremeHassan(username?: string | null): boolean {
  if (!username || typeof username !== 'string') return false;
  const reg = getRegisteredMember(username.trim())?.member;
  return isSupremeHassan(reg?.role);
}

export function isStaffUser(user?: { role?: string } | null): boolean {
  if (!user) return false;
  return isSupremeHassan(user) || hasPermission(user.role, 'canAccessControlPanel');
}

export function emitToAuthorizedStaff(event: string, payload: unknown, requiredPerm?: string) {
  const io = getServerIo();
  for (const u of users) {
    if (isStaffUser(u) || (requiredPerm && hasPermission(u.role, requiredPerm))) {
      io.to(u.id).emit(event, payload);
    }
  }
  for (const [adminSocketId, u] of adminPanelUsers.entries()) {
    if (isStaffUser(u) || (requiredPerm && hasPermission(u.role, requiredPerm))) {
      io.to(adminSocketId).emit(event, payload);
    }
  }
}

export function getRoleDefinition(roleId?: string): RoleDefinition {
  const clean = (roleId || '').trim().toLowerCase();
  const found = serverState.rolesConfig.find((r) => r.id.toLowerCase() === clean);
  if (found) return found;
  return { id: roleId || 'guest', name: roleId || 'عضو', level: 10, badgeColor: 'bg-slate-600 text-white' };
}

export function saveRolesConfig() {
  try {
    const mergedMap = new Map<string, RoleDefinition>();
    DEFAULT_ROLES_CONFIG.forEach((r) => mergedMap.set(r.id.toLowerCase(), { ...r }));
    serverState.rolesConfig.forEach((r) => {
      if (r && r.id) mergedMap.set(r.id.toLowerCase(), r);
    });
    const sorted = Array.from(mergedMap.values()).sort((a, b) => b.level - a.level);
    serverState.rolesConfig.splice(0, serverState.rolesConfig.length, ...sorted);

    dataManager.saveRolesConfig(serverState.rolesConfig);
    dataManager.save('roles_config', serverState.rolesConfig);
    invalidateConfigVersionCache('roles');
    const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
    const localFile = path.join(localDir, 'roles_config.json');
    scheduleCompactLocalJsonMirror(localFile, serverState.rolesConfig);
  } catch (err) {
    logger.error('Error saving roles config:', err);
  }
}

export function loadRolesConfig() {
  try {
    const parsed = dataManager.loadRolesConfigSync<RoleDefinition[]>([]);
    let sourceList: RoleDefinition[] = [];
    if (Array.isArray(parsed) && parsed.length > 0) {
      sourceList = parsed;
    } else {
      const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
      const localFile = path.join(localDir, 'roles_config.json');
      if (fs.existsSync(localFile)) {
        const raw = fs.readFileSync(localFile, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data) && data.length > 0) {
          sourceList = data;
        }
      }
    }

    const mergedMap = new Map<string, RoleDefinition>();
    DEFAULT_ROLES_CONFIG.forEach((r) => mergedMap.set(r.id.toLowerCase(), { ...r }));
    sourceList.forEach((r) => {
      if (r && r.id) {
        const cleanId = r.id.toLowerCase();
        const existingDefault = mergedMap.get(cleanId);
        if (existingDefault && existingDefault.isSystem) {
          mergedMap.set(cleanId, {
            ...existingDefault,
            ...r,
            id: cleanId,
            isSystem: true
          });
        } else {
          mergedMap.set(cleanId, {
            ...r,
            id: cleanId,
            level: typeof r.level === 'number' ? r.level : parseInt(String(r.level)) || 20
          });
        }
      }
    });

    const sorted = Array.from(mergedMap.values()).sort((a, b) => b.level - a.level);
    serverState.rolesConfig.splice(0, serverState.rolesConfig.length, ...sorted);
  } catch (err) {
    logger.error('Error loading roles config:', err);
  }
}

export function hasPermission(roleId?: string, permKey?: string): boolean {
  return evaluateRolePermission(roleId, permKey, serverState.rolePermissions, serverState.rolesConfig);
}

export function saveRolePermissions() {
  invalidateConfigVersionCache('roles');
  try {
    dataManager.saveRolePermissions(serverState.rolePermissions);
  } catch (err) {
    logger.error('Error saving role permissions:', err);
  }
}

export function loadRolePermissions() {
  try {
    const parsed = dataManager.loadRolePermissionsSync<Record<string, RolePermissions>>(serverState.rolePermissions);
    if (parsed && typeof parsed === 'object') {
      Object.assign(serverState.rolePermissions, parsed);
      for (const r of ['hassan', 'admin', 'super', 'member', 'guest']) {
        if (serverState.rolePermissions[r]) {
          const isStaff = r === 'hassan' || r === 'admin' || r === 'super';
          if (serverState.rolePermissions[r].canGhostLogin === undefined) {
            serverState.rolePermissions[r].canGhostLogin = isStaff;
          }
          if (serverState.rolePermissions[r].canUseAvatarFrame === undefined) {
            serverState.rolePermissions[r].canUseAvatarFrame = isStaff;
          }
          if (serverState.rolePermissions[r].canUseMemberBg === undefined) {
            serverState.rolePermissions[r].canUseMemberBg = isStaff;
          }
          if (serverState.rolePermissions[r].canEditRoomBanner === undefined) {
            serverState.rolePermissions[r].canEditRoomBanner = isStaff;
          }
          if (serverState.rolePermissions[r].canManageMembershipCatalog === undefined) {
            serverState.rolePermissions[r].canManageMembershipCatalog = isStaff;
          }
          if (serverState.rolePermissions[r].canWatchTogether === undefined) {
            serverState.rolePermissions[r].canWatchTogether = isStaff;
          }
          if (serverState.rolePermissions[r].canPullWatchTogether === undefined) {
            serverState.rolePermissions[r].canPullWatchTogether = isStaff;
          }
        }
      }
    }
  } catch (err) {
    logger.error('Error loading role permissions:', err);
  }
}

export function rebuildCompiledShortcuts() {
  const sorted = [...serverState.chatShortcuts].sort((a, b) => (b.trigger?.length || 0) - (a.trigger?.length || 0));
  const next: CompiledChatShortcut[] = [];
  for (const sc of sorted) {
    const trigger = sc.trigger?.trim();
    if (!trigger || !sc.replacement) continue;
    let regex: RegExp | null;
    try {
      const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regex = new RegExp(`(^|[\\s،,.:;!؟?\\-_"'\`()[\\]{}«»])(${escaped})($|[\\s،,.:;!؟?\\-_"'\`()[\\]{}«»])`, 'g');
    } catch {
      regex = null;
    }
    next.push({ trigger, replacement: sc.replacement, regex });
  }
  serverState.compiledShortcuts = next;
}

export function saveShortcuts() {
  rebuildCompiledShortcuts();
  invalidateConfigVersionCache('shortcuts');
  try {
    dataManager.saveShortcuts(serverState.chatShortcuts);
  } catch (err) {
    logger.error('Error saving shortcuts:', err);
  }
}

export function loadShortcuts() {
  try {
    const parsed = dataManager.loadShortcutsSync<ChatShortcut[]>(DEFAULT_SEED_SHORTCUTS);
    if (Array.isArray(parsed) && parsed.length > 0) {
      serverState.chatShortcuts = parsed;
      rebuildCompiledShortcuts();
      return;
    }
  } catch (err) {
    logger.error('Error loading shortcuts:', err);
  }
  serverState.chatShortcuts = DEFAULT_SEED_SHORTCUTS;
  saveShortcuts();
}

export function expandShortcuts(rawText: string): string {
  if (!rawText || serverState.compiledShortcuts.length === 0) return rawText;
  let result = rawText;

  for (let i = 0; i < serverState.compiledShortcuts.length; i++) {
    const sc = serverState.compiledShortcuts[i];
    if (result.trim() === sc.trigger) {
      result = sc.replacement;
      continue;
    }
    if (sc.regex) {
      sc.regex.lastIndex = 0;
      result = result.replace(sc.regex, `$1${sc.replacement}$3`);
    } else if (result.includes(sc.trigger)) {
      result = result.split(sc.trigger).join(sc.replacement);
    }
  }

  return result;
}

export function getRoomSettings(roomId: string): RoomSettings {
  if (!roomSettingsMap[roomId]) {
    roomSettingsMap[roomId] = {
      isChatLocked: false,
      slowModeSeconds: 0,
      isVoiceLocked: false,
      showDeletedNotice: false,
      pinnedTopic: '',
      welcomeMessage: '',
      welcomeEnabled: true,
      wallpaper: 'default'
    };
  }
  return roomSettingsMap[roomId];
}

export function loadRoomPinnedMessages() {
  try {
    const saved = dataManager.loadSync<Record<string, Array<{ id: string; username: string; text: string; pinnedBy?: string; pinnedAt: number }>>>(
      ROOM_PINNED_COLLECTION,
      {}
    );
    Object.keys(roomPinnedMessages).forEach((k) => {
      delete roomPinnedMessages[k];
    });
    Object.keys(roomPinnedMessagesMulti).forEach((k) => {
      delete roomPinnedMessagesMulti[k];
    });
    if (saved && typeof saved === 'object') {
      for (const [roomId, list] of Object.entries(saved)) {
        if (!Array.isArray(list)) continue;
        const cleaned = list
          .filter((p) => p && typeof p.id === 'string' && typeof p.username === 'string')
          .slice(0, 3);
        if (cleaned.length > 0) {
          roomPinnedMessagesMulti[roomId] = cleaned;
          const top = cleaned[0];
          roomPinnedMessages[roomId] = { id: top.id, username: top.username, text: top.text || '' };
        }
      }
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading room pinned messages:', err);
  }
}

export function saveRoomPinnedMessages(opts: { roomId?: string; skipClusterSync?: boolean } = {}) {
  try {
    const obj: Record<string, Array<{ id: string; username: string; text: string; pinnedBy?: string; pinnedAt: number }>> = {};
    for (const [roomId, list] of Object.entries(roomPinnedMessagesMulti)) {
      if (Array.isArray(list) && list.length > 0) {
        obj[roomId] = list.slice(0, 3);
      }
    }
    dataManager.save(ROOM_PINNED_COLLECTION, obj).catch(() => {});
    if (!opts.skipClusterSync && opts.roomId && sharedClusterStore.getStatus().redisConnected) {
      void sharedClusterStore.syncClusterRoomPinned(
        opts.roomId,
        (roomPinnedMessagesMulti[opts.roomId] || []) as unknown as Array<Record<string, unknown>>
      );
    }
  } catch (err) {
    logger.error('[Data Layer] Error saving room pinned messages:', err);
  }
}

export function loadRoomPolls() {
  try {
    const saved = dataManager.loadSync<Record<string, StoredRoomPoll[]>>(ROOM_POLLS_COLLECTION, {});
    roomPollsMap.clear();
    if (saved && typeof saved === 'object') {
      const now = Date.now();
      const staleCutoff = now - 7 * 24 * 60 * 60 * 1000;
      for (const [roomId, list] of Object.entries(saved)) {
        if (!Array.isArray(list)) continue;
        const cleaned = list
          .filter((p) => p && typeof p.id === 'string' && typeof p.question === 'string' && (p.createdAt || now) > staleCutoff)
          .slice(0, 3);
        if (cleaned.length > 0) roomPollsMap.set(roomId, cleaned);
      }
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading room polls:', err);
  }
}

export function saveRoomPolls(opts: { skipClusterSync?: boolean } = {}) {
  try {
    const obj: Record<string, StoredRoomPoll[]> = {};
    for (const [roomId, list] of roomPollsMap.entries()) {
      if (Array.isArray(list) && list.length > 0) {
        obj[roomId] = list.slice(0, 3);
      }
    }
    dataManager.save(ROOM_POLLS_COLLECTION, obj).catch(() => {});
    if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      for (const [roomId, list] of roomPollsMap.entries()) {
        void sharedClusterStore.syncClusterRoomPolls(
          roomId,
          list as unknown as Array<Record<string, unknown>>
        );
      }
    }
  } catch (err) {
    logger.error('[Data Layer] Error saving room polls:', err);
  }
}

export function loadWatchTogetherStates() {
  try {
    const saved = dataManager.loadSync<Record<string, WatchTogetherState>>(WATCH_TOGETHER_COLLECTION, {});
    hydrateWatchTogetherStates(saved);
  } catch (err) {
    logger.error('[Data Layer] Error loading Watch Together states:', err);
  }
}

export function saveWatchTogetherStates() {
  try {
    dataManager.save(WATCH_TOGETHER_COLLECTION, exportWatchTogetherStates()).catch(() => {});
  } catch (err) {
    logger.error('[Data Layer] Error saving Watch Together states:', err);
  }
}

export function isEphemeralRoomsEnabled(): boolean {
  return serverState.messageRetentionLimits.ephemeralRoomsMode !== false;
}

export function isEphemeralPrivateEnabled(): boolean {
  return serverState.messageRetentionLimits.ephemeralPrivateMode !== false;
}

export function saveMessageRetentionLimits() {
  invalidateConfigVersionCache('retentionLimits');
  try {
    dataManager.save('message_retention_limits', serverState.messageRetentionLimits);
    if (!dataManager.isCloudConnected()) {
      const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
      const localFile = path.join(localDir, 'message_retention_limits.json');
      scheduleCompactLocalJsonMirror(localFile, serverState.messageRetentionLimits);
    }
  } catch (err) {
    logger.error('Error saving message retention limits:', err);
  }
}

export function loadMessageRetentionLimits() {
  try {
    const parsed = dataManager.loadSync<Partial<MessageRetentionLimits>>(
      'message_retention_limits',
      serverState.messageRetentionLimits
    );
    if (parsed && typeof parsed === 'object') {
      const clamped = clampMessageRetentionLimits(parsed, serverState.messageRetentionLimits);
      Object.assign(serverState.messageRetentionLimits, clamped);
    }
  } catch (err) {
    logger.error('Error loading message retention limits:', err);
  }
}

export async function saveEmblems(): Promise<void> {
  invalidateConfigVersionCache('emblems');
  try {
    await dataManager.saveEmblems(serverState.emblemsConfig);
  } catch (err) {
    logger.error('Error saving emblems:', err);
    throw err;
  }
}

export function loadEmblems() {
  try {
    const parsed = dataManager.loadEmblemsSync<EmblemsConfig>({
      items: DEFAULT_EMBLEMS,
      emojiSize: 'default',
      falconChatBanner: DEFAULT_FALCON_CHAT_BANNER,
      falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON,
      appIconUrl: DEFAULT_APP_ICON
    });
    if (parsed && Array.isArray(parsed.items)) {
      const stripLocalhostOrigin = (val?: string) =>
        typeof val === 'string' && val.includes('localhost:3000')
          ? val.replace(/^https?:\/\/localhost:3000/i, '')
          : val;
      Object.assign(serverState.emblemsConfig, {
        items: parsed.items,
        emojiSize: parsed.emojiSize || 'default',
        falconChatBanner: stripLocalhostOrigin(parsed.falconChatBanner) || DEFAULT_FALCON_CHAT_BANNER,
        falconAvatarIcon: stripLocalhostOrigin(parsed.falconAvatarIcon) || DEFAULT_FALCON_AVATAR_ICON,
        appIconUrl: stripLocalhostOrigin(parsed.appIconUrl) || DEFAULT_APP_ICON
      });
      if (serverState.emblemsConfig.falconChatBanner && !serverState.globalAppearance.bannerUrl) {
        serverState.globalAppearance.bannerUrl = serverState.emblemsConfig.falconChatBanner;
      }
      if (serverState.emblemsConfig.falconAvatarIcon && !serverState.globalAppearance.logoUrl) {
        serverState.globalAppearance.logoUrl = serverState.emblemsConfig.falconAvatarIcon;
      }
      if (
        serverState.emblemsConfig.appIconUrl &&
        (!serverState.globalAppearance.appIconUrl || serverState.globalAppearance.appIconUrl === DEFAULT_APP_ICON)
      ) {
        serverState.globalAppearance.appIconUrl = serverState.emblemsConfig.appIconUrl;
      }
      clearAppIconRenderCache();
      return;
    }
  } catch (err) {
    logger.error('Error loading emblems:', err);
  }
  Object.assign(serverState.emblemsConfig, {
    items: DEFAULT_EMBLEMS,
    emojiSize: 'default',
    falconChatBanner: DEFAULT_FALCON_CHAT_BANNER,
    falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON,
    appIconUrl: DEFAULT_APP_ICON
  });
  void saveEmblems();
}

export function saveGeneralWelcome() {
  invalidateConfigVersionCache('appearance');
  try {
    dataManager.saveGeneralWelcome(serverState.generalWelcomeSettings);
  } catch (err) {
    logger.error('Error saving general welcome:', err);
  }
}

export function loadGeneralWelcome() {
  try {
    const parsed = dataManager.loadGeneralWelcomeSync<Partial<GeneralWelcomeSettings>>(serverState.generalWelcomeSettings);
    if (parsed && typeof parsed === 'object') {
      serverState.generalWelcomeSettings = { ...serverState.generalWelcomeSettings, ...parsed };
    }
  } catch (err) {
    logger.error('Error loading general welcome:', err);
  }
}

export async function saveGlobalAppearance(opts?: { skipClusterSync?: boolean }): Promise<void> {
  invalidateConfigVersionCache('appearance');
  try {
    await dataManager.saveGlobalAppearance(serverState.globalAppearance);
    if (!opts?.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      void sharedClusterStore.syncClusterGlobalAppearance(
        serverState.globalAppearance as unknown as Record<string, unknown>
      );
    }
  } catch (err) {
    logger.error('Error saving global appearance:', err);
    throw err;
  }
}

export function loadGlobalAppearance() {
  try {
    const parsed = dataManager.loadGlobalAppearanceSync<Partial<GlobalAppearance>>(serverState.globalAppearance);
    if (parsed && typeof parsed === 'object') {
      serverState.globalAppearance = { ...serverState.globalAppearance, ...parsed };
      if (serverState.globalAppearance.bannerUrl && serverState.globalAppearance.bannerUrl.includes('localhost:3000')) {
        serverState.globalAppearance.bannerUrl = serverState.globalAppearance.bannerUrl.replace(/^https?:\/\/localhost:3000/i, '');
      }
      if (serverState.globalAppearance.logoUrl && serverState.globalAppearance.logoUrl.includes('localhost:3000')) {
        serverState.globalAppearance.logoUrl = serverState.globalAppearance.logoUrl.replace(/^https?:\/\/localhost:3000/i, '');
      }
      if (serverState.globalAppearance.appIconUrl && serverState.globalAppearance.appIconUrl.includes('localhost:3000')) {
        serverState.globalAppearance.appIconUrl = serverState.globalAppearance.appIconUrl.replace(/^https?:\/\/localhost:3000/i, '');
      }
      if (!serverState.globalAppearance.appIconUrl) {
        serverState.globalAppearance.appIconUrl = serverState.emblemsConfig.appIconUrl || DEFAULT_APP_ICON;
      }
      clearAppIconRenderCache();
      serverState.globalAppearance.memberBannerScale =
        typeof serverState.globalAppearance.memberBannerScale === 'number' &&
        Number.isFinite(serverState.globalAppearance.memberBannerScale)
          ? Math.max(60, Math.min(240, Math.round(serverState.globalAppearance.memberBannerScale)))
          : 100;
      serverState.globalAppearance.memberAvatarScale =
        typeof serverState.globalAppearance.memberAvatarScale === 'number' &&
        Number.isFinite(serverState.globalAppearance.memberAvatarScale)
          ? Math.max(60, Math.min(240, Math.round(serverState.globalAppearance.memberAvatarScale)))
          : 100;
    }
  } catch (err) {
    logger.error('Error loading global appearance:', err);
  }
}

export async function saveMembershipDesignCatalog(): Promise<void> {
  invalidateConfigVersionCache('membershipCatalog');
  try {
    await dataManager.save('membership_design_catalog', serverState.membershipDesignCatalog);
  } catch (err) {
    logger.error('Error saving membership design catalog:', err);
    throw err;
  }
}

export function loadMembershipDesignCatalog() {
  try {
    const parsed = dataManager.loadSync<Partial<MembershipDesignCatalog>>(
      'membership_design_catalog',
      serverState.membershipDesignCatalog
    );
    if (parsed && typeof parsed === 'object') {
      serverState.membershipDesignCatalog.customFrames = Array.isArray(parsed.customFrames) ? parsed.customFrames : [];
      serverState.membershipDesignCatalog.customBgs = Array.isArray(parsed.customBgs) ? parsed.customBgs : [];
      serverState.membershipDesignCatalog.deletedPresetFrameIds = Array.isArray(parsed.deletedPresetFrameIds)
        ? parsed.deletedPresetFrameIds
        : [];
      serverState.membershipDesignCatalog.deletedPresetBgIds = Array.isArray(parsed.deletedPresetBgIds)
        ? parsed.deletedPresetBgIds
        : [];
    }
  } catch (err) {
    logger.error('Error loading membership design catalog:', err);
  }
}

export async function saveChatQualitySettings(): Promise<void> {
  invalidateConfigVersionCache('quality');
  try {
    await dataManager.save('chat_quality_settings', serverState.chatQualitySettings);
  } catch (err) {
    logger.error('Error saving chat quality settings:', err);
  }
}

export function loadChatQualitySettings() {
  try {
    const parsed = dataManager.loadSync<Partial<ChatQualitySettings>>(
      'chat_quality_settings',
      serverState.chatQualitySettings
    );
    if (parsed && typeof parsed === 'object') {
      serverState.chatQualitySettings = clampChatQualitySettings(parsed, DEFAULT_CHAT_QUALITY_SETTINGS);
      dataManager.setBatchWriteIntervalMs(serverState.chatQualitySettings.dbBatchWriteMs);
    }
  } catch (err) {
    logger.error('Error loading chat quality settings:', err);
  }
}

const BOOT_DECORATIVE_FONT_CSS: Record<string, string> = {
  Almarai: '/fonts/almarai.css',
  Amiri: '/fonts/amiri.css',
  'Aref Ruqaa': '/fonts/aref-ruqaa.css',
  'Noto Naskh Arabic': '/fonts/noto-naskh-arabic.css',
  Tajawal: '/fonts/tajawal.css'
};

function resolveBootThemeStyleMetadata(
  themeId: string,
  customThemesList: GlobalAppearance['customThemes']
) {
  const customMatch = Array.isArray(customThemesList)
    ? customThemesList.find((ct) => ct && ct.id === themeId)
    : undefined;
  if (customMatch?.colors) {
    const appBgHex = customMatch.colors.appBg || customMatch.colors.chatBg || '#070b13';
    const lum = getThemeLuminance(appBgHex);
    return {
      bootBgHex: appBgHex,
      isDarkBoot: lum <= 0.45,
      customCssVars: {
        '--ct-app-bg': customMatch.colors.appBg,
        '--ct-app-text': customMatch.colors.appText,
        '--ct-chat-bg': customMatch.colors.chatBg,
        '--ct-header-bg': customMatch.colors.headerBg,
        '--ct-header-text': customMatch.colors.headerText,
        '--ct-header-border': customMatch.colors.headerBorder,
        '--ct-subheader-bg': customMatch.colors.subHeaderBg,
        '--ct-subheader-text': customMatch.colors.subHeaderText,
        '--ct-bottom-bg': customMatch.colors.bottomBarBg,
        '--ct-bottom-text': customMatch.colors.bottomBarText,
        '--ct-input-bg': customMatch.colors.inputBarBg,
        '--ct-field-bg': customMatch.colors.fieldBg,
        '--ct-field-text': customMatch.colors.fieldText,
        '--ct-field-border': customMatch.colors.fieldBorder,
        '--ct-bubble-bg': customMatch.colors.bubbleBg,
        '--ct-bubble-border': customMatch.colors.bubbleBorder,
        '--ct-accent-text': customMatch.colors.accentText,
        '--ct-btn-bg': customMatch.colors.primaryBtnBg,
        '--ct-btn-text': customMatch.colors.primaryBtnText,
        '--ct-drawer-bg': customMatch.colors.drawerBg,
        '--ct-card-bg': customMatch.colors.cardBg,
        '--ct-card-border': customMatch.colors.cardBorder
      }
    };
  }
  const builtIn = THEME_STYLES[themeId] || THEME_STYLES['pearl-gray-calm'];
  const appBgHex = builtIn?.bgColorHex || '#070b13';
  const isDarkBoot = builtIn ? getThemeLuminance(builtIn) <= 0.45 : true;
  return { bootBgHex: appBgHex, isDarkBoot, customCssVars: null };
}

function serializeBootJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function getBuiltInThemeStyle(themeId?: string): ThemeFullStyle | undefined {
  const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
  if (!cleanId) return undefined;
  const isCustomTheme =
    Array.isArray(serverState.globalAppearance.customThemes) &&
    serverState.globalAppearance.customThemes.some((ct) => ct && ct.id === cleanId);
  if (isCustomTheme) return undefined;
  return THEME_STYLES[cleanId];
}

export function buildGlobalAppearanceSyncPayload() {
  const activeThemeStyle = getBuiltInThemeStyle(serverState.globalAppearance.theme || 'pearl-gray-calm');
  return {
    ...serverState.globalAppearance,
    ...(activeThemeStyle ? { activeThemeStyle } : {})
  };
}

export function buildInitialAppearancePayload() {
  const banner = serverState.globalAppearance.bannerUrl || serverState.emblemsConfig.falconChatBanner || DEFAULT_FALCON_CHAT_BANNER;
  const logo = serverState.globalAppearance.logoUrl || serverState.emblemsConfig.falconAvatarIcon || DEFAULT_FALCON_AVATAR_ICON;
  const appIconUrl = serverState.globalAppearance.appIconUrl || serverState.emblemsConfig.appIconUrl || DEFAULT_APP_ICON;
  const appIconVersion = computeAppIconCacheVersion(appIconUrl);
  const resolvedTheme = serverState.globalAppearance.theme || 'pearl-gray-calm';
  const resolvedFontFamily = serverState.globalAppearance.fontFamily || 'Cairo';
  const resolvedFontWeight = serverState.globalAppearance.fontWeight || 'default';
  const customThemesList = Array.isArray(serverState.globalAppearance.customThemes)
    ? serverState.globalAppearance.customThemes
    : [];
  const bootStyleMeta = resolveBootThemeStyleMetadata(resolvedTheme, customThemesList);
  const activeThemeStyle = getBuiltInThemeStyle(resolvedTheme);
  const versions = getConfigVersionsSnapshot();

  return {
    success: true,
    appearanceVersion: versions.appearance,
    emblemsVersion: versions.emblems,
    rolesVersion: versions.roles,
    qualityVersion: versions.quality,
    bannerUrl: banner,
    logoUrl: logo,
    appIconUrl,
    appIconVersion,
    theme: resolvedTheme,
    ...(activeThemeStyle ? { activeThemeStyle } : {}),
    fontFamily: resolvedFontFamily,
    fontWeight: resolvedFontWeight,
    wallpaper: serverState.globalAppearance.wallpaper || 'default',
    bubbleStyle: serverState.globalAppearance.bubbleStyle || 'modern',
    customThemes: customThemesList,
    memberBannerScale: serverState.globalAppearance.memberBannerScale ?? 100,
    memberAvatarScale: serverState.globalAppearance.memberAvatarScale ?? 100,
    generalWelcome: serverState.generalWelcomeSettings,
    marqueeTicker: serverState.serverSecurity.marqueeTicker,
    rolesConfig: serverState.rolesConfig,
    rolePermissions: serverState.rolePermissions,
    likesSettings: serverState.likesSettings,
    chatQualitySettings: serverState.chatQualitySettings,
    dehydratedEmblems: dehydrateEmblemsConfigForIdb(serverState.emblemsConfig),
    bootBgHex: bootStyleMeta.bootBgHex,
    isDarkBoot: bootStyleMeta.isDarkBoot,
    customCssVars: bootStyleMeta.customCssVars
  };
}

export function injectBootAppearanceIntoHtml(html: string): string {
  if (!html || !html.includes('</head>')) return html;
  const payload = buildInitialAppearancePayload();
  let updatedHtml = html;
  if (isCustomAppIconUrl(payload.appIconUrl)) {
    const links = resolveHeadIconLinks(payload.appIconUrl, payload.appIconVersion);
    updatedHtml = updatedHtml
      .replace(
        /<link\s+rel="icon"[^>]*href="\/favicon\.svg"[^>]*\/?>/i,
        `<link rel="icon" type="${links.iconType}" href="${links.iconHref}" />`
      )
      .replace(
        /<link\s+rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"[^>]*\/?>/i,
        `<link rel="apple-touch-icon" href="${links.appleTouchHref}" />`
      )
      .replace(
        /<link\s+rel="manifest"[^>]*href="\/manifest\.webmanifest"[^>]*\/?>/i,
        `<link rel="manifest" href="${links.manifestHref}" />`
      );
  }
  const decorativeCssHref = BOOT_DECORATIVE_FONT_CSS[payload.fontFamily];
  const fontLinkTag = decorativeCssHref
    ? `<link rel="stylesheet" href="${decorativeCssHref}" data-chathassan-font="${payload.fontFamily.replace(/"/g, '&quot;')}" />`
    : '';
  const safeJson = serializeBootJsonForInlineScript(payload);
  const bootDataTag = `<script id="__chathassan_boot__" type="application/json">${safeJson}</script>`;
  const injection = `${fontLinkTag}${bootDataTag}`;
  const bootScriptMarker = '<script src="/boot-viewport.js"';
  if (updatedHtml.includes(bootScriptMarker)) {
    return updatedHtml.replace(bootScriptMarker, `${injection}${bootScriptMarker}`);
  }
  return updatedHtml.replace('</head>', `${injection}</head>`);
}

export function saveMonitoredWords() {
  try {
    const snapshot = [...serverState.monitoredWords];
    dataManager.saveMonitoredWords(snapshot);
    if (!dataManager.isCloudConnected()) {
      const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
      const localFile = path.join(localDir, 'monitored_words.json');
      scheduleCompactLocalJsonMirror(localFile, snapshot);
    }
  } catch (err) {
    logger.error('Error saving monitored words:', err);
  }
}

export function loadMonitoredWords() {
  try {
    const parsed = dataManager.loadMonitoredWordsSync<string[] | null>(null);
    if (Array.isArray(parsed)) {
      serverState.monitoredWords = Array.from(
        new Set(
          parsed
            .map((w) => (typeof w === 'string' ? w.trim() : ''))
            .filter(Boolean)
        )
      );
    } else {
      serverState.monitoredWords = [...DEFAULT_MONITORED_WORDS];
    }
  } catch (err) {
    logger.error('Error loading monitored words:', err);
  }
}

export function saveServerSecurity() {
  invalidateConfigVersionCache('serverSecurity');
  try {
    dataManager.saveServerSecurity(serverState.serverSecurity);
  } catch (err) {
    logger.error('Error saving server security:', err);
  }
}

export function loadServerSecurity() {
  try {
    const parsed = dataManager.loadServerSecuritySync<Partial<ServerSecuritySettings>>(serverState.serverSecurity);
    if (parsed && typeof parsed === 'object') {
      serverState.serverSecurity = { ...serverState.serverSecurity, ...parsed };
    }
  } catch (err) {
    logger.error('Error loading server security:', err);
  }
}

export function saveLikesSettings() {
  invalidateConfigVersionCache('appearance');
  try {
    dataManager.saveLikesSettings(serverState.likesSettings);
  } catch (err) {
    logger.error('Error saving likes settings:', err);
  }
}

export function loadLikesSettings() {
  try {
    const parsed = dataManager.loadLikesSettingsSync<Partial<LikesThresholdSettings>>(serverState.likesSettings);
    if (parsed && typeof parsed === 'object') {
      serverState.likesSettings = { ...serverState.likesSettings, ...parsed };
    }
  } catch (err) {
    logger.error('Error loading likes settings:', err);
  }
}

export function saveStaffMemos() {
  try {
    dataManager.saveStaffMemos(serverState.staffMemos);
  } catch (err) {
    logger.error('Error saving staff memos:', err);
  }
}

export function loadStaffMemos() {
  try {
    const parsed = dataManager.loadStaffMemosSync<StaffMemo[]>(serverState.staffMemos);
    if (Array.isArray(parsed) && parsed.length > 0) {
      serverState.staffMemos = parsed;
    }
  } catch (err) {
    logger.error('Error loading staff memos:', err);
  }
}

export function saveChatRooms() {
  try {
    invalidateConfigVersionCache('rooms');
    dataManager.saveChatRooms(serverState.chatRooms);
    void sharedClusterStore.syncClusterRooms(serverState.chatRooms as unknown as Array<Record<string, unknown>>);
  } catch (err) {
    logger.error('Error saving chat rooms:', err);
  }
}

export function loadChatRooms() {
  try {
    const parsed = dataManager.loadChatRoomsSync<ChatRoom[]>(serverState.chatRooms);
    if (Array.isArray(parsed) && parsed.length > 0) {
      serverState.chatRooms.splice(0, serverState.chatRooms.length, ...parsed);
      invalidateConfigVersionCache('rooms');
    }
  } catch (err) {
    logger.error('Error loading chat rooms:', err);
  }
}

export function saveRoomSettings(opts: { roomId?: string; skipClusterSync?: boolean } = {}) {
  try {
    dataManager.saveRoomSettings(roomSettingsMap);
    if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
      if (opts.roomId) {
        const val = roomSettingsMap[opts.roomId] || null;
        void sharedClusterStore.syncClusterRoomSettings(
          opts.roomId,
          val as unknown as Record<string, unknown> | null
        );
      } else {
        for (const [roomId, settings] of Object.entries(roomSettingsMap)) {
          void sharedClusterStore.syncClusterRoomSettings(
            roomId,
            settings as unknown as Record<string, unknown>
          );
        }
      }
    }
  } catch (err) {
    logger.error('Error saving room settings:', err);
  }
}

export function loadRoomSettings() {
  try {
    const parsed = dataManager.loadRoomSettingsSync<Record<string, RoomSettings>>(roomSettingsMap);
    if (parsed && typeof parsed === 'object') {
      Object.assign(roomSettingsMap, parsed);
    }
  } catch (err) {
    logger.error('Error loading room settings:', err);
  }
}

export function findRoomDefinition(roomInput?: string): ChatRoom | undefined {
  const clean = typeof roomInput === 'string' ? sanitizeText(roomInput) : '';
  if (!clean) return undefined;
  const lower = clean.toLowerCase();
  return (
    serverState.chatRooms.find((r) => r.id === clean) ||
    serverState.chatRooms.find((r) => r.id.trim().toLowerCase() === lower) ||
    serverState.chatRooms.find((r) => r.name.trim().toLowerCase() === lower)
  );
}

export function resolveCanonicalRoomId(roomInput?: string): string | null {
  const clean = typeof roomInput === 'string' ? sanitizeText(roomInput) : '';
  if (!clean) return null;
  if (clean === 'خارج الغرف') return 'خارج الغرف';
  const found = findRoomDefinition(clean);
  return found ? found.id : null;
}

export function getPublicServerSecurity(sec: ServerSecuritySettings) {
  return {
    marqueeTicker: sec.marqueeTicker,
    guestsAllowed: sec.guestsAllowed,
    emergencyLockdown: sec.emergencyLockdown,
    blockExternalLinks: sec.blockExternalLinks,
    offlineGraceSeconds: sec.offlineGraceSeconds ?? 60,
    micGraceSeconds: sec.micGraceSeconds ?? 90,
    awayDelaySeconds: sec.awayDelaySeconds ?? 120,
    reconnectBannerDelaySeconds: sec.reconnectBannerDelaySeconds ?? 10,
    waitingRoomMode: sec.waitingRoomMode || 'off',
    waitingRoomWelcomeMessage: sec.waitingRoomWelcomeMessage || '',
    waitingRoomAutoApproveSeconds: sec.waitingRoomAutoApproveSeconds || 0
  };
}

export function saveAuditLogs(immediate = false) {
  if (immediate) {
    if (serverState.auditSaveTimer) {
      clearTimeout(serverState.auditSaveTimer);
      serverState.auditSaveTimer = null;
    }
    try {
      const boundedLogs = serverState.monitorLogs.slice(0, RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP);
      dataManager.saveAuditLogs(boundedLogs);
      if (!dataManager.isCloudConnected()) {
        const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
        const localFile = path.join(localDir, 'admin_audit_logs.json');
        scheduleCompactLocalJsonMirror(localFile, boundedLogs, true);
      }
    } catch (err) {
      logger.error('Error saving persistent audit logs immediately:', err);
    }
    return;
  }
  if (serverState.auditSaveTimer) return;
  serverState.auditSaveTimer = setTimeout(() => {
    serverState.auditSaveTimer = null;
    try {
      const boundedLogs = serverState.monitorLogs.slice(0, RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP);
      dataManager.saveAuditLogs(boundedLogs);
      if (!dataManager.isCloudConnected()) {
        const localDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || ROOT_DIR;
        const localFile = path.join(localDir, 'admin_audit_logs.json');
        scheduleCompactLocalJsonMirror(localFile, boundedLogs);
      }
    } catch (err) {
      logger.error('Error saving persistent audit logs:', err);
    }
  }, 1000);
}

export function loadAuditLogs() {
  try {
    const data = dataManager.loadAuditLogsSync<MonitorEvent[]>([]);
    if (Array.isArray(data)) {
      serverState.monitorLogs.splice(
        0,
        serverState.monitorLogs.length,
        ...data.slice(0, RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP)
      );
      return;
    }
  } catch (err) {
    logger.error('Error loading persistent audit logs:', err);
  }
  serverState.monitorLogs.splice(0, serverState.monitorLogs.length);
}

export function saveRecentLogins() {
  try {
    dataManager.saveRecentLogins(serverState.recentLogins);
  } catch (err) {
    logger.error('[Data Layer] Error saving recent logins:', err);
  }
}

export function loadRecentLogins() {
  try {
    const data = dataManager.loadRecentLoginsSync<RecentLoginEntry[]>([]);
    if (Array.isArray(data) && data.length > 0) {
      serverState.recentLogins.splice(0, serverState.recentLogins.length, ...data.slice(0, 10));
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading recent logins:', err);
  }
}

export function bumpWallVersion() {
  serverState.wallVersionCounter += 1;
}

export function getWallVersionString(): string {
  const topId = wallPosts[0]?.id || 'empty';
  return `${wallPosts.length}:${serverState.wallVersionCounter}:${topId}`;
}

export function getWallMetaSnapshot() {
  return {
    count: wallPosts.length,
    latestTimestamp: wallPosts[0]?.timestamp || 0,
    unreadHintTimestamps: wallPosts.slice(0, 50).map((p) => p.timestamp || 0),
    version: getWallVersionString()
  };
}

export function getConfigVersionsSnapshot() {
  const roomStats = serverRuntimeHooks.getRoomStatistics();
  const recent = serverRuntimeHooks.getRecentLogins();
  const publicSec = {
    marqueeTicker: serverState.serverSecurity.marqueeTicker,
    guestsAllowed: serverState.serverSecurity.guestsAllowed,
    emergencyLockdown: serverState.serverSecurity.emergencyLockdown,
    blockExternalLinks: serverState.serverSecurity.blockExternalLinks,
    offlineGraceSeconds: serverState.serverSecurity.offlineGraceSeconds ?? 60,
    micGraceSeconds: serverState.serverSecurity.micGraceSeconds ?? 90,
    awayDelaySeconds: serverState.serverSecurity.awayDelaySeconds ?? 120,
    reconnectBannerDelaySeconds: serverState.serverSecurity.reconnectBannerDelaySeconds ?? 10,
    likeCooldownSeconds: serverState.serverSecurity.likeCooldownSeconds ?? 60,
    waitingRoomMode: serverState.serverSecurity.waitingRoomMode || 'off',
    waitingRoomWelcomeMessage: serverState.serverSecurity.waitingRoomWelcomeMessage || '',
    waitingRoomAutoApproveSeconds: serverState.serverSecurity.waitingRoomAutoApproveSeconds || 0
  };
  return {
    emblems: getOrComputeCachedVersionHash('emblems', () => serverState.emblemsConfig),
    membershipCatalog: getOrComputeCachedVersionHash('membershipCatalog', () => serverState.membershipDesignCatalog),
    shortcuts: getOrComputeCachedVersionHash('shortcuts', () => serverState.chatShortcuts),
    roles: getOrComputeCachedVersionHash('roles', () => ({
      rolesConfig: serverState.rolesConfig,
      rolePermissions: serverState.rolePermissions
    })),
    appearance: getOrComputeCachedVersionHash('appearance', () => ({
      globalAppearance: serverState.globalAppearance,
      generalWelcomeSettings: serverState.generalWelcomeSettings,
      likesSettings: serverState.likesSettings
    })),
    quality: getOrComputeCachedVersionHash('quality', () => serverState.chatQualitySettings),
    rooms: getOrComputeCachedVersionHash('rooms', () =>
      serverState.chatRooms.map((r) => ({
        id: r.id,
        name: r.name,
        desc: r.desc,
        bannerUrl: r.bannerUrl,
        isPasswordProtected: r.isPasswordProtected,
        voiceLimit: r.voiceLimit,
        micMaxDurationSeconds: r.micMaxDurationSeconds,
        maxMembers: r.maxMembers
      }))
    ),
    roomStats: computeVersionHash(roomStats.map((rs) => ({ id: rs.id, count: rs.count, voiceCount: rs.voiceCount }))),
    serverSecurity: getOrComputeCachedVersionHash('serverSecurity', () => publicSec),
    recentLogins: computeVersionHash(recent.map((r) => `${r.username}:${r.timestamp}`)),
    retentionLimits: getOrComputeCachedVersionHash('retentionLimits', () => serverState.messageRetentionLimits),
    wall: getWallVersionString(),
    registeredMembers: getRegisteredMembersVersionString(),
    stories: computeVersionHash(
      serverRuntimeHooks.getActiveStories().map((s) => ({
        id: s.id,
        likes: s.likes,
        commentsCount: s.comments?.length || 0
      }))
    )
  };
}

export function initializeConfigStore() {
  loadRecentLogins();
  loadShortcuts();
  loadRoomPolls();
  loadRoomPinnedMessages();
  loadWatchTogetherStates();
  loadRolesConfig();
  loadRolePermissions();
  loadMembershipDesignCatalog();
  loadChatQualitySettings();
  loadMonitoredWords();
  loadServerSecurity();
  loadLikesSettings();
  loadMessageRetentionLimits();
  loadStaffMemos();
  loadChatRooms();
  loadRoomSettings();
  loadGlobalAppearance();
  loadGeneralWelcome();
  loadEmblems();
  loadAuditLogs();
}
