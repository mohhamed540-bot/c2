import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Server as SocketIOServer, Socket as SocketIOSocket } from 'socket.io';
import type { ChatQualitySettings } from '../../src/types/chat.ts';
import { DEFAULT_CHAT_QUALITY_SETTINGS } from '../../src/utils/networkQualityEngine.ts';
import {
  DEFAULT_APP_ICON,
  DEFAULT_EMBLEMS,
  DEFAULT_FALCON_AVATAR_ICON,
  DEFAULT_FALCON_CHAT_BANNER,
  type EmblemsConfig
} from '../../src/utils/emblemsSystem.ts';
import { DEFAULT_ROLES_CONFIG, type RoleDefinition } from '../../src/utils/permissions.ts';
import type {
  ActiveMuteMatchResult,
  ActivePrivateCallSession,
  BannedRecord,
  ChatRoom,
  ChatShortcut,
  CompiledChatShortcut,
  ConnectedUser,
  FilterAlert,
  FilterViolationEntry,
  GeneralWelcomeSettings,
  GlobalAppearance,
  JailedRecord,
  LikesThresholdSettings,
  MembershipDesignCatalog,
  MessageRetentionLimits,
  MonitorEvent,
  MutedRecord,
  PendingSocketWarningItem,
  PrivateMessage,
  RecentLoginEntry,
  RegisteredMemberInfo,
  RolePermissions,
  RoomLiveBroadcast,
  RoomSettings,
  ServerSecuritySettings,
  StaffMemo,
  StoredMessage,
  StoredRoomPoll,
  StoryItem,
  UserSession,
  WallPost
} from '../types.ts';
import { hashPassword } from '../utils/passwordAndMediaUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root directory (server/state -> project root)
export const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const uploadsDir =
  process.env.UPLOADS_DIR ||
  process.env.RAILWAY_VOLUME_MOUNT_PATH ||
  path.join(ROOT_DIR, 'uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export const WAITING_ROOM_ID = '__waiting_room__';

export const DEFAULT_MONITORED_WORDS: readonly string[] = [
  'سب', 'شتم', 'قذف', 'لعن', 'طرد', 'كود', 'هكر', 'اخترق', 'سكس', 'اباحي',
  'قحبة', 'منيوك', 'كس', 'طيز', 'كلب', 'حمار', 'وسخ', 'حقير', 'تفو'
];

export const DEFAULT_SEED_SHORTCUTS: ChatShortcut[] = [
  {
    id: 'sc-1',
    trigger: 'نورت',
    replacement: 'نورت الشات بطلتك الحلوه 🌹',
    createdBy: 'إدارة حسان برو',
    createdAt: Date.now() - 3600000
  },
  {
    id: 'sc-2',
    trigger: 'ن',
    replacement: 'نورتو يالي دخلتو 🌟',
    createdBy: 'إدارة حسان برو',
    createdAt: Date.now() - 3600000
  },
  {
    id: 'sc-3',
    trigger: 'سلام',
    replacement: 'السلام عليكم ورحمة الله وبركاته 🌹',
    createdBy: 'إدارة حصن برو',
    createdAt: Date.now() - 3600000
  },
  {
    id: 'sc-4',
    trigger: 'برب',
    replacement: 'برب دقائق وراجع بإذن الله ☕',
    createdBy: 'إدارة حسان برو',
    createdAt: Date.now() - 3600000
  },
  {
    id: 'sc-5',
    trigger: 'باك',
    replacement: 'باك أسعد الله أوقاتكم جميعاً 🤍',
    createdBy: 'إدارة حسان برو',
    createdAt: Date.now() - 3600000
  },
  {
    id: 'sc-6',
    trigger: 'منور',
    replacement: 'منور الدنيا كلها وحسان برو 🦅',
    createdBy: 'إدارة حسان برو',
    createdAt: Date.now() - 3600000
  }
];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, RolePermissions> = {
  hassan: {
    canSendText: true,
    canSendMedia: true,
    canSendVoiceNotes: true,
    canDeleteMessage: true,
    canDeleteMessages: true,
    canPinMessage: true,
    canClearRoomChat: true,
    canLockRoom: true,
    canSetSlowMode: true,
    canChangeRoomSettings: true,
    canEditRoomBanner: true,
    canTakeMic: true,
    canPullMic: true,
    canMuteVoice: true,
    canLockVoice: true,
    canStartLive: true,
    canWatchTogether: true,
    canPullWatchTogether: true,
    canWarn: true,
    canMute: true,
    canMuteText: true,
    canKick: true,
    canTempBan: true,
    canBan: true,
    canUnban: true,
    canJail: true,
    canUnjail: true,
    canEditMemberProfile: true,
    canEditMemberData: true,
    canDeleteAvatar: true,
    canEditLikes: true,
    canEditPoints: true,
    canAssignBanner: true,
    canAssignBadge: true,
    canManageRoyalEntry: true,
    canUseAvatarFrame: true,
    canUseMemberBg: true,
    canManageMembershipCatalog: true,
    canChangeMemberPassword: true,
    canMoveUsers: true,
    canChangeRoles: true,
    canManagePermissions: true,
    canManageRoles: true,
    canDeleteAccounts: true,
    canDeleteAccount: true,
    canAccessControlPanel: true,
    canFilter: true,
    canManageFilterWords: true,
    canRevealNicks: true,
    canViewAuditLogs: true,
    canClearAuditLogs: true,
    canManageWaitingRoom: true,
    canBroadcast: true,
    canGhostLogin: true,
    canManageShortcuts: true,
    canChangeGlobalTheme: true,
    canPostWall: true,
    canDeleteWallPost: true,
    canPrivateChat: true,
    canPrivateCall: true
  },
  admin: {
    canSendText: true,
    canSendMedia: true,
    canSendVoiceNotes: true,
    canDeleteMessage: true,
    canDeleteMessages: true,
    canPinMessage: true,
    canClearRoomChat: true,
    canLockRoom: true,
    canSetSlowMode: true,
    canChangeRoomSettings: true,
    canEditRoomBanner: true,
    canTakeMic: true,
    canPullMic: true,
    canMuteVoice: true,
    canLockVoice: true,
    canStartLive: true,
    canWatchTogether: true,
    canPullWatchTogether: true,
    canWarn: true,
    canMute: true,
    canMuteText: true,
    canKick: true,
    canTempBan: true,
    canBan: true,
    canUnban: true,
    canJail: true,
    canUnjail: true,
    canEditMemberProfile: true,
    canEditMemberData: true,
    canDeleteAvatar: true,
    canEditLikes: true,
    canEditPoints: true,
    canAssignBanner: true,
    canAssignBadge: true,
    canManageRoyalEntry: true,
    canUseAvatarFrame: true,
    canUseMemberBg: true,
    canManageMembershipCatalog: true,
    canChangeMemberPassword: true,
    canMoveUsers: true,
    canChangeRoles: true,
    canManagePermissions: true,
    canManageRoles: true,
    canDeleteAccounts: true,
    canDeleteAccount: true,
    canAccessControlPanel: true,
    canFilter: true,
    canManageFilterWords: true,
    canRevealNicks: true,
    canViewAuditLogs: true,
    canClearAuditLogs: true,
    canManageWaitingRoom: true,
    canBroadcast: true,
    canGhostLogin: true,
    canManageShortcuts: true,
    canChangeGlobalTheme: true,
    canPostWall: true,
    canDeleteWallPost: true,
    canPrivateChat: true,
    canPrivateCall: true
  },
  super: {
    canSendText: true,
    canSendMedia: true,
    canSendVoiceNotes: true,
    canDeleteMessage: true,
    canDeleteMessages: true,
    canPinMessage: true,
    canClearRoomChat: true,
    canLockRoom: true,
    canSetSlowMode: true,
    canChangeRoomSettings: true,
    canEditRoomBanner: true,
    canTakeMic: true,
    canPullMic: true,
    canMuteVoice: true,
    canLockVoice: true,
    canStartLive: true,
    canWatchTogether: true,
    canPullWatchTogether: true,
    canWarn: true,
    canMute: true,
    canMuteText: true,
    canKick: true,
    canTempBan: true,
    canBan: false,
    canUnban: false,
    canJail: true,
    canUnjail: true,
    canEditMemberProfile: true,
    canEditMemberData: false,
    canDeleteAvatar: true,
    canEditLikes: false,
    canEditPoints: false,
    canAssignBanner: true,
    canAssignBadge: true,
    canManageRoyalEntry: false,
    canUseAvatarFrame: true,
    canUseMemberBg: true,
    canManageMembershipCatalog: true,
    canChangeMemberPassword: false,
    canMoveUsers: true,
    canChangeRoles: false,
    canManagePermissions: false,
    canManageRoles: false,
    canDeleteAccounts: false,
    canDeleteAccount: false,
    canAccessControlPanel: true,
    canFilter: true,
    canManageFilterWords: false,
    canRevealNicks: true,
    canViewAuditLogs: true,
    canClearAuditLogs: false,
    canManageWaitingRoom: true,
    canBroadcast: true,
    canGhostLogin: true,
    canManageShortcuts: true,
    canChangeGlobalTheme: true,
    canPostWall: true,
    canDeleteWallPost: true,
    canPrivateChat: true,
    canPrivateCall: true
  },
  member: {
    canSendText: true,
    canSendMedia: true,
    canSendVoiceNotes: true,
    canDeleteMessage: false,
    canDeleteMessages: false,
    canPinMessage: false,
    canClearRoomChat: false,
    canLockRoom: false,
    canSetSlowMode: false,
    canChangeRoomSettings: false,
    canEditRoomBanner: false,
    canTakeMic: true,
    canPullMic: false,
    canMuteVoice: false,
    canLockVoice: false,
    canStartLive: false,
    canWatchTogether: false,
    canPullWatchTogether: false,
    canWarn: false,
    canMute: false,
    canMuteText: false,
    canKick: false,
    canTempBan: false,
    canBan: false,
    canUnban: false,
    canJail: false,
    canUnjail: false,
    canEditMemberProfile: false,
    canEditMemberData: false,
    canDeleteAvatar: false,
    canEditLikes: false,
    canEditPoints: false,
    canAssignBanner: false,
    canAssignBadge: false,
    canManageRoyalEntry: false,
    canUseAvatarFrame: false,
    canUseMemberBg: false,
    canManageMembershipCatalog: false,
    canChangeMemberPassword: false,
    canMoveUsers: false,
    canChangeRoles: false,
    canManagePermissions: false,
    canManageRoles: false,
    canDeleteAccounts: false,
    canDeleteAccount: false,
    canAccessControlPanel: false,
    canFilter: false,
    canManageFilterWords: false,
    canRevealNicks: false,
    canViewAuditLogs: false,
    canClearAuditLogs: false,
    canManageWaitingRoom: false,
    canBroadcast: false,
    canGhostLogin: false,
    canManageShortcuts: false,
    canChangeGlobalTheme: false,
    canPostWall: true,
    canDeleteWallPost: false,
    canPrivateChat: true,
    canPrivateCall: true
  },
  guest: {
    canSendText: true,
    canSendMedia: false,
    canSendVoiceNotes: false,
    canDeleteMessage: false,
    canDeleteMessages: false,
    canPinMessage: false,
    canClearRoomChat: false,
    canLockRoom: false,
    canSetSlowMode: false,
    canChangeRoomSettings: false,
    canEditRoomBanner: false,
    canTakeMic: false,
    canPullMic: false,
    canMuteVoice: false,
    canLockVoice: false,
    canStartLive: false,
    canWatchTogether: false,
    canPullWatchTogether: false,
    canWarn: false,
    canMute: false,
    canMuteText: false,
    canKick: false,
    canTempBan: false,
    canBan: false,
    canUnban: false,
    canJail: false,
    canUnjail: false,
    canEditMemberProfile: false,
    canEditMemberData: false,
    canDeleteAvatar: false,
    canEditLikes: false,
    canEditPoints: false,
    canAssignBanner: false,
    canAssignBadge: false,
    canManageRoyalEntry: false,
    canUseAvatarFrame: false,
    canUseMemberBg: false,
    canManageMembershipCatalog: false,
    canChangeMemberPassword: false,
    canMoveUsers: false,
    canChangeRoles: false,
    canManagePermissions: false,
    canManageRoles: false,
    canDeleteAccounts: false,
    canDeleteAccount: false,
    canAccessControlPanel: false,
    canFilter: false,
    canManageFilterWords: false,
    canRevealNicks: false,
    canViewAuditLogs: false,
    canClearAuditLogs: false,
    canManageWaitingRoom: false,
    canBroadcast: false,
    canGhostLogin: false,
    canManageShortcuts: false,
    canChangeGlobalTheme: false,
    canPostWall: false,
    canDeleteWallPost: false,
    canPrivateChat: false,
    canPrivateCall: false
  }
};

export const flagToCodeMap: Record<string, string> = {
  '🇸🇦': 'SA', '🇪🇬': 'EG', '🇾🇪': 'YE', '🇮🇶': 'IQ', '🇸🇾': 'SY',
  '🇩🇿': 'DZ', '🇲🇦': 'MA', '🇦🇪': 'AE', '🇰🇼': 'KW', '🇯🇴': 'JO',
  '🇴🇲': 'OM', '🇶🇦': 'QA', '🇧🇭': 'BH', '🇹🇳': 'TN', '🇱🇾': 'LY',
  '🇸🇩': 'SD', '🇱🇧': 'LB', '🇵🇸': 'PS', '🇹🇷': 'TR', '🇬🇧': 'GB',
  '🇺🇸': 'US', '🇩🇪': 'DE', '🇫🇷': 'FR', '🇨🇦': 'CA'
};

export const LEGACY_RANK_STATUS_QUOTES = new Set([
  '🦅 إدارة عليا • شات حسان برو',
  '👑 مدير النظام • الإدارة العامة',
  '👑 مدير عام شات حسان برو',
  '🛡️ مشرف سوبر • طاقم الإشراف',
  '🎖️ عضو معتمد في حسان برو',
  '👤 زائر في شات حسان برو'
]);

export const LEGACY_RANK_BADGES_SET = new Set(['🦅 الإدارة العليا', 'الإدارة', 'سوبر', 'عضو']);

// Socket.IO instance registration
let ioInstance: SocketIOServer | null = null;
export function setServerIo(io: SocketIOServer) {
  ioInstance = io;
}
export function getServerIo(): SocketIOServer {
  if (!ioInstance) {
    throw new Error('Socket.IO server instance not initialized yet');
  }
  return ioInstance;
}

// Runtime hooks to prevent circular dependency between security, presence, content, and bot services
export interface ServerRuntimeHooks {
  findActiveMuteMatch: (username?: string, clientIp?: string, rawFp?: unknown) => ActiveMuteMatchResult;
  logMonitorEvent: (type: MonitorEvent['type'], description: string, actor: string, target?: string) => void;
  endActivePrivateCallForUser: (socketId?: string, username?: string, reason?: string) => void;
  cleanupUserLiveState: (socketId: string, onlyRoom?: string, usernameHint?: string) => void;
  releaseUserMic: (user: ConnectedUser, roomId?: string) => number | null;
  clearWaitingRoomTimer: (username?: string) => void;
  emitRoomPresenceDelta: (room: string, type: 'join' | 'leave' | 'update', targetUser: ConnectedUser, excludeSocketId?: string) => void;
  broadcastWaitingRoomToStaff: () => void;
  emitPresenceDelta: (type: 'join' | 'leave' | 'update', targetUser: ConnectedUser) => void;
  broadcastRoomsUpdate: () => void;
  getRoomStatistics: () => Array<{ id: string; count: number; voiceCount: number } & Record<string, unknown>>;
  broadcastActiveSessionsUpdate: (affectedUsername?: string) => void;
  broadcastRoomUsers: (room: string) => void;
  emitRegisteredMemberDelta: (type: 'upsert' | 'delete', targetUsername: string, opts?: { previousUsername?: string }) => void;
  getRecentLogins: () => RecentLoginEntry[];
  getActiveStories: () => StoryItem[];
  emitRoomContextSync: (targetSocket: SocketIOSocket, roomId: string) => void;
  emitRecentRoomHistoryToSocket: (
    targetSocket: SocketIOSocket,
    roomId: string,
    viewer?: Pick<ConnectedUser, 'role'> | null,
    options?: { isRestore?: boolean; limit?: number }
  ) => void;
  pruneRoomChatHistory: (roomId?: string) => void;
  saveHistory: (opts?: { skipClusterSync?: boolean }) => void;
  publishRoomChatUpsert: (msg: StoredMessage) => void;
  isBotUsername: (username: string) => boolean;
  onBotUserJoinedRoom: (user: ConnectedUser, roomId: string) => void;
  onBotRoomMessage: (user: ConnectedUser, messageObj: StoredMessage, cleanMsg: string) => void;
  onBotPrivateMessage: (sender: ConnectedUser, targetUsername: string, text: string, pm: PrivateMessage) => void;
  onBotRoomDeleted: (roomId: string) => void;
  onBotKicked: (username: string, room?: string) => void;
  onBotRehydrate: (emitBroadcast?: boolean) => void;
  loadAutoBackupState: () => void;
  scheduleAutoBackupLoop: () => void;
  applyClusterModerationSnapshot?: (snapshot: unknown) => void;
}

export const serverRuntimeHooks: ServerRuntimeHooks = {
  findActiveMuteMatch: () => ({ isMuted: false, muteText: false, muteVoice: false }),
  logMonitorEvent: () => {},
  endActivePrivateCallForUser: () => {},
  cleanupUserLiveState: () => {},
  releaseUserMic: () => null,
  clearWaitingRoomTimer: () => {},
  emitRoomPresenceDelta: () => {},
  broadcastWaitingRoomToStaff: () => {},
  emitPresenceDelta: () => {},
  broadcastRoomsUpdate: () => {},
  getRoomStatistics: () => [],
  broadcastActiveSessionsUpdate: () => {},
  broadcastRoomUsers: () => {},
  emitRegisteredMemberDelta: () => {},
  getRecentLogins: () => [],
  getActiveStories: () => [],
  emitRoomContextSync: () => {},
  emitRecentRoomHistoryToSocket: () => {},
  pruneRoomChatHistory: () => {},
  saveHistory: () => {},
  publishRoomChatUpsert: () => {},
  isBotUsername: () => false,
  onBotUserJoinedRoom: () => {},
  onBotRoomMessage: () => {},
  onBotPrivateMessage: () => {},
  onBotRoomDeleted: () => {},
  onBotKicked: () => {},
  onBotRehydrate: () => {},
  loadAutoBackupState: () => {},
  scheduleAutoBackupLoop: () => {}
};

// Shared Live Reference Containers (arrays, Maps, Sets, Records)
export const users: ConnectedUser[] = [];
export const adminPanelUsers = new Map<string, ConnectedUser>();

export const activeSessions = new Map<string, UserSession>();
export const usernameToSessionMap = new Map<string, string>();
export const revokedSessionTokens = new Map<string, number>();
export const revokedUsernameBeforeIat = new Map<string, number>();
export const uidToUsernameMap = new Map<string, string>();
export const pendingCookieGrants = new Map<string, { sessionToken: string; username: string; expiresAt: number }>();
export const pendingAwayTimers = new Map<string, NodeJS.Timeout>();
export const pendingMicGraceTimers = new Map<string, NodeJS.Timeout>();
export const pendingClosingTimers = new Map<string, NodeJS.Timeout>();

export const ipFilterViolationsMap = new Map<string, FilterViolationEntry[]>();

export const bannedUsers = new Set<string>();
export const bannedIps = new Set<string>();
export const bannedDeviceFingerprints = new Set<string>();
export const bannedRecords = new Map<string, BannedRecord>();

export const jailedUsernames = new Set<string>();
export const jailedIps = new Set<string>();
export const jailedRecords = new Map<string, JailedRecord>();

export const mutedUsers = new Set<string>();
export const mutedIps = new Set<string>();
export const mutedDeviceFingerprints = new Set<string>();
export const mutedRecords = new Map<string, MutedRecord>();

export const ipToAccountsMap = new Map<string, Set<string>>();
export const ipToDeviceMap = new Map<string, string>();
export const ipToCountryMap = new Map<string, string>();
export const ipToFingerprintMap = new Map<string, string>();
export const fingerprintToAccountsMap = new Map<string, Set<string>>();

export const filterAlerts: FilterAlert[] = [];
export const userLikeCooldownMap = new Map<string, number>();
export const loginAttemptsMap = new Map<string, { count: number; lockedUntil: number }>();
export const kickedCooldownMap = new Map<string, number>();
export const offlinePrivateMessages = new Map<string, PrivateMessage[]>();
export const pendingSocketWarnings = new Map<string, PendingSocketWarningItem[]>();
export const privateChatHistory = new Map<string, PrivateMessage[]>();

export const roomSettingsMap: Record<string, RoomSettings> = {};
export const userLastMessageTime: Record<string, number> = {};
export const roomPinnedMessages: Record<string, { id: string; username: string; text: string } | null> = {};
export const roomPinnedMessagesMulti: Record<string, Array<{ id: string; username: string; text: string; pinnedBy?: string; pinnedAt: number }>> = {};
export const roomPollsMap = new Map<string, StoredRoomPoll[]>();

export const roomMicSlots: Record<string, Array<{ slotNumber: number; user: ConnectedUser | null }>> = {};
export const pendingMicSlotsBroadcastTimers = new Map<string, NodeJS.Timeout>();
export const activeMicTurnTimers = new Map<
  string,
  {
    timer: NodeJS.Timeout;
    warnTimer?: NodeJS.Timeout;
    room: string;
    slotNumber: number;
    username: string;
    endsAt: number;
    totalSeconds: number;
  }
>();

export const pendingRoomBroadcastTimers = new Map<string, NodeJS.Timeout>();
export const lastRegMembersSigBySocket = new WeakMap<SocketIOSocket, string>();
export const lastAllUsersSigBySocket = new WeakMap<SocketIOSocket, string>();
export const lastOnlineCountBySocket = new WeakMap<SocketIOSocket, number>();
export const subscribedRegMembersSockets = new Set<string>();

export const activeLiveBroadcasts = new Map<string, RoomLiveBroadcast>();
export const watchTogetherPullCooldown = new Map<string, number>();
export const watchTogetherRoomSeq = new Map<string, number>();
export const activePrivateCalls = new Map<string, ActivePrivateCallSession>();
export const loggedCallIds = new Set<string>();
export const roomQuizExpiryTimers = new Map<string, NodeJS.Timeout>();
export const waitingRoomAutoApproveTimers = new Map<string, NodeJS.Timeout>();
export const roomDeletedMessagesLog = new Map<string, Array<{ id: string; deletedAt: number }>>();
export const messageReactionsUsersMap = new Map<string, Record<string, string[]>>();
export const recentClientTempIds = new Map<string, { id: string; ts: number }>();

export const chatHistory: StoredMessage[] = [];
export const wallPosts: WallPost[] = [];
export const storiesList: StoryItem[] = [];
export const pendingExpiredStoriesForArchive: StoryItem[] = [];

export const regMemberLowerKeyMap = new Map<string, string>();

const initialEnvAdminPass = (process.env.ADMIN_PASSWORD || '').trim();
export const registeredMembers: Record<string, RegisteredMemberInfo> = {
  admin: {
    password: initialEnvAdminPass ? hashPassword(initialEnvAdminPass) : '',
    role: 'hassan',
    flag: '👑',
    statusQuote: 'مدير عام شات حسان برو 🦅',
    avatarUrl: '',
    likes: 10000,
    points: 2000000,
    honorBadge: '👑 المدير التنفيذي',
    nameBannerUrl: '',
    giftBadges: [],
    ipAddress: '127.0.0.1',
    deviceInfo: 'كمبيوتر / هاتف ذكي',
    deviceFingerprint: 'FP-ADMIN-ORIGIN',
    tokenVersion: 1,
    engagement: {
      activeTimeMinutes: 120,
      messagesSent: 50,
      wallPostsCount: 10,
      micTimeMinutes: 45,
      starsLevel: 5,
      progressPercent: 100
    }
  }
};

export const cachedConfigVersionHashes: Record<string, string> = {};

// Mutable scalar / replaceable configuration state container
export interface ServerMutableState {
  rolesConfig: RoleDefinition[];
  rolePermissions: Record<string, RolePermissions>;
  chatShortcuts: ChatShortcut[];
  compiledShortcuts: CompiledChatShortcut[];
  monitoredWords: string[];
  likesSettings: LikesThresholdSettings;
  messageRetentionLimits: MessageRetentionLimits;
  globalAppearance: GlobalAppearance;
  emblemsConfig: EmblemsConfig;
  generalWelcomeSettings: GeneralWelcomeSettings;
  membershipDesignCatalog: MembershipDesignCatalog;
  chatQualitySettings: ChatQualitySettings;
  chatRooms: ChatRoom[];
  serverSecurity: ServerSecuritySettings;
  staffMemos: StaffMemo[];
  monitorLogs: MonitorEvent[];
  recentLogins: RecentLoginEntry[];
  flagCounters: Record<string, number>;
  sessionSigningSecret: string;
  ephemeralInMemorySigningSecret: string;
  warnedMissingSessionSecretInProd: boolean;
  wallVersionCounter: number;
  registeredMembersVersionCounter: number;
  lastBroadcastedMembersCount: number | null;
  pendingClusterPresenceSyncTimer: NodeJS.Timeout | null;
  pendingRegMembersTimer: NodeJS.Timeout | null;
  pendingAllUsersTimer: NodeJS.Timeout | null;
  pendingRoomsUpdateTimer: NodeJS.Timeout | null;
  persistSessionsTimer: NodeJS.Timeout | null;
  saveSessionRevocationsTimer: NodeJS.Timeout | null;
  savePendingSocketWarningsTimer: NodeJS.Timeout | null;
  saveOfflinePmTimer: NodeJS.Timeout | null;
  savePrivateChatHistoryTimer: NodeJS.Timeout | null;
  auditSaveTimer: NodeJS.Timeout | null;
  saveMembersTimer: NodeJS.Timeout | null;
  engagementMembersSaveTimer: NodeJS.Timeout | null;
  saveFlagCountersTimer: NodeJS.Timeout | null;
  saveHistoryTimer: NodeJS.Timeout | null;
}

export const serverState: ServerMutableState = {
  rolesConfig: [...DEFAULT_ROLES_CONFIG],
  rolePermissions: structuredClone(DEFAULT_ROLE_PERMISSIONS),
  chatShortcuts: [],
  compiledShortcuts: [],
  monitoredWords: [...DEFAULT_MONITORED_WORDS],
  likesSettings: {
    roomTextLikes: 0,
    roomMediaLikes: 0,
    wallTextLikes: 0,
    wallMediaLikes: 0,
    pmTextLikes: 0,
    pmMediaLikes: 0,
    micLikes: 0,
    callLikes: 0
  },
  messageRetentionLimits: {
    roomMaxMessages: 200,
    wallMaxPosts: 100,
    privateMaxMessages: 100,
    ephemeralRoomsMode: true,
    ephemeralPrivateMode: true
  },
  globalAppearance: {
    theme: 'pearl-gray-calm',
    fontFamily: 'Cairo',
    fontWeight: 'default',
    wallpaper: 'default',
    bubbleStyle: 'modern',
    bannerUrl: '',
    logoUrl: '',
    appIconUrl: DEFAULT_APP_ICON,
    memberBannerScale: 100,
    memberAvatarScale: 100,
    customThemes: []
  },
  emblemsConfig: {
    items: DEFAULT_EMBLEMS,
    emojiSize: 'default',
    falconChatBanner: DEFAULT_FALCON_CHAT_BANNER,
    falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON,
    appIconUrl: DEFAULT_APP_ICON
  },
  generalWelcomeSettings: {
    enabled: true,
    message: 'نحن سعداء بتشريفك فأهلاً بك عطراً فوّاحاً ينثرُ شذاه في كلّ الأرجاء .. نتمنى لك وقتاً ممتعاً 🌹',
    title: 'إدارة حسان برو'
  },
  membershipDesignCatalog: {
    customFrames: [],
    customBgs: [],
    deletedPresetFrameIds: [],
    deletedPresetBgIds: []
  },
  chatQualitySettings: { ...DEFAULT_CHAT_QUALITY_SETTINGS },
  chatRooms: [
    { id: 'الغرفة العامة', name: 'الغرفة العامة Room (الرئيسية)', desc: 'ملتقى جميع الأعضاء والزوار', isPasswordProtected: false, voiceLimit: 33, activeVoiceCount: 0 },
    { id: 'السعودية', name: 'Room | السعودية', desc: 'فديتك ياااا السعودية 🇸🇦', isPasswordProtected: false, voiceLimit: 33, activeVoiceCount: 0 },
    { id: 'العراق', name: 'Room | العراق', desc: 'حياكم روم العراق 🇮🇶', isPasswordProtected: false, voiceLimit: 20, activeVoiceCount: 0 },
    { id: 'المسابقات', name: 'Room | المسابقات', desc: 'اكتب مسابقات وابدأ اللعب 🎯🔥', isPasswordProtected: false, voiceLimit: 40, activeVoiceCount: 0 },
    { id: 'خاص vip', name: 'غرفة VIP خاصة 🔒', desc: 'غرفة خاصة لكبار الشخصيات', isPasswordProtected: true, password: 'vip', voiceLimit: 10, activeVoiceCount: 0 },
    { id: 'صوت حسان برو', name: 'مجلس الصوت المباشر 🎙️', desc: 'صوت جماعي عالي النقاء', isPasswordProtected: false, voiceLimit: 30, activeVoiceCount: 0 },
    { id: 'سجن حسان برو', name: '🚔 سجن واحتجاز حسان برو', desc: 'غرفة توقيف المخالفين بقرار إداري صارم', isPasswordProtected: true, password: 'jail', voiceLimit: 50, activeVoiceCount: 0 }
  ],
  serverSecurity: {
    emergencyLockdown: false,
    guestsAllowed: true,
    blockExternalLinks: true,
    floodControlRate: 3,
    marqueeTicker: '🦅 مرحباً بكم في حسان برو | شات العرب الصوتي والكتابي الأرقى | أهلاً وسهلاً بجميع الإخوة والأخوات 🌹',
    autoIpBanEnabled: true,
    autoIpBanThreshold: 3,
    autoIpBanWindowMinutes: 10,
    autoIpBanDurationMinutes: 60,
    geoRestrictionEnabled: false,
    geoRestrictionMode: 'blacklist',
    geoRestrictedCountries: [],
    geoBlockedCustomMessage: '🚫 نعتذر، الدخول غير متاح حالياً من منطقتك الجغرافية وفقاً لسياسة الأمان المتبعة في الدردشة.',
    offlineGraceSeconds: 60,
    micGraceSeconds: 90,
    awayDelaySeconds: 120,
    reconnectBannerDelaySeconds: 10,
    likeCooldownSeconds: 60,
    waitingRoomMode: 'off',
    waitingRoomWelcomeMessage: '⏳ أهلاً بك في غرفة الانتظار الذكية. يرجى الانتظار قليلاً ريثما يراجع طاقم الإدارة طلب دخولك.',
    waitingRoomAutoApproveSeconds: 0
  },
  staffMemos: [
    {
      id: 'memo-1',
      author: 'المدير العام',
      role: 'admin',
      text: 'الرجاء مراقبة غرفة المسابقات الليلة الساعة 9:00 مساءً لوجود فعاليات وتوزيع جوائز ومكافآت.',
      priority: 'urgent',
      timestamp: Date.now() - 3600000,
      timeFormatted: 'اليوم 08:30 م'
    },
    {
      id: 'memo-2',
      author: '★ ﺟﻨﺘﻞ ★',
      role: 'admin',
      text: 'تم حظر مستخدم كان يكرر نشر روابط إعلانات مخالفة على الخاص والتأكد من هدوء الغرف.',
      priority: 'normal',
      timestamp: Date.now() - 7200000,
      timeFormatted: 'اليوم 06:15 م'
    }
  ],
  monitorLogs: [],
  recentLogins: [],
  flagCounters: {},
  sessionSigningSecret: '',
  ephemeralInMemorySigningSecret: '',
  warnedMissingSessionSecretInProd: false,
  wallVersionCounter: 1,
  registeredMembersVersionCounter: 1,
  lastBroadcastedMembersCount: null,
  pendingClusterPresenceSyncTimer: null,
  pendingRegMembersTimer: null,
  pendingAllUsersTimer: null,
  pendingRoomsUpdateTimer: null,
  persistSessionsTimer: null,
  saveSessionRevocationsTimer: null,
  savePendingSocketWarningsTimer: null,
  saveOfflinePmTimer: null,
  savePrivateChatHistoryTimer: null,
  auditSaveTimer: null,
  saveMembersTimer: null,
  engagementMembersSaveTimer: null,
  saveFlagCountersTimer: null,
  saveHistoryTimer: null
};

export function computeVersionHash(payload: unknown): string {
  try {
    return crypto.createHash('sha1').update(JSON.stringify(payload ?? null)).digest('hex').slice(0, 12);
  } catch {
    return String(Date.now());
  }
}

export function invalidateConfigVersionCache(key?: string) {
  if (!key) {
    for (const k of Object.keys(cachedConfigVersionHashes)) {
      delete cachedConfigVersionHashes[k];
    }
    return;
  }
  delete cachedConfigVersionHashes[key];
}

export function getOrComputeCachedVersionHash(key: string, computePayload: () => unknown): string {
  if (!cachedConfigVersionHashes[key]) {
    cachedConfigVersionHashes[key] = computeVersionHash(computePayload());
  }
  return cachedConfigVersionHashes[key];
}

export function getCurrentTimeString(): string {
  try {
    return new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return new Date().toLocaleTimeString();
  }
}

export function registerClientTempId(key: string, id: string) {
  const now = Date.now();
  recentClientTempIds.set(key, { id, ts: now });
  if (recentClientTempIds.size > 500) {
    for (const [k, v] of recentClientTempIds.entries()) {
      if (now - v.ts > 60000 || recentClientTempIds.size > 350) {
        recentClientTempIds.delete(k);
      }
      if (recentClientTempIds.size <= 350) break;
    }
  }
}

export function findSocketUser(socketId: string): ConnectedUser | undefined {
  return users.find((u) => u.id === socketId) || adminPanelUsers.get(socketId);
}

// Strip sensitive auth token & private device PII before sending user objects to clients
export function toPublicConnectedUser(
  u: ConnectedUser,
  options: { includePii?: boolean } = {}
): ConnectedUser {
  const { includePii = false } = options;
  const {
    sessionToken: _strippedToken,
    ipAddress,
    ip,
    deviceInfo,
    deviceFingerprint,
    _lastGiftSentAt: _strippedGiftAt,
    _lastReportAt: _strippedReportAt,
    _lastPointsTransferAt: _strippedTxAt,
    _visitCooldowns: _strippedVisits,
    ...publicFields
  } = u;
  return {
    ...publicFields,
    ...(includePii
      ? {
          ...(ipAddress ? { ipAddress } : {}),
          ...(ip ? { ip } : {}),
          ...(deviceInfo ? { deviceInfo } : {}),
          ...(deviceFingerprint ? { deviceFingerprint } : {})
        }
      : {})
  };
}

// Lean lobby roster projection omitting heavy cosmetic/profile/list fields not rendered pre-login
export function toPublicLobbyPreviewUser(u: ConnectedUser): Partial<ConnectedUser> {
  return {
    id: u.id,
    username: u.username,
    ...(u.displayName ? { displayName: u.displayName } : {}),
    room: u.room,
    ...(u.presenceState ? { presenceState: u.presenceState } : {}),
    ...(u.isSuspendedReconnect ? { isSuspendedReconnect: true } : {}),
    ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}),
    ...(u.avatarSeed ? { avatarSeed: u.avatarSeed } : {}),
    ...(u.nameBannerUrl ? { nameBannerUrl: u.nameBannerUrl } : {}),
    ...(u.nameColor ? { nameColor: u.nameColor } : {}),
    ...(u.nameGradient ? { nameGradient: u.nameGradient } : {}),
    ...(u.statusQuote ? { statusQuote: u.statusQuote } : {}),
    ...(u.statusColor ? { statusColor: u.statusColor } : {}),
    flag: u.flag,
    ...(typeof u.flagNumber === 'number' ? { flagNumber: u.flagNumber } : {}),
    role: u.role,
    isVoice: Boolean(u.isVoice),
    micSlot: u.micSlot ?? null,
    isMuted: Boolean(u.isMuted),
    isSpeaking: Boolean(u.isSpeaking),
    ...(u.isBot ? { isBot: true } : {}),
    ...(u.isGhost ? { isGhost: true } : {}),
    ...(typeof u.joinedAt === 'number' ? { joinedAt: u.joinedAt } : {}),
    ...(typeof u.lastActiveTime === 'number' ? { lastActiveTime: u.lastActiveTime } : {})
  };
}

