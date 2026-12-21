import { clampIntPositive } from '../../src/utils/sharedHelpers.ts';

export interface EphemeralFallbackPolicyInput {
  requestedAllowFallback?: boolean;
  isExternalConfigured?: boolean;
  nodeEnv?: string;
  hasPersistentDisk?: boolean;
  allowEnvVar?: string;
}

/**
 * Determines whether media/local ephemeral fallback writes to local disk are allowed.
 * Strict policy:
 * - Explicit ALLOW_EPHEMERAL_LOCAL_FALLBACK=false ALWAYS disables local disk fallback,
 *   even if external Cloudinary storage is not configured.
 * - In production without a persistent disk volume, fallback is disabled unless
 *   ALLOW_EPHEMERAL_LOCAL_FALLBACK=true is explicitly provided.
 */
export function resolveAllowEphemeralLocalFallback(input: EphemeralFallbackPolicyInput): boolean {
  if (input.requestedAllowFallback === false) return false;
  const envVal = String(input.allowEnvVar ?? '').trim().toLowerCase();
  if (envVal === 'false' || envVal === '0' || envVal === 'no') {
    return false;
  }
  const isProd = String(input.nodeEnv ?? '').trim().toLowerCase() === 'production';
  if (isProd && !input.hasPersistentDisk && envVal !== 'true') {
    return false;
  }
  return true;
}

const STATIC_ASSET_PREFIXES = [
  '/assets/',
  '/uploads/',
  '/fonts/',
  '/media/',
  '/avatars/',
  '/banners/',
  '/icons/',
  '/.well-known/'
];

const STATIC_ROOT_FILENAMES = new Set([
  '/sw.js',
  '/manifest.webmanifest',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico'
]);

const STATIC_ASSET_EXT_REGEX =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|gif|svg|ico|avif|woff2?|ttf|otf|eot|mp3|wav|ogg|m4a|aac|mp4|webm|mov|json|webmanifest|xml|txt)$/i;

/**
 * Ensures missing production bundles, images, fonts, audio, or uploaded media
 * return HTTP 404 instead of falling back to index.html.
 */
export function shouldReturn404ForMissingStaticAsset(rawPath?: string | null): boolean {
  const cleanPath = String(rawPath || '')
    .split('?')[0]
    .split('#')[0]
    .trim()
    .toLowerCase();
  if (!cleanPath || cleanPath === '/') return false;
  if (STATIC_ROOT_FILENAMES.has(cleanPath)) return true;
  if (STATIC_ASSET_PREFIXES.some((prefix) => cleanPath.startsWith(prefix))) {
    return true;
  }
  return STATIC_ASSET_EXT_REGEX.test(cleanPath);
}

export interface RetentionLimitsShape {
  roomMaxMessages: number;
  wallMaxPosts: number;
  privateMaxMessages: number;
  ephemeralRoomsMode?: boolean;
  ephemeralPrivateMode?: boolean;
}

export const RETENTION_HARD_CAPS = {
  ROOM_MAX_MIN: 10,
  ROOM_MAX_LIMIT: 500,
  WALL_MAX_MIN: 10,
  WALL_MAX_LIMIT: 300,
  PRIVATE_MAX_MIN: 10,
  PRIVATE_MAX_LIMIT: 300,
  MONITOR_LOGS_RAM_CAP: 1500,
  IP_HISTORY_CAP: 20,
  FINGERPRINT_HISTORY_CAP: 15,
  DEVICE_HISTORY_CAP: 10,
  POINTS_LEDGER_USERS_CAP: 500,
  GUEST_SESSION_IDLE_MS: 15 * 60 * 1000,
  OFFLINE_PM_PER_USER_CAP: 100,
  OFFLINE_PM_TOTAL_USERS_CAP: 1000,
  OFFLINE_PM_MAX_AGE_MS: 30 * 24 * 60 * 60 * 1000,
  PRIVATE_CHAT_PAIRS_RAM_CAP: 1000,
  UID_TO_USERNAME_MAP_CAP: 3000,
  FINGERPRINT_MAP_CAP: 5000,
  FINGERPRINT_ACCOUNTS_PER_KEY_CAP: 100,
  IP_ACCOUNTS_MAP_CAP: 2000,
  IP_ACCOUNTS_PER_KEY_CAP: 100,
  PUSH_SUBSCRIPTIONS_MAX_USERS: 1500,
  PUSH_SUBSCRIPTION_MAX_AGE_MS: 90 * 24 * 60 * 60 * 1000,
  ORPHAN_MEDIA_QUEUE_CAP: 2000
} as const;

