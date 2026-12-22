import type { ChatShortcut } from './chatShortcuts';
import {
  DEFAULT_APP_ICON,
  DEFAULT_EMBLEMS,
  DEFAULT_FALCON_AVATAR_ICON,
  DEFAULT_FALCON_CHAT_BANNER,
  type EmblemItem,
  type EmblemsConfig
} from './emblemsSystem';
import type { MembershipDesignCatalog } from '../constants/membershipDesigns';
import {
  registerThemeStyle,
  type CustomThemePreset,
  type ThemeFullStyle
} from '../constants/themeStyles';
import type {
  ChatQualitySettings,
  ChatRoom,
  LikesThresholdSettings,
  MessageRetentionLimits,
  RecentLoginEntry,
  RoleDefinition,
  RolePermissions,
  RoomStatData,
  ServerSecuritySettings,
  StoryItem,
  WallPost
} from '../types/chat';

const LEGACY_DELTA_CACHE_STORAGE_KEY = 'chathassan_delta_cache_v1';
const DELTA_VERSIONS_META_KEY = 'chathassan_delta_versions_v1';
const IDB_DELTA_DB_NAME = 'chathassan_cache_db';
const IDB_DELTA_STORE = 'delta_cache';
const IDB_DELTA_KEY = 'state';
const IDB_WRITE_DEBOUNCE_MS = 1500;

export const LEGACY_BLOATED_LS_KEYS = [
  LEGACY_DELTA_CACHE_STORAGE_KEY,
  DELTA_VERSIONS_META_KEY,
  'falcon_chat_banner',
  'falcon_avatar_icon'
];

export interface ClientConfigVersions {
  emblems?: string;
  shortcuts?: string;
  roles?: string;
  appearance?: string;
  wall?: string;
  stories?: string;
  membershipCatalog?: string;
  rooms?: string;
  roomStats?: string;
  serverSecurity?: string;
  recentLogins?: string;
  retentionLimits?: string;
  quality?: string;
}

export interface ClientCachedAppearance {
  theme?: string;
  fontFamily?: string;
  fontWeight?: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  wallpaper?: string;
  bubbleStyle?: string;
  bannerUrl?: string;
  logoUrl?: string;
  appIconUrl?: string;
  appIconVersion?: string;
  customThemes?: CustomThemePreset[];
  activeThemeId?: string;
  activeThemeStyle?: ThemeFullStyle;
  memberBannerScale?: number;
  memberAvatarScale?: number;
}

export type ClientAppearancePatch = ClientCachedAppearance & {
  customThemeUpsert?: CustomThemePreset;
  customThemeDeleteId?: string;
};

export interface ClientDeltaCacheState {
  versions: ClientConfigVersions;
  data: {
    emblemsConfig?: EmblemsConfig;
    shortcuts?: ChatShortcut[];
    rolesConfig?: RoleDefinition[];
    rolePermissions?: Record<string, RolePermissions>;
    globalAppearance?: ClientCachedAppearance;
    generalWelcome?: { enabled: boolean; message: string; title: string };
    likesSettings?: Partial<LikesThresholdSettings>;
    wallPosts?: WallPost[];
    stories?: StoryItem[];
    membershipDesignCatalog?: MembershipDesignCatalog;
    rooms?: ChatRoom[];
    roomStats?: RoomStatData[];
    serverSecurity?: Partial<ServerSecuritySettings>;
    recentLogins?: RecentLoginEntry[];
    messageRetentionLimits?: MessageRetentionLimits;
    chatQualitySettings?: ChatQualitySettings;
  };
  updatedAt: number;
}

export type PersistedEmblemsConfig = EmblemsConfig & {
  defaultEmblemIds?: string[];
  defaultFalconChatBanner?: boolean;
  defaultFalconAvatarIcon?: boolean;
  defaultAppIcon?: boolean;
};

let inMemoryDeltaCache: ClientDeltaCacheState | null = null;
let pendingIdbWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingIdbPersistable: ClientDeltaCacheState | null = null;
let unloadFlushHooked = false;
let didCleanupLegacyLs = false;
let lastSavedIdbSignature = '';

const MAX_INLINE_SVG_URI_LEN = 4 * 1024;
const VOLATILE_VERSION_KEYS = new Set(['roomStats', 'recentLogins', 'registeredMembers']);
const DEFAULT_EMBLEM_BY_ID = new Map<string, EmblemItem>(DEFAULT_EMBLEMS.map((item) => [item.id, item]));