export function getRegisteredMember(username?: string): { key: string; member: RegisteredMemberInfo } | null {
  if (!username) return null;
  const clean = username.trim();
  if (registeredMembers[clean]) {
    regMemberLowerKeyMap.set(clean.toLowerCase(), clean);
    return { key: clean, member: registeredMembers[clean] };
  }
  const lower = clean.toLowerCase();
  const cachedKey = regMemberLowerKeyMap.get(lower);
  if (cachedKey && registeredMembers[cachedKey]) {
    return { key: cachedKey, member: registeredMembers[cachedKey] };
  }
  for (const k of Object.keys(registeredMembers)) {
    if (k.toLowerCase() === lower) {
      regMemberLowerKeyMap.set(lower, k);
      return { key: k, member: registeredMembers[k] };
    }
  }
  regMemberLowerKeyMap.delete(lower);
  return null;
}

export function getRegisteredMemberByDisplayName(displayName?: string): { key: string; member: RegisteredMemberInfo } | null {
  if (!displayName) return null;
  const lower = displayName.trim().toLowerCase();
  if (!lower) return null;
  for (const [k, member] of Object.entries(registeredMembers)) {
    if (member.displayName && member.displayName.trim().toLowerCase() === lower && k.toLowerCase() !== lower) {
      return { key: k, member };
    }
  }
  return null;
}

export function getRegisteredMemberByOriginalUsername(originalName?: string): { key: string; member: RegisteredMemberInfo } | null {
  if (!originalName) return null;
  const lower = originalName.trim().toLowerCase();
  if (!lower) return null;
  for (const [k, member] of Object.entries(registeredMembers)) {
    if (member.originalUsername && member.originalUsername.trim().toLowerCase() === lower) {
      return { key: k, member };
    }
  }
  return null;
}

export function resolveUserDisplayName(username?: string, fallbackDisplayName?: string): string {
  if (!username) return fallbackDisplayName || '';
  const lower = username.trim().toLowerCase();
  const live = users.find((u) => u.username.toLowerCase() === lower);
  const reg = getRegisteredMember(username)?.member;
  return live?.displayName || reg?.displayName || fallbackDisplayName || username;
}

export function bumpRegisteredMembersVersion() {
  serverState.registeredMembersVersionCounter += 1;
}

export function getRegisteredMembersVersionString(): string {
  return `${Object.keys(registeredMembers).length}:${serverState.registeredMembersVersionCounter}`;
}

