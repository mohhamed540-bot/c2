import type { RegisteredMemberSummary, WallPost } from '../types/chat';
import {
  APP_LOCAL_KEYS,
  readMigratedStorage,
  removeMigratedStorage,
  writeMigratedStorage
} from './storageKeys';

export const DRAWER_SNAPSHOT_MAX_MEMBERS = 30;
export const DRAWER_SNAPSHOT_MAX_WALL_POSTS = 10;
export const DRAWER_SNAPSHOT_MAX_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 280;
const MAX_POST_TEXT_LENGTH = 220;
const MAX_QUOTE_LENGTH = 60;

export interface DrawerSnapshotCacheData {
  members: RegisteredMemberSummary[];
  wallPosts: WallPost[];
  membersVersion?: string;
  wallVersion?: string;
  membersComplete?: boolean;
  wallComplete?: boolean;
  savedAt: number;
}

function sanitizeVersionTag(version?: string): string | undefined {
  if (!version || typeof version !== 'string') return undefined;
  const trimmed = version.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return trimmed;
}

function sanitizeSafeUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return undefined;
  if (/^data:/i.test(trimmed) || /^blob:/i.test(trimmed)) return undefined;
  if (/^https:\/\//i.test(trimmed) || /^http:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return undefined;
}

function isMemberSnapshotLossless(m: RegisteredMemberSummary): boolean {
  if (!m || typeof m.username !== 'string' || !m.username.trim()) return false;
  if (m.displayName && m.displayName.length > 60) return false;
  if (typeof m.flag === 'string' && m.flag.length > 12) return false;
  if (typeof m.statusQuote === 'string' && m.statusQuote.length > MAX_QUOTE_LENGTH) return false;
  if (m.statusColor && m.statusColor.length > 32) return false;
  if (m.nameColor && m.nameColor.length > 32) return false;
  if (m.nameGradient && m.nameGradient.length > 120) return false;
  if (m.currentRoom && m.currentRoom.length > 60) return false;
  if (m.avatarUrl && sanitizeSafeUrl(m.avatarUrl) !== m.avatarUrl.trim()) return false;
  if (m.nameBannerUrl && sanitizeSafeUrl(m.nameBannerUrl) !== m.nameBannerUrl.trim()) return false;
  if (m.memberBg || m.profileBg || typeof m.memberBgAspect === 'number') return false;
  if (m.avatarFrame) return false;
  if (Array.isArray(m.giftBadges) && m.giftBadges.length > 0) return false;
  if (typeof m.likes === 'number' && m.likes > 0) return false;
  if (typeof m.points === 'number' && m.points > 0) return false;
  return true;
}

function isWallPostSnapshotLossless(p: WallPost): boolean {
  if (!p || typeof p.id !== 'string' || !p.id || typeof p.username !== 'string' || !p.username.trim()) {
    return false;
  }
  if (typeof p.text === 'string' && p.text.length > MAX_POST_TEXT_LENGTH) return false;
  if (typeof p.time === 'string' && p.time.length > 40) return false;
  if (p.displayName && p.displayName.length > 60) return false;
  if (p.nameColor && p.nameColor.length > 32) return false;
  if (p.textColor && p.textColor.length > 32) return false;
  if (p.nameGradient && p.nameGradient.length > 120) return false;
  if (p.flag && p.flag.length > 12) return false;
  if (Array.isArray(p.comments) && p.comments.length > 0) return false;
  if (Array.isArray(p.likedUsers) && p.likedUsers.length > 0) return false;
  const rawAvatar = p.avatarUrl || p.userAvatar;
  if (rawAvatar && sanitizeSafeUrl(rawAvatar) !== rawAvatar.trim()) return false;
  if (p.nameBannerUrl && sanitizeSafeUrl(p.nameBannerUrl) !== p.nameBannerUrl.trim()) return false;
  if (p.mediaUrl) {
    if (!p.mediaType || sanitizeSafeUrl(p.mediaUrl) !== p.mediaUrl.trim()) return false;
  }
  return true;
}