function isMatchingDefaultEmblem(item: EmblemItem, def: EmblemItem): boolean {
  return (
    item.id === def.id &&
    item.type === def.type &&
    item.title === def.title &&
    item.imageUrl === def.imageUrl &&
    (item.shortcut || '') === (def.shortcut || '') &&
    item.codeNumber === def.codeNumber &&
    (item.targetMember || '') === (def.targetMember || '') &&
    (item.requiredRole || '') === (def.requiredRole || '') &&
    (item.createdBy || '') === (def.createdBy || '')
  );
}

export function dehydrateEmblemsConfigForIdb(config?: EmblemsConfig): PersistedEmblemsConfig | undefined {
  if (!config) return undefined;
  const defaultEmblemIds: string[] = [];
  const customItems: EmblemItem[] = [];

  if (Array.isArray(config.items)) {
    for (const item of config.items) {
      if (!item || typeof item !== 'object') continue;
      const def = DEFAULT_EMBLEM_BY_ID.get(item.id);
      if (def && isMatchingDefaultEmblem(item, def)) {
        defaultEmblemIds.push(item.id);
      } else {
        customItems.push({
          ...item,
          imageUrl: stripLargeDataUri(item.imageUrl) || ''
        });
      }
    }
  }

  const usesDefaultBanner =
    Boolean(config.falconChatBanner) && config.falconChatBanner === DEFAULT_FALCON_CHAT_BANNER;
  const usesDefaultAvatar =
    Boolean(config.falconAvatarIcon) && config.falconAvatarIcon === DEFAULT_FALCON_AVATAR_ICON;
  const usesDefaultAppIcon =
    !config.appIconUrl || config.appIconUrl === DEFAULT_APP_ICON;

  return {
    items: customItems,
    emojiSize: config.emojiSize || 'default',
    ...(defaultEmblemIds.length > 0 ? { defaultEmblemIds } : {}),
    ...(usesDefaultBanner
      ? { defaultFalconChatBanner: true }
      : config.falconChatBanner
        ? { falconChatBanner: stripLargeDataUri(config.falconChatBanner) }
        : {}),
    ...(usesDefaultAvatar
      ? { defaultFalconAvatarIcon: true }
      : config.falconAvatarIcon
        ? { falconAvatarIcon: stripLargeDataUri(config.falconAvatarIcon) }
        : {}),
    ...(usesDefaultAppIcon
      ? { defaultAppIcon: true }
      : config.appIconUrl
        ? { appIconUrl: stripLargeDataUri(config.appIconUrl) }
        : {})
  };
}

export function rehydrateEmblemsConfigFromIdb(raw?: PersistedEmblemsConfig): EmblemsConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const customItems = Array.isArray(raw.items) ? raw.items : [];
  const customIdSet = new Set(customItems.map((i) => i?.id).filter(Boolean));
  const restoredDefaults: EmblemItem[] = [];

  if (Array.isArray(raw.defaultEmblemIds)) {
    for (const id of raw.defaultEmblemIds) {
      if (customIdSet.has(id)) continue;
      const def = DEFAULT_EMBLEM_BY_ID.get(id);
      if (def) {
        restoredDefaults.push(def);
      }
    }
  }

  return {
    items: [...restoredDefaults, ...customItems],
    emojiSize: raw.emojiSize || 'default',
    falconChatBanner: raw.defaultFalconChatBanner
      ? DEFAULT_FALCON_CHAT_BANNER
      : (raw.falconChatBanner ?? DEFAULT_FALCON_CHAT_BANNER),
    falconAvatarIcon: raw.defaultFalconAvatarIcon
      ? DEFAULT_FALCON_AVATAR_ICON
      : (raw.falconAvatarIcon ?? DEFAULT_FALCON_AVATAR_ICON),
    appIconUrl: raw.defaultAppIcon ? DEFAULT_APP_ICON : raw.appIconUrl || DEFAULT_APP_ICON
  };
}

function sanitizeVersionsForStorage(versions?: ClientConfigVersions): ClientConfigVersions {
  if (!versions || typeof versions !== 'object') return {};
  const cleaned: ClientConfigVersions = {};
  for (const [key, val] of Object.entries(versions)) {
    if (!VOLATILE_VERSION_KEYS.has(key) && typeof val === 'string' && val.length > 0) {
      (cleaned as Record<string, string>)[key] = val;
    }
  }
  return cleaned;
}