export const clampRetentionNumber = clampIntPositive;

export function clampMessageRetentionLimits(
  input: Partial<RetentionLimitsShape> | null | undefined,
  base: RetentionLimitsShape = {
    roomMaxMessages: 200,
    wallMaxPosts: 100,
    privateMaxMessages: 100,
    ephemeralRoomsMode: true,
    ephemeralPrivateMode: true
  }
): RetentionLimitsShape {
  const src = input && typeof input === 'object' ? input : {};
  return {
    roomMaxMessages: clampRetentionNumber(
      src.roomMaxMessages,
      RETENTION_HARD_CAPS.ROOM_MAX_MIN,
      RETENTION_HARD_CAPS.ROOM_MAX_LIMIT,
      clampRetentionNumber(base.roomMaxMessages, RETENTION_HARD_CAPS.ROOM_MAX_MIN, RETENTION_HARD_CAPS.ROOM_MAX_LIMIT, 200)
    ),
    wallMaxPosts: clampRetentionNumber(
      src.wallMaxPosts,
      RETENTION_HARD_CAPS.WALL_MAX_MIN,
      RETENTION_HARD_CAPS.WALL_MAX_LIMIT,
      clampRetentionNumber(base.wallMaxPosts, RETENTION_HARD_CAPS.WALL_MAX_MIN, RETENTION_HARD_CAPS.WALL_MAX_LIMIT, 100)
    ),
    privateMaxMessages: clampRetentionNumber(
      src.privateMaxMessages,
      RETENTION_HARD_CAPS.PRIVATE_MAX_MIN,
      RETENTION_HARD_CAPS.PRIVATE_MAX_LIMIT,
      clampRetentionNumber(base.privateMaxMessages, RETENTION_HARD_CAPS.PRIVATE_MAX_MIN, RETENTION_HARD_CAPS.PRIVATE_MAX_LIMIT, 100)
    ),
    ephemeralRoomsMode:
      src.ephemeralRoomsMode !== undefined ? Boolean(src.ephemeralRoomsMode) : base.ephemeralRoomsMode !== false,
    ephemeralPrivateMode:
      src.ephemeralPrivateMode !== undefined ? Boolean(src.ephemeralPrivateMode) : base.ephemeralPrivateMode !== false
  };
}

export function pruneMessagesByRoomLimit<T extends { room?: string }>(msgs: T[], roomMax: number): T[] {
  const limit = clampRetentionNumber(roomMax, 1, RETENTION_HARD_CAPS.ROOM_MAX_LIMIT, 200);
  if (!Array.isArray(msgs) || msgs.length === 0) return msgs;
  const countByRoom: Record<string, number> = {};
  const keep = new Array<boolean>(msgs.length).fill(true);
  let removed = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m) {
      keep[i] = false;
      removed++;
      continue;
    }
    const r = String(m.room || 'الغرفة العامة').trim().toLowerCase();
    countByRoom[r] = (countByRoom[r] || 0) + 1;
    if (countByRoom[r] > limit) {
      keep[i] = false;
      removed++;
    }
  }
  return removed > 0 ? msgs.filter((_, idx) => keep[idx]) : msgs;
}

export function pushBoundedUniqueHistory(
  arr: string[] | undefined,
  item: string | undefined | null,
  maxItems: number
): string[] {
  const list = Array.isArray(arr) ? arr.slice() : [];
  const val = typeof item === 'string' ? item.trim() : '';
  if (val) {
    const existingIdx = list.indexOf(val);
    if (existingIdx !== -1) {
      list.splice(existingIdx, 1);
    }
    list.push(val);
  }
  const safeMax = Math.max(1, Math.floor(maxItems));
  if (list.length > safeMax) {
    return list.slice(list.length - safeMax);
  }
  return list;
}

export function pruneOfflinePmQueue<T extends { timestamp?: number }>(
  queue: T[],
  maxPerUser: number = RETENTION_HARD_CAPS.OFFLINE_PM_PER_USER_CAP,
  maxAgeMs: number = RETENTION_HARD_CAPS.OFFLINE_PM_MAX_AGE_MS,
  now: number = Date.now()
): { kept: T[]; removed: T[] } {
  if (!Array.isArray(queue) || queue.length === 0) {
    return { kept: [], removed: [] };
  }
  const safeMax = Math.max(1, Math.floor(maxPerUser));
  const safeAgeMs = Math.max(60_000, Math.floor(maxAgeMs));
  const cutoff = now - safeAgeMs;
  const fresh: T[] = [];
  const removed: T[] = [];
  for (const item of queue) {
    if (!item || typeof item !== 'object') continue;
    const ts = typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) ? item.timestamp : 0;
    if (ts > 0 && ts < cutoff) {
      removed.push(item);
    } else {
      fresh.push(item);
    }
  }
  if (fresh.length > safeMax) {
    const overflow = fresh.length - safeMax;
    removed.push(...fresh.slice(0, overflow));
    return { kept: fresh.slice(overflow), removed };
  }
  return { kept: fresh, removed };
}