export function compactMembersForSnapshot(
  members: RegisteredMemberSummary[],
  limit = DRAWER_SNAPSHOT_MAX_MEMBERS
): RegisteredMemberSummary[] {
  if (!Array.isArray(members) || members.length === 0) return [];
  const cap = Math.max(1, Math.min(DRAWER_SNAPSHOT_MAX_MEMBERS, limit));
  const out: RegisteredMemberSummary[] = [];
  for (let i = 0; i < members.length && out.length < cap; i++) {
    const m = members[i];
    if (!m || typeof m.username !== 'string' || !m.username.trim()) continue;
    const item: RegisteredMemberSummary = {
      username: m.username.trim(),
      role: typeof m.role === 'string' && m.role ? m.role : 'member',
      flag: typeof m.flag === 'string' ? m.flag.slice(0, 12) : '',
      statusQuote: typeof m.statusQuote === 'string' ? m.statusQuote.slice(0, MAX_QUOTE_LENGTH) : '',
      isOnline: false,
      presenceState: 'offline'
    };
    if (m.displayName) item.displayName = m.displayName.slice(0, 60);
    if (typeof m.flagNumber === 'number' && Number.isFinite(m.flagNumber)) item.flagNumber = m.flagNumber;
    if (m.statusColor) item.statusColor = m.statusColor.slice(0, 32);
    if (m.nameColor) item.nameColor = m.nameColor.slice(0, 32);
    if (m.nameGradient) item.nameGradient = m.nameGradient.slice(0, 120);
    const safeAvatar = sanitizeSafeUrl(m.avatarUrl);
    if (safeAvatar) item.avatarUrl = safeAvatar;
    const safeBanner = sanitizeSafeUrl(m.nameBannerUrl);
    if (safeBanner) item.nameBannerUrl = safeBanner;
    if (m.currentRoom) item.currentRoom = m.currentRoom.slice(0, 60);
    if (typeof m.lastSeen === 'number' && Number.isFinite(m.lastSeen)) item.lastSeen = m.lastSeen;
    out.push(item);
  }
  return out;
}

export function compactWallPostsForSnapshot(
  posts: WallPost[],
  limit = DRAWER_SNAPSHOT_MAX_WALL_POSTS
): WallPost[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];
  const cap = Math.max(1, Math.min(DRAWER_SNAPSHOT_MAX_WALL_POSTS, limit));
  const out: WallPost[] = [];
  for (let i = 0; i < posts.length && out.length < cap; i++) {
    const p = posts[i];
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.username !== 'string' || !p.username.trim()) {
      continue;
    }
    const item: WallPost = {
      id: p.id,
      username: p.username.trim(),
      text: typeof p.text === 'string' ? p.text.slice(0, MAX_POST_TEXT_LENGTH) : '',
      time: typeof p.time === 'string' ? p.time.slice(0, 40) : '',
      likes: typeof p.likes === 'number' && Number.isFinite(p.likes) ? p.likes : 0,
      commentsCount:
        typeof p.commentsCount === 'number' && Number.isFinite(p.commentsCount) ? p.commentsCount : 0
    };
    if (p.displayName) item.displayName = p.displayName.slice(0, 60);
    const safeAvatar = sanitizeSafeUrl(p.avatarUrl || p.userAvatar);
    if (safeAvatar) item.avatarUrl = safeAvatar;
    const safeBanner = sanitizeSafeUrl(p.nameBannerUrl);
    if (safeBanner) item.nameBannerUrl = safeBanner;
    if (p.nameColor) item.nameColor = p.nameColor.slice(0, 32);
    if (p.textColor) item.textColor = p.textColor.slice(0, 32);
    if (p.nameGradient) item.nameGradient = p.nameGradient.slice(0, 120);
    if (p.flag) item.flag = p.flag.slice(0, 12);
    const safeMedia = sanitizeSafeUrl(p.mediaUrl);
    if (safeMedia && p.mediaType) {
      item.mediaUrl = safeMedia;
      item.mediaType = p.mediaType;
    }
    if (typeof p.audioDuration === 'number' && Number.isFinite(p.audioDuration)) {
      item.audioDuration = p.audioDuration;
    }
    if (p.category === 'posts' || p.category === 'quick') item.category = p.category;
    if (typeof p.timestamp === 'number' && Number.isFinite(p.timestamp)) item.timestamp = p.timestamp;
    if (typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt)) item.updatedAt = p.updatedAt;
    if (p.isEdited) item.isEdited = true;
    out.push(item);
  }
  return out;
}