function sanitizeRoomsForStorage(rooms?: ChatRoom[]): ChatRoom[] | undefined {
  if (!Array.isArray(rooms)) return undefined;
  return rooms.map((room) => {
    const cleanRoom: ChatRoom = {
      id: room.id,
      name: room.name,
      desc: typeof room.desc === 'string' ? room.desc : '',
      isPasswordProtected: Boolean(room.isPasswordProtected),
      voiceLimit: typeof room.voiceLimit === 'number' ? room.voiceLimit : 0,
      activeVoiceCount: 0,
      ...(typeof room.bannerUrl === 'string' ? { bannerUrl: stripLargeDataUri(room.bannerUrl) } : {}),
      ...(typeof room.micMaxDurationSeconds === 'number'
        ? { micMaxDurationSeconds: room.micMaxDurationSeconds }
        : {}),
      ...(typeof room.maxMembers === 'number' ? { maxMembers: room.maxMembers } : {})
    };
    return cleanRoom;
  });
}

function stripLargeDataUri(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('data:')) {
    if (url.startsWith('data:image/svg+xml') && url.length <= MAX_INLINE_SVG_URI_LEN) {
      return url;
    }
    return undefined;
  }
  return url;
}

function sanitizeWallPostsForCache(posts: WallPost[], limit = 25): WallPost[] {
  return posts.slice(0, Math.max(1, limit)).map((post) => ({
    ...post,
    mediaUrl: stripLargeDataUri(post.mediaUrl),
    userAvatar: stripLargeDataUri((post as WallPost & { userAvatar?: string }).userAvatar)
  }));
}

function sanitizeStoriesForCache(stories: StoryItem[], limit = 10): StoryItem[] {
  return stories.slice(0, Math.max(1, limit)).map((story) => ({
    ...story,
    mediaUrl: stripLargeDataUri(story.mediaUrl) || '',
    avatarUrl: stripLargeDataUri(story.avatarUrl)
  }));
}

function buildCompactStorageCopy(state: ClientDeltaCacheState): ClientDeltaCacheState {
  const safeAppearance = state.data.globalAppearance
    ? (() => {
        const raw = state.data.globalAppearance as ClientAppearancePatch;
        const { customThemeUpsert: _u, customThemeDeleteId: _d, ...cleanAppearance } = raw;
        return {
          ...cleanAppearance,
          wallpaper: stripLargeDataUri(cleanAppearance.wallpaper),
          bannerUrl: stripLargeDataUri(cleanAppearance.bannerUrl),
          logoUrl: stripLargeDataUri(cleanAppearance.logoUrl)
        };
      })()
    : undefined;

  const safeEmblems = state.data.emblemsConfig
    ? {
        ...state.data.emblemsConfig,
        falconChatBanner: stripLargeDataUri(state.data.emblemsConfig.falconChatBanner),
        falconAvatarIcon: stripLargeDataUri(state.data.emblemsConfig.falconAvatarIcon),
        items: Array.isArray(state.data.emblemsConfig.items)
          ? state.data.emblemsConfig.items.map((item) => ({
              ...item,
              imageUrl: stripLargeDataUri(item.imageUrl) || ''
            }))
          : []
      }
    : undefined;

  const safeMembershipCatalog = state.data.membershipDesignCatalog
    ? {
        customFrames: Array.isArray(state.data.membershipDesignCatalog.customFrames)
          ? state.data.membershipDesignCatalog.customFrames
              .map((item) => ({ ...item, imageUrl: stripLargeDataUri(item.imageUrl) || '' }))
              .filter((item) => Boolean(item.imageUrl))
          : [],
        customBgs: Array.isArray(state.data.membershipDesignCatalog.customBgs)
          ? state.data.membershipDesignCatalog.customBgs
              .map((item) => ({ ...item, imageUrl: stripLargeDataUri(item.imageUrl) || '' }))
              .filter((item) => Boolean(item.imageUrl))
          : [],
        deletedPresetFrameIds: Array.isArray(state.data.membershipDesignCatalog.deletedPresetFrameIds)
          ? state.data.membershipDesignCatalog.deletedPresetFrameIds
          : [],
        deletedPresetBgIds: Array.isArray(state.data.membershipDesignCatalog.deletedPresetBgIds)
          ? state.data.membershipDesignCatalog.deletedPresetBgIds
          : []
      }
    : undefined;

  const wallCacheCap = Math.min(10, Math.max(1, state.data.messageRetentionLimits?.wallMaxPosts || 10));

  const compactData: ClientDeltaCacheState['data'] = {
    ...state.data,
    rooms: sanitizeRoomsForStorage(state.data.rooms),
    globalAppearance: safeAppearance,
    emblemsConfig: safeEmblems,
    membershipDesignCatalog: safeMembershipCatalog,
    wallPosts: state.data.wallPosts ? sanitizeWallPostsForCache(state.data.wallPosts, wallCacheCap) : undefined,
    stories: state.data.stories ? sanitizeStoriesForCache(state.data.stories, 4) : undefined
  };
  delete compactData.recentLogins;
  delete compactData.roomStats;

  const compact: ClientDeltaCacheState = {
    versions: sanitizeVersionsForStorage(state.versions),
    data: compactData,
    updatedAt: state.updatedAt
  };

  // Strict JSON size cap (<= 96 KB) so structured config + delta metadata stays minimal
  const MAX_DELTA_CACHE_BYTES = 96 * 1024;
  try {
    if (JSON.stringify(compact).length > MAX_DELTA_CACHE_BYTES && compact.data.wallPosts) {
      compact.data.wallPosts = compact.data.wallPosts.slice(0, 5);
    }
    if (JSON.stringify(compact).length > MAX_DELTA_CACHE_BYTES && compact.data.stories) {
      compact.data.stories = compact.data.stories.slice(0, 2);
    }
    if (JSON.stringify(compact).length > MAX_DELTA_CACHE_BYTES) {
      delete compact.data.wallPosts;
      delete compact.data.stories;
    }
  } catch {}

  return compact;
}