function getNewestBucketTimestamp<T extends { timestamp?: number }>(msgs: T[]): number {
  if (!Array.isArray(msgs) || msgs.length === 0) return 0;
  let newest = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const ts = msgs[i]?.timestamp;
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > newest) {
      newest = ts;
    }
  }
  return newest;
}

export function evictOldestListBuckets<T extends { timestamp?: number }>(
  map: Map<string, T[]>,
  maxBuckets: number
): Array<{ key: string; messages: T[] }> {
  const safeMax = Math.max(1, Math.floor(maxBuckets));
  const evicted: Array<{ key: string; messages: T[] }> = [];
  for (const [k, list] of map.entries()) {
    if (!Array.isArray(list) || list.length === 0) {
      map.delete(k);
    }
  }
  if (map.size <= safeMax) return evicted;
  const ranked = Array.from(map.entries()).map(([key, messages]) => ({
    key,
    messages,
    newestTs: getNewestBucketTimestamp(messages)
  }));
  ranked.sort((a, b) => a.newestTs - b.newestTs);
  const excess = ranked.length - safeMax;
  for (let i = 0; i < excess; i++) {
    const target = ranked[i];
    map.delete(target.key);
    evicted.push({ key: target.key, messages: target.messages });
  }
  return evicted;
}

export function setBoundedLruMapEntry<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  const safeMax = Math.max(1, Math.floor(maxSize));
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > safeMax) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function addBoundedSetMapEntry(
  map: Map<string, Set<string>>,
  key: string,
  value: string,
  maxMapSize: number,
  maxSetSize: number
): void {
  const safeMaxMap = Math.max(1, Math.floor(maxMapSize));
  const safeMaxSet = Math.max(1, Math.floor(maxSetSize));
  const existing = map.get(key);
  const set = existing ?? new Set<string>();
  if (existing) {
    map.delete(key);
  }
  map.set(key, set);

  if (set.has(value)) {
    set.delete(value);
  }
  set.add(value);
  while (set.size > safeMaxSet) {
    const oldestVal = set.values().next().value;
    if (oldestVal === undefined) break;
    set.delete(oldestVal);
  }

  while (map.size > safeMaxMap) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function pruneBoundedPushSubscriptionsMap<T extends { updatedAt?: number }>(
  map: Map<string, T[]>,
  maxUsers: number = RETENTION_HARD_CAPS.PUSH_SUBSCRIPTIONS_MAX_USERS,
  maxAgeMs: number = RETENTION_HARD_CAPS.PUSH_SUBSCRIPTION_MAX_AGE_MS,
  now: number = Date.now()
): boolean {
  const safeMaxUsers = Math.max(1, Math.floor(maxUsers));
  const safeAgeMs = Math.max(60_000, Math.floor(maxAgeMs));
  const cutoff = now - safeAgeMs;
  let changed = false;

  for (const [userKey, list] of Array.from(map.entries())) {
    if (!Array.isArray(list) || list.length === 0) {
      map.delete(userKey);
      changed = true;
      continue;
    }
    const fresh = list.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const ts = typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0;
      return ts === 0 || ts >= cutoff;
    });
    if (fresh.length !== list.length) {
      changed = true;
      if (fresh.length === 0) {
        map.delete(userKey);
      } else {
        map.set(userKey, fresh);
      }
    }
  }

  if (map.size > safeMaxUsers) {
    const ranked = Array.from(map.entries()).map(([userKey, list]) => {
      let newest = 0;
      for (const item of list) {
        const ts = typeof item?.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0;
        if (ts > newest) newest = ts;
      }
      return { userKey, newest };
    });
    ranked.sort((a, b) => a.newest - b.newest);
    const excess = ranked.length - safeMaxUsers;
    for (let i = 0; i < excess; i++) {
      map.delete(ranked[i].userKey);
      changed = true;
    }
  }

  return changed;
}