export function serializeDrawerSnapshot(input: {
  members: RegisteredMemberSummary[];
  wallPosts: WallPost[];
  membersVersion?: string;
  wallVersion?: string;
  savedAt?: number;
}): string | null {
  const rawMembersCount = Array.isArray(input.members) ? input.members.length : 0;
  const rawWallCount = Array.isArray(input.wallPosts) ? input.wallPosts.length : 0;
  const payload: DrawerSnapshotCacheData = {
    members: compactMembersForSnapshot(input.members),
    wallPosts: compactWallPostsForSnapshot(input.wallPosts),
    savedAt: typeof input.savedAt === 'number' ? input.savedAt : Date.now()
  };

  const safeMembersVersion = sanitizeVersionTag(input.membersVersion);
  const safeWallVersion = sanitizeVersionTag(input.wallVersion);
  const membersAllLossless =
    rawMembersCount > 0 &&
    payload.members.length === rawMembersCount &&
    input.members.every(isMemberSnapshotLossless);
  const wallAllLossless =
    rawWallCount > 0 &&
    payload.wallPosts.length === rawWallCount &&
    input.wallPosts.every(isWallPostSnapshotLossless);
  if (safeMembersVersion && membersAllLossless) {
    payload.membersVersion = safeMembersVersion;
    payload.membersComplete = true;
  }
  if (safeWallVersion && wallAllLossless) {
    payload.wallVersion = safeWallVersion;
    payload.wallComplete = true;
  }

  if (payload.members.length === 0 && payload.wallPosts.length === 0) {
    return null;
  }

  let json = JSON.stringify(payload);
  while (json.length > DRAWER_SNAPSHOT_MAX_BYTES && payload.wallPosts.length > 0) {
    payload.wallPosts.pop();
    delete payload.wallVersion;
    delete payload.wallComplete;
    json = JSON.stringify(payload);
  }
  while (json.length > DRAWER_SNAPSHOT_MAX_BYTES && payload.members.length > 0) {
    payload.members.pop();
    delete payload.membersVersion;
    delete payload.membersComplete;
    json = JSON.stringify(payload);
  }
  if (json.length > DRAWER_SNAPSHOT_MAX_BYTES) {
    return null;
  }
  return json;
}

export function saveDrawerSnapshotCache(input: {
  members: RegisteredMemberSummary[];
  wallPosts: WallPost[];
  membersVersion?: string;
  wallVersion?: string;
}): boolean {
  const json = serializeDrawerSnapshot(input);
  if (!json) return false;
  writeMigratedStorage('local', APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE, json);
  return true;
}

export function readDrawerSnapshotCache(): DrawerSnapshotCacheData {
  const empty: DrawerSnapshotCacheData = { members: [], wallPosts: [], savedAt: 0 };
  const raw = readMigratedStorage('local', APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE);
  if (!raw || raw.length > DRAWER_SNAPSHOT_MAX_BYTES + 1024) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<DrawerSnapshotCacheData>;
    if (!parsed || typeof parsed !== 'object') return empty;
    const members = compactMembersForSnapshot(Array.isArray(parsed.members) ? parsed.members : []);
    const wallPosts = compactWallPostsForSnapshot(Array.isArray(parsed.wallPosts) ? parsed.wallPosts : []);
    const membersVersion =
      parsed.membersComplete === true && members.length > 0 ? sanitizeVersionTag(parsed.membersVersion) : undefined;
    const wallVersion =
      parsed.wallComplete === true && wallPosts.length > 0 ? sanitizeVersionTag(parsed.wallVersion) : undefined;
    return {
      members,
      wallPosts,
      ...(membersVersion ? { membersVersion, membersComplete: true } : {}),
      ...(wallVersion ? { wallVersion, wallComplete: true } : {}),
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : 0
    };
  } catch {
    removeMigratedStorage('local', APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE);
    return empty;
  }
}

export function clearDrawerSnapshotCache(): void {
  removeMigratedStorage('local', APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE);
}