export function buildCompactIdbRecord(state: ClientDeltaCacheState): ClientDeltaCacheState {
  const compacted = buildCompactStorageCopy(state);
  const idbVersions: ClientConfigVersions = { ...compacted.versions };
  delete idbVersions.wall;
  delete idbVersions.stories;
  delete idbVersions.membershipCatalog;
  const idbData: ClientDeltaCacheState['data'] = {
    ...compacted.data,
    emblemsConfig: dehydrateEmblemsConfigForIdb(compacted.data.emblemsConfig)
  };
  delete idbData.wallPosts;
  delete idbData.stories;
  delete idbData.membershipDesignCatalog;
  delete idbData.recentLogins;
  delete idbData.roomStats;
  return {
    versions: idbVersions,
    data: idbData,
    updatedAt: compacted.updatedAt
  };
}

function canonicalJsonValue(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(canonicalJsonValue);
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(val as Record<string, unknown>).sort();
    for (const k of keys) {
      const v = (val as Record<string, unknown>)[k];
      if (v !== undefined) {
        out[k] = canonicalJsonValue(v);
      }
    }
    return out;
  }
  return val;
}

export function computeIdbWriteSignature(record: ClientDeltaCacheState): string {
  return JSON.stringify(canonicalJsonValue({ versions: record.versions, data: record.data }));
}

function openDeltaIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(IDB_DELTA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_DELTA_STORE)) {
          db.createObjectStore(IDB_DELTA_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function readFromIdb(): Promise<ClientDeltaCacheState | null> {
  try {
    const db = await openDeltaIdb();
    return await new Promise<ClientDeltaCacheState | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_DELTA_STORE, 'readonly');
        const store = tx.objectStore(IDB_DELTA_STORE);
        const req = store.get(IDB_DELTA_KEY);
        req.onsuccess = () => resolve((req.result as ClientDeltaCacheState) || null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
        };
      } catch {
        try { db.close(); } catch {}
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

async function writeToIdb(state: ClientDeltaCacheState): Promise<void> {
  try {
    const db = await openDeltaIdb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_DELTA_STORE, 'readwrite');
        const store = tx.objectStore(IDB_DELTA_STORE);
        store.put(state, IDB_DELTA_KEY);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
          resolve();
        };
        tx.onerror = () => {
          try { db.close(); } catch {}
          resolve();
        };
      } catch {
        try { db.close(); } catch {}
        resolve();
      }
    });
  } catch {}
}

export function cleanupLegacyBloatedLocalStorage(force = false): void {
  if ((didCleanupLegacyLs && !force) || typeof window === 'undefined') return;
  didCleanupLegacyLs = true;
  try {
    for (const k of LEGACY_BLOATED_LS_KEYS) {
      localStorage.removeItem(k);
    }
  } catch {}
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase('chathassan_byte_budget_v1');
      indexedDB.deleteDatabase('hassanpro_fp_db');
    }
  } catch {}
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      void window.caches.keys().then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name === 'chathassan-media-v9' ||
                name === 'chathassan-fonts-v1' ||
                (name.startsWith('chathassan-shell-') && name !== 'chathassan-shell-v18')
            )
            .map((name) => window.caches.delete(name))
        )
      ).catch(() => {});
    }
  } catch {}
}

/**
 * Hydrates in-memory delta cache from IndexedDB before initial React render
 * (migrating and deleting any legacy bloated localStorage keys).
 */
export async function hydrateDeltaCacheFromIndexedDb(timeoutMs = 400): Promise<ClientDeltaCacheState> {
  const empty: ClientDeltaCacheState = { versions: {}, data: {}, updatedAt: 0 };
  if (typeof window === 'undefined') {
    inMemoryDeltaCache = empty;
    return empty;
  }

  const applyLoadedState = (rawLoaded: ClientDeltaCacheState, fromLegacy: boolean): ClientDeltaCacheState => {
    let needsCompactionWrite = fromLegacy;
    const rawData = rawLoaded.data && typeof rawLoaded.data === 'object' ? rawLoaded.data : {};
    const rawEmblems = rawData.emblemsConfig as PersistedEmblemsConfig | undefined;
    const hasLegacyBloatedIdbPayload =
      Boolean(rawData.roomStats) ||
      Boolean(rawData.recentLogins) ||
      Boolean(rawLoaded.versions?.roomStats) ||
      Boolean(rawLoaded.versions?.recentLogins) ||
      Boolean((rawLoaded.versions as Record<string, unknown> | undefined)?.registeredMembers) ||
      (Array.isArray(rawData.rooms) &&
        rawData.rooms.some((r) => Boolean((r as ChatRoom & { membersCount?: number }).membersCount || r.activeVoiceCount))) ||
      Boolean(
        rawEmblems &&
          !Array.isArray(rawEmblems.defaultEmblemIds) &&
          Array.isArray(rawEmblems.items) &&
          rawEmblems.items.some((item) => {
            const def = item && DEFAULT_EMBLEM_BY_ID.get(item.id);
            return Boolean(def && isMatchingDefaultEmblem(item, def));
          })
      );

    if (hasLegacyBloatedIdbPayload) {
      needsCompactionWrite = true;
    }

    const rehydratedData: ClientDeltaCacheState['data'] = {
      ...rawData,
      emblemsConfig: rawEmblems ? rehydrateEmblemsConfigFromIdb(rawEmblems) : undefined
    };

    const compacted = buildCompactStorageCopy({
      versions: rawLoaded.versions && typeof rawLoaded.versions === 'object' ? rawLoaded.versions : {},
      data: rehydratedData,
      updatedAt: typeof rawLoaded.updatedAt === 'number' ? rawLoaded.updatedAt : Date.now()
    });
    if (compacted.data.globalAppearance?.activeThemeStyle) {
      registerThemeStyle(
        compacted.data.globalAppearance.activeThemeId || compacted.data.globalAppearance.theme,
        compacted.data.globalAppearance.activeThemeStyle
      );
    }
    inMemoryDeltaCache = compacted;

    const compactRecord = buildCompactIdbRecord(compacted);
    const sig = computeIdbWriteSignature(compactRecord);
    if (needsCompactionWrite) {
      lastSavedIdbSignature = sig;
      void writeToIdb(compactRecord);
    } else {
      lastSavedIdbSignature = sig;
    }

    return inMemoryDeltaCache;
  };

  let loaded: ClientDeltaCacheState | null;
  let loadedFromLegacy = false;
  let timedOut = false;
  const idbReadPromise = readFromIdb().catch(() => null);
  try {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    loaded = await Promise.race<ClientDeltaCacheState | null>([
      idbReadPromise,
      new Promise<null>((resolve) => {
        timerId = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, timeoutMs);
      })
    ]).finally(() => {
      if (timerId !== null) clearTimeout(timerId);
    });
  } catch {
    loaded = null;
  }

  // One-time migration from legacy bloated localStorage key to IndexedDB
  if (!loaded && !timedOut) {
    try {
      const legacyRaw = localStorage.getItem(LEGACY_DELTA_CACHE_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (parsed && typeof parsed === 'object') {
          loaded = {
            versions: parsed.versions && typeof parsed.versions === 'object' ? parsed.versions : {},
            data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
            updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
          };
          loadedFromLegacy = true;
        }
      }
    } catch {}
  }

  cleanupLegacyBloatedLocalStorage();

  if (loaded && typeof loaded === 'object') {
    return applyLoadedState(loaded, loadedFromLegacy);
  }

  inMemoryDeltaCache = empty;

  // If cold IndexedDB open exceeded timeout, still hydrate once it settles so long as no newer state arrived.
  if (timedOut) {
    void idbReadPromise.then((lateLoaded) => {
      if (!lateLoaded || typeof lateLoaded !== 'object') return;
      const cur = inMemoryDeltaCache;
      const isStillEmpty =
        !cur ||
        (cur.updatedAt === 0 &&
          Object.keys(cur.data || {}).length === 0 &&
          Object.keys(cur.versions || {}).length === 0);
      if (isStillEmpty) {
        applyLoadedState(lateLoaded, false);
      }
    });
  }

  return empty;
}

export function readDeltaCache(): ClientDeltaCacheState {
  if (inMemoryDeltaCache) return inMemoryDeltaCache;
  const empty: ClientDeltaCacheState = { versions: {}, data: {}, updatedAt: 0 };
  if (typeof window === 'undefined') return empty;
  // Synchronous fallback if read before hydrate completes: only read tiny versions manifest if legacy absent
  try {
    const legacyRaw = localStorage.getItem(LEGACY_DELTA_CACHE_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (parsed && typeof parsed === 'object') {
        inMemoryDeltaCache = {
          versions: parsed.versions && typeof parsed.versions === 'object' ? parsed.versions : {},
          data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
        };
        return inMemoryDeltaCache;
      }
    }
  } catch {}
  inMemoryDeltaCache = empty;
  return empty;
}

export function getCachedVersions(): ClientConfigVersions {
  const cache = readDeltaCache();
  // Guard: never claim we have a cached version if the underlying IndexedDB data payload is empty
  if (!cache.data || Object.keys(cache.data).length === 0) {
    return {};
  }
  const v = cache.versions;
  return {
    ...(v.emblems && cache.data.emblemsConfig ? { emblems: v.emblems } : {}),
    ...(v.shortcuts && cache.data.shortcuts ? { shortcuts: v.shortcuts } : {}),
    ...(v.roles && cache.data.rolesConfig ? { roles: v.roles } : {}),
    ...(v.appearance && cache.data.globalAppearance ? { appearance: v.appearance } : {}),
    ...(v.wall && cache.data.wallPosts ? { wall: v.wall } : {}),
    ...(v.stories && cache.data.stories ? { stories: v.stories } : {}),
    ...(v.membershipCatalog && cache.data.membershipDesignCatalog ? { membershipCatalog: v.membershipCatalog } : {}),
    ...(v.rooms && cache.data.rooms ? { rooms: v.rooms } : {}),
    ...(v.serverSecurity && cache.data.serverSecurity ? { serverSecurity: v.serverSecurity } : {}),
    ...(v.retentionLimits && cache.data.messageRetentionLimits ? { retentionLimits: v.retentionLimits } : {}),
    ...(v.quality && cache.data.chatQualitySettings ? { quality: v.quality } : {})
  };
}

function flushPendingIdbWrite(): void {
  if (pendingIdbWriteTimer) {
    clearTimeout(pendingIdbWriteTimer);
    pendingIdbWriteTimer = null;
  }
  const record = pendingIdbPersistable;
  pendingIdbPersistable = null;
  if (!record) return;
  const sig = computeIdbWriteSignature(record);
  if (sig === lastSavedIdbSignature) return;
  lastSavedIdbSignature = sig;
  void writeToIdb(record);
}

function ensureUnloadFlushHook(): void {
  if (unloadFlushHooked || typeof window === 'undefined') return;
  unloadFlushHooked = true;
  window.addEventListener('pagehide', flushPendingIdbWrite);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingIdbWrite();
      }
    });
  }
}

function mergeGlobalAppearancePatch(
  current: ClientCachedAppearance | undefined,
  patch: ClientAppearancePatch
): ClientCachedAppearance {
  const { customThemeUpsert, customThemeDeleteId, ...scalarPatch } = patch;
  const merged: ClientCachedAppearance = {
    ...(current || {}),
    ...scalarPatch
  };
  if (scalarPatch.activeThemeStyle) {
    const resolvedThemeId = scalarPatch.activeThemeId || scalarPatch.theme || merged.theme;
    if (resolvedThemeId) {
      merged.activeThemeId = resolvedThemeId;
      registerThemeStyle(resolvedThemeId, scalarPatch.activeThemeStyle);
    }
  } else if (
    scalarPatch.theme &&
    merged.activeThemeId &&
    scalarPatch.theme !== merged.activeThemeId
  ) {
    delete merged.activeThemeStyle;
    delete merged.activeThemeId;
  }
  if (typeof customThemeDeleteId === 'string' && customThemeDeleteId) {
    merged.customThemes = (merged.customThemes || []).filter((t) => t && t.id !== customThemeDeleteId);
  }
  if (customThemeUpsert && typeof customThemeUpsert === 'object' && customThemeUpsert.id) {
    const list = Array.isArray(merged.customThemes) ? [...merged.customThemes] : [];
    const existingIdx = list.findIndex((t) => t && t.id === customThemeUpsert.id);
    if (existingIdx !== -1) {
      list[existingIdx] = customThemeUpsert;
    } else {
      list.unshift(customThemeUpsert);
      if (list.length > 30) {
        list.length = 30;
      }
    }
    merged.customThemes = list;
  }
  return merged;
}

export function saveDeltaCachePatch(patch: {
  versions?: Partial<ClientConfigVersions>;
  data?: Omit<Partial<ClientDeltaCacheState['data']>, 'globalAppearance'> & {
    globalAppearance?: ClientAppearancePatch;
  };
}): ClientDeltaCacheState {
  const current = readDeltaCache();
  const rawPatchData = (patch.data || {}) as Partial<ClientDeltaCacheState['data']> & {
    globalAppearance?: ClientAppearancePatch;
  };
  const patchData: Partial<ClientDeltaCacheState['data']> = {
    ...(rawPatchData as Partial<ClientDeltaCacheState['data']>)
  };
  delete patchData.roomStats;
  delete patchData.recentLogins;
  if (Array.isArray(patchData.rooms)) {
    patchData.rooms = sanitizeRoomsForStorage(patchData.rooms);
  }
  if (rawPatchData.globalAppearance) {
    patchData.globalAppearance = mergeGlobalAppearancePatch(
      current.data.globalAppearance,
      rawPatchData.globalAppearance
    );
  }

  const nextData: ClientDeltaCacheState['data'] = {
    ...current.data,
    ...patchData
  };
  delete nextData.roomStats;
  delete nextData.recentLogins;

  const wallCacheCap = Math.min(10, Math.max(1, nextData.messageRetentionLimits?.wallMaxPosts || 10));
  if (patchData.wallPosts || (patchData.messageRetentionLimits && Array.isArray(nextData.wallPosts))) {
    nextData.wallPosts = sanitizeWallPostsForCache(nextData.wallPosts || [], wallCacheCap);
  }
  if (patchData.stories) {
    nextData.stories = sanitizeStoriesForCache(patchData.stories, 4);
  }

  const nextVersions = sanitizeVersionsForStorage({
    ...current.versions,
    ...(patch.versions || {})
  });

  const next: ClientDeltaCacheState = {
    versions: nextVersions,
    data: nextData,
    updatedAt: Date.now()
  };
  inMemoryDeltaCache = next;

  if (typeof window !== 'undefined') {
    try {
      cleanupLegacyBloatedLocalStorage();
    } catch {}

    const idbRecord = buildCompactIdbRecord(next);
    const sig = computeIdbWriteSignature(idbRecord);
    if (sig !== lastSavedIdbSignature) {
      pendingIdbPersistable = idbRecord;
      ensureUnloadFlushHook();
      if (pendingIdbWriteTimer) {
        clearTimeout(pendingIdbWriteTimer);
      }
      pendingIdbWriteTimer = setTimeout(() => {
        flushPendingIdbWrite();
      }, IDB_WRITE_DEBOUNCE_MS);
    }
  }
  return next;
}
