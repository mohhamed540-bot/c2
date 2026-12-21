import crypto from 'crypto';
import type express from 'express';
import type { Socket as SocketIOSocket } from 'socket.io';
import {
  clearUserRaiseHandEverywhere,
  getRaiseHandQueue,
  removeLiveKitParticipant
} from '../audio/sfuAdapter.ts';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import {
  emitToAuthorizedStaff,
  isSupremeHassan
} from '../config/configStore.ts';
import { dataManager } from '../data/dataAdapter.ts';
import {
  extractSessionAuthFromRequest,
  isCrossSiteRequest,
  isHttpsRequest
} from '../http/authCookieHelpers.ts';
import { clearVoiceFallbackForUser } from '../sockets/voiceMicHandlers.ts';
import {
  activeSessions,
  adminPanelUsers,
  bannedUsers,
  fingerprintToAccountsMap,
  getRegisteredMember,
  getServerIo,
  ipToAccountsMap,
  ipToCountryMap,
  ipToDeviceMap,
  ipToFingerprintMap,
  pendingAwayTimers,
  pendingCookieGrants,
  pendingMicGraceTimers,
  pendingSocketWarnings,
  registeredMembers,
  revokedSessionTokens,
  revokedUsernameBeforeIat,
  serverRuntimeHooks,
  serverState,
  toPublicConnectedUser,
  uidToUsernameMap,
  usernameToSessionMap,
  users,
  WAITING_ROOM_ID,
  bumpRegisteredMembersVersion
} from '../state/serverState.ts';
import type {
  AnnotatedSocket,
  PendingSocketWarningItem,
  PersistedSessionRevocations,
  RegisteredMemberInfo,
  UserSession
} from '../types.ts';
import { serverLogger as logger } from '../utils/logger.ts';
import { hashPassword } from '../utils/passwordAndMediaUtils.ts';
import {
  addBoundedSetMapEntry,
  pushBoundedUniqueHistory,
  RETENTION_HARD_CAPS,
  setBoundedLruMapEntry
} from '../utils/retentionAndMediaPolicy.ts';
import {
  getCrossBrowserHwId,
  getHardwareCore,
  getPersistentUid,
  parseFingerprintComponents
} from './deviceFingerprint.ts';

export function loadOrCreateSessionSigningSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || process.env.SESSION_SIGNING_SECRET || '').trim();
  if (envSecret) return envSecret;

  if (serverState.ephemeralInMemorySigningSecret) {
    return serverState.ephemeralInMemorySigningSecret;
  }

  if (process.env.NODE_ENV === 'production') {
    serverState.ephemeralInMemorySigningSecret = crypto.randomBytes(32).toString('hex');
    if (!serverState.warnedMissingSessionSecretInProd) {
      serverState.warnedMissingSessionSecretInProd = true;
      logger.warn(
        '⚠️ [Security] SESSION_SECRET is not set in production; using an ephemeral in-memory signing key (set SESSION_SECRET in environment variables for persistent sessions across restarts).'
      );
    }
    return serverState.ephemeralInMemorySigningSecret;
  }

  // Non-production fallback: keep ephemeral in-memory key without writing plaintext secret files to disk
  serverState.ephemeralInMemorySigningSecret = crypto.randomBytes(32).toString('hex');
  return serverState.ephemeralInMemorySigningSecret;
}

export function initSessionSigningSecret() {
  serverState.sessionSigningSecret = loadOrCreateSessionSigningSecret();
}

export function computeOpaqueUserId(lowerUsername: string): string {
  if (!serverState.sessionSigningSecret) {
    initSessionSigningSecret();
  }
  return `uid_${crypto.createHmac('sha256', serverState.sessionSigningSecret).update(`uid:${lowerUsername}`).digest('hex').slice(0, 20)}`;
}

export function getOpaqueUserId(username: string): string {
  const lower = username.trim().toLowerCase();
  const uid = computeOpaqueUserId(lower);
  setBoundedLruMapEntry(uidToUsernameMap, uid, lower, RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP);
  return uid;
}

export function resolveUsernameFromUid(uid?: string | null): string | null {
  if (!uid || typeof uid !== 'string') return null;
  const cached = uidToUsernameMap.get(uid);
  if (cached) {
    setBoundedLruMapEntry(uidToUsernameMap, uid, cached, RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP);
    return cached;
  }
  if (typeof registeredMembers !== 'undefined') {
    for (const key of Object.keys(registeredMembers)) {
      const lower = key.toLowerCase();
      if (computeOpaqueUserId(lower) === uid) {
        setBoundedLruMapEntry(uidToUsernameMap, uid, lower, RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP);
        return lower;
      }
    }
  }
  for (const sess of activeSessions.values()) {
    const uname = sess.user?.username;
    if (uname) {
      const lower = uname.toLowerCase();
      if (computeOpaqueUserId(lower) === uid) {
        setBoundedLruMapEntry(uidToUsernameMap, uid, lower, RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP);
        return lower;
      }
    }
  }
  return null;
}

export function issueCookieGrant(sessionToken: string, username: string): string {
  const now = Date.now();
  if (pendingCookieGrants.size > 500) {
    for (const [k, v] of pendingCookieGrants.entries()) {
      if (v.expiresAt <= now) pendingCookieGrants.delete(k);
    }
  }
  const grant = crypto.randomBytes(24).toString('hex');
  pendingCookieGrants.set(grant, {
    sessionToken,
    username: username.trim(),
    expiresAt: now + 60_000
  });
  return grant;
}

export function pruneRevokedTokens() {
  const now = Date.now();
  const cutoffMaxAge = 7 * 24 * 60 * 60 * 1000;
  for (const [tok, exp] of revokedSessionTokens.entries()) {
    if (exp <= now) revokedSessionTokens.delete(tok);
  }
  for (const [uname, ts] of revokedUsernameBeforeIat.entries()) {
    if (ts <= now - cutoffMaxAge) revokedUsernameBeforeIat.delete(uname);
  }
  if (revokedSessionTokens.size > 5000) {
    const excess = revokedSessionTokens.size - 5000;
    let removed = 0;
    for (const key of revokedSessionTokens.keys()) {
      revokedSessionTokens.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function serializeSessionRevocations(): PersistedSessionRevocations {
  pruneRevokedTokens();
  const now = Date.now();
  const tokens: Record<string, number> = {};
  for (const [tok, exp] of revokedSessionTokens.entries()) {
    if (exp > now) tokens[tok] = exp;
  }
  const usernameCutoffs: Record<string, number> = {};
  for (const [uname, ts] of revokedUsernameBeforeIat.entries()) {
    usernameCutoffs[uname] = ts;
  }
  return { tokens, usernameCutoffs };
}

export function loadSessionRevocations() {
  try {
    const data = dataManager.loadSync<PersistedSessionRevocations>('session_revocations', { tokens: {}, usernameCutoffs: {} });
    const now = Date.now();
    const cutoffMaxAge = 7 * 24 * 60 * 60 * 1000;
    if (data && typeof data === 'object') {
      if (data.tokens && typeof data.tokens === 'object') {
        for (const [tok, exp] of Object.entries(data.tokens)) {
          if (typeof exp === 'number' && exp > now) {
            revokedSessionTokens.set(tok, exp);
          }
        }
      }
      if (data.usernameCutoffs && typeof data.usernameCutoffs === 'object') {
        for (const [uname, ts] of Object.entries(data.usernameCutoffs)) {
          if (typeof ts === 'number' && ts > now - cutoffMaxAge) {
            const lower = uname.toLowerCase();
            const existing = revokedUsernameBeforeIat.get(lower) || 0;
            if (ts > existing) revokedUsernameBeforeIat.set(lower, ts);
          }
        }
      }
    }
    pruneRevokedTokens();
  } catch (err) {
    logger.error('[Data Layer] Error loading session_revocations:', err);
  }
}

export function saveSessionRevocations(immediate = false) {
  if (immediate) {
    if (serverState.saveSessionRevocationsTimer) {
      clearTimeout(serverState.saveSessionRevocationsTimer);
      serverState.saveSessionRevocationsTimer = null;
    }
    dataManager.save('session_revocations', serializeSessionRevocations()).catch(() => {});
    return;
  }
  if (serverState.saveSessionRevocationsTimer) clearTimeout(serverState.saveSessionRevocationsTimer);
  serverState.saveSessionRevocationsTimer = setTimeout(() => {
    serverState.saveSessionRevocationsTimer = null;
    dataManager.save('session_revocations', serializeSessionRevocations()).catch(() => {});
  }, 300);
}

export function getMemberTokenVersion(username?: string): number {
  if (!username) return 1;
  const reg = getRegisteredMember(username);
  return Math.max(1, reg?.member.tokenVersion || 1);
}

export function bumpMemberTokenVersion(username?: string): number {
  if (!username) return 1;
  const reg = getRegisteredMember(username);
  if (!reg) return 1;
  const nextVer = Math.max(1, reg.member.tokenVersion || 1) + 1;
  reg.member.tokenVersion = nextVer;
  saveMembers();
  return nextVer;
}

export function revokeUserSessionTokens(options: {
  sessionToken?: string;
  username?: string;
  bumpVersion?: boolean;
  excludeToken?: string;
  skipClusterBroadcast?: boolean;
}) {
  const { sessionToken, username, bumpVersion = false, excludeToken, skipClusterBroadcast = false } = options;
  pruneRevokedTokens();
  const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000;

  if (sessionToken && sessionToken !== excludeToken) {
    const existing = activeSessions.get(sessionToken);
    if (existing) {
      existing.isExplicitlyLoggedOut = true;
      activeSessions.delete(sessionToken);
    }
    revokedSessionTokens.set(sessionToken, expiry);
  }

  if (username) {
    const lower = username.trim().toLowerCase();
    for (const [tok, sess] of activeSessions.entries()) {
      if (tok !== excludeToken && sess.user?.username?.toLowerCase() === lower) {
        sess.isExplicitlyLoggedOut = true;
        activeSessions.delete(tok);
        revokedSessionTokens.set(tok, expiry);
        if (!skipClusterBroadcast) {
          void sharedClusterStore.deleteClusterSession(tok);
        }
      }
    }
    if (!excludeToken) {
      usernameToSessionMap.delete(lower);
    }
    revokedUsernameBeforeIat.set(lower, Date.now());
    if (bumpVersion) {
      bumpMemberTokenVersion(username);
    }
  }
  persistActiveSessions();
  saveSessionRevocations();

  if (!skipClusterBroadcast) {
    if (sessionToken && sessionToken !== excludeToken) {
      void sharedClusterStore.deleteClusterSession(sessionToken);
    }
    void sharedClusterStore.publishSessionRevocation({
      sessionToken,
      username,
      bumpVersion,
      excludeToken
    });
  }
}

export function sanitizeSessionForCluster(sess: UserSession): Record<string, unknown> {
  return {
    sessionToken: sess.sessionToken,
    user: toPublicConnectedUser(sess.user, { includePii: false }),
    currentSocketId: sess.currentSocketId,
    lastActiveTime: sess.lastActiveTime,
    isExplicitlyLoggedOut: Boolean(sess.isExplicitlyLoggedOut),
    tokenVersion: sess.tokenVersion
  };
}

export function registerActiveSession(sess: UserSession, opts: { skipClusterSync?: boolean } = {}) {
  if (!sess || !sess.sessionToken || !sess.user?.username) return;
  activeSessions.set(sess.sessionToken, sess);
  usernameToSessionMap.set(sess.user.username.trim().toLowerCase(), sess.sessionToken);
  if (!opts.skipClusterSync && !sess.isExplicitlyLoggedOut) {
    void sharedClusterStore.syncClusterSession(sess.sessionToken, sanitizeSessionForCluster(sess));
  }
}

export function signSessionToken(username: string, tokenVersion?: number): string {
  if (!serverState.sessionSigningSecret) {
    initSessionSigningSecret();
  }
  const v = typeof tokenVersion === 'number' && tokenVersion >= 1 ? tokenVersion : getMemberTokenVersion(username);
  const uid = getOpaqueUserId(username);
  const payloadObj = {
    uid,
    v,
    iat: Date.now(),
    n: crypto.randomBytes(8).toString('hex')
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sigHex = crypto.createHmac('sha256', serverState.sessionSigningSecret).update(payloadB64).digest('hex');
  return `tok_${payloadB64}.${sigHex}`;
}

export function verifySignedSessionTokenPayload(
  token: string,
  expectedUsername?: string
): { username: string; version: number; iat: number } | null {
  if (!serverState.sessionSigningSecret) {
    initSessionSigningSecret();
  }
  if (!token || typeof token !== 'string' || !token.startsWith('tok_')) return null;
  if (revokedSessionTokens.has(token)) return null;
  const raw = token.slice(4);
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = raw.slice(0, dotIdx);
  const sigHex = raw.slice(dotIdx + 1);
  if (!/^[a-f0-9]{64}$/i.test(sigHex)) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', serverState.sessionSigningSecret).update(payloadB64).digest('hex');
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      u?: string;
      v?: number;
      iat?: number;
    };
    const resolvedU =
      (parsed?.uid && typeof parsed.uid === 'string' ? resolveUsernameFromUid(parsed.uid) : null) ||
      (parsed?.u && typeof parsed.u === 'string' ? parsed.u.toLowerCase() : null);
    if (!resolvedU) return null;
    const lowerU = resolvedU.toLowerCase();
    if (expectedUsername && lowerU !== expectedUsername.trim().toLowerCase()) {
      return null;
    }
    const tokenIat = typeof parsed.iat === 'number' ? parsed.iat : 0;
    const cutoff = revokedUsernameBeforeIat.get(lowerU);
    if (cutoff && tokenIat <= cutoff) {
      return null;
    }
    const tokenVer = typeof parsed.v === 'number' && parsed.v >= 1 ? parsed.v : 1;
    const minVer = getMemberTokenVersion(lowerU);
    if (tokenVer < minVer) {
      return null;
    }
    return { username: lowerU, version: tokenVer, iat: tokenIat };
  } catch {
    return null;
  }
}

export function getOpaqueSessionId(token: string): string {
  if (!serverState.sessionSigningSecret) {
    initSessionSigningSecret();
  }
  return crypto.createHmac('sha256', serverState.sessionSigningSecret).update(`sid:${token}`).digest('hex').slice(0, 24);
}

export function hydrateInitialSessions() {
  try {
    const loadedSessions = dataManager.loadSessionsSync<Record<string, UserSession>>({});
    if (loadedSessions && typeof loadedSessions === 'object') {
      (Object.values(loadedSessions) as UserSession[]).forEach((sess) => {
        if (
          sess &&
          sess.sessionToken &&
          sess.user &&
          !sess.isExplicitlyLoggedOut &&
          !revokedSessionTokens.has(sess.sessionToken)
        ) {
          activeSessions.set(sess.sessionToken, sess);
          usernameToSessionMap.set(sess.user.username.toLowerCase(), sess.sessionToken);
        }
      });
    }
  } catch (err) {
    logger.error('[Data Layer] Error hydrating active sessions:', err);
  }
}

export function persistActiveSessions() {
  if (serverState.persistSessionsTimer) return;
  serverState.persistSessionsTimer = setTimeout(() => {
    serverState.persistSessionsTimer = null;
    try {
      const obj: Record<string, UserSession> = {};
      for (const [token, sess] of activeSessions.entries()) {
        if (!sess.isExplicitlyLoggedOut) {
          obj[token] = sess;
        }
      }
      dataManager.saveSessions(obj);
    } catch (err) {
      logger.error('[Data Layer] Error persisting active sessions:', err);
    }
  }, 400);
}

export function setAuthCookies(req: express.Request, res: express.Response, sessionToken: string, username: string): void {
  const userId = getOpaqueUserId(username);
  const secure = isHttpsRequest(req);
  const crossSite = isCrossSiteRequest(req);
  const flags = secure
    ? crossSite
      ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=2592000'
      : 'HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000'
    : 'HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000';
  res.setHeader('Set-Cookie', [
    `token=${encodeURIComponent(sessionToken)}; ${flags}`,
    `userId=${encodeURIComponent(userId)}; ${flags}`
  ]);
}

export function clearAuthCookies(req: express.Request, res: express.Response): void {
  const secure = isHttpsRequest(req);
  if (secure) {
    const laxFlags = 'HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
    const partitionedFlags = 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
    res.setHeader('Set-Cookie', [
      `token=; ${laxFlags}`,
      `userId=; ${laxFlags}`,
      `token=; ${partitionedFlags}`,
      `userId=; ${partitionedFlags}`
    ]);
    return;
  }
  const flags = 'HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
  res.setHeader('Set-Cookie', [
    `token=; ${flags}`,
    `userId=; ${flags}`
  ]);
}

export function resolveVerifiedHttpSession(
  token: string,
  expectedUsername?: string,
  expectedCookieUserId?: string
): UserSession | null {
  if (!token || typeof token !== 'string') return null;
  const sess = activeSessions.get(token);
  if (!sess || sess.isExplicitlyLoggedOut || !sess.user?.username) return null;
  if (expectedUsername && sess.user.username.toLowerCase() !== expectedUsername.trim().toLowerCase()) {
    return null;
  }
  if (expectedCookieUserId && getOpaqueUserId(sess.user.username) !== expectedCookieUserId) {
    return null;
  }
  const effectiveRole = getRegisteredMember(sess.user.username)?.member.role || sess.user.role;
  if (!isSupremeHassan(effectiveRole) && bannedUsers.has(sess.user.username.toLowerCase())) return null;
  const verified = verifySignedSessionTokenPayload(token, sess.user.username);
  if (!verified) return null;
  return sess;
}

export async function resolveVerifiedHttpSessionClusterAware(
  token: string,
  expectedUsername?: string,
  expectedCookieUserId?: string
): Promise<UserSession | null> {
  const local = resolveVerifiedHttpSession(token, expectedUsername, expectedCookieUserId);
  if (local) return local;
  if (!token || typeof token !== 'string' || !sharedClusterStore.getStatus().redisConnected) {
    return null;
  }
  const remoteSess = await sharedClusterStore.getClusterSession<UserSession>(token);
  if (!remoteSess || remoteSess.isExplicitlyLoggedOut || !remoteSess.user?.username) return null;
  if (expectedUsername && remoteSess.user.username.toLowerCase() !== expectedUsername.trim().toLowerCase()) {
    return null;
  }
  if (expectedCookieUserId && getOpaqueUserId(remoteSess.user.username) !== expectedCookieUserId) {
    return null;
  }
  const effectiveRole = getRegisteredMember(remoteSess.user.username)?.member.role || remoteSess.user.role;
  if (!isSupremeHassan(effectiveRole) && bannedUsers.has(remoteSess.user.username.toLowerCase())) return null;
  const verified = verifySignedSessionTokenPayload(token, remoteSess.user.username);
  if (!verified) return null;
  activeSessions.set(remoteSess.sessionToken, remoteSess);
  usernameToSessionMap.set(remoteSess.user.username.trim().toLowerCase(), remoteSess.sessionToken);
  return remoteSess;
}

export async function getAuthorizedUploadSession(
  req: express.Request,
  isValidSameOriginMutation: (req: express.Request) => boolean
): Promise<UserSession | null> {
  const { token, cookieUserId, fromCookie } = extractSessionAuthFromRequest(req);
  if (fromCookie && !isValidSameOriginMutation(req)) {
    return null;
  }
  const sess = await resolveVerifiedHttpSessionClusterAware(token, undefined, cookieUserId || undefined);
  if (!sess || sess.user.isJailed) return null;
  return sess;
}

export function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

export function syncAdminEnvPassword() {
  const envPass = getEnvAdminPassword();
  if (registeredMembers['admin']) {
    registeredMembers['admin'].role = 'hassan';
    if (envPass) {
      registeredMembers['admin'].password = hashPassword(envPass);
    }
  }
}

export function isAdminClaimRequired(): boolean {
  if (getEnvAdminPassword().length > 0) return false;
  const adminEntry = getRegisteredMember('admin')?.member;
  return !adminEntry || !adminEntry.password;
}

export function indexFingerprintAccount(fp: string | undefined, accountName: string) {
  if (!fp || fp === 'FP-DEV-STANDARD' || !accountName) return;
  const trimmed = fp.trim();
  if (!trimmed) return;
  const cleanName = accountName.trim();
  if (!cleanName) return;

  const addMapping = (key: string) => {
    if (!key || key.length < 3) return;
    addBoundedSetMapEntry(
      fingerprintToAccountsMap,
      key,
      cleanName,
      RETENTION_HARD_CAPS.FINGERPRINT_MAP_CAP,
      RETENTION_HARD_CAPS.FINGERPRINT_ACCOUNTS_PER_KEY_CAP
    );
  };

  addMapping(trimmed);

  const uid = getPersistentUid(trimmed);
  if (uid) {
    addMapping(`UID:${uid}`);
  }

  const core = getHardwareCore(trimmed);
  if (core) {
    addMapping(`CORE:${core}`);
    addMapping(core);
  }

  const crossHw = getCrossBrowserHwId(trimmed);
  if (crossHw && crossHw !== 'hwerr') {
    addMapping(`HW:${crossHw}`);
  }

  const comps = parseFingerprintComponents(trimmed);
  if (comps) {
    if (comps.webglHash && comps.audioHash && comps.webglHash !== 'wglerr' && comps.audioHash !== 'auderr') {
      addMapping(`HARDWARE:${comps.os}_${comps.cores}_${comps.webglHash}_${comps.audioHash}`);
    }
    if (comps.webglHash && comps.webglHash !== 'wglerr' && comps.webglHash !== 'nowgl') {
      addMapping(`GPU:${comps.os}_${comps.webglHash}`);
    }
  }
}

export function isBannableIp(ip?: string | null): boolean {
  if (!ip) return false;
  const clean = ip.trim().toLowerCase();
  if (!clean) return false;
  return (
    clean !== '127.0.0.1' &&
    clean !== '::1' &&
    clean !== 'localhost' &&
    clean !== '0.0.0.0' &&
    clean !== '192.168.1.100' &&
    clean !== '192.168.1.1'
  );
}

export function getRealClientIp(socket: SocketIOSocket): string {
  if (!socket) return '127.0.0.1';
  const headers = socket.handshake?.headers || {};
  const trustCf = process.env.TRUST_CF_HEADER === 'true';
  const hasCfRay = trustCf && Boolean(headers['cf-ray']);
  const cfConnecting = hasCfRay ? (headers['cf-connecting-ip'] as string)?.trim() : '';
  const xForwardedRaw = (headers['x-forwarded-for'] as string) || '';
  const xForwardedParts = xForwardedRaw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const proxyForwardedIp = xForwardedParts.length > 0 ? xForwardedParts[xForwardedParts.length - 1] : '';
  const rawAddr = (socket.handshake?.address as string) || '';
  let ip = cfConnecting || rawAddr || proxyForwardedIp || '127.0.0.1';
  if ((ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') && proxyForwardedIp) {
    ip = proxyForwardedIp;
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }
  return ip.trim() || '127.0.0.1';
}

export function recordMemberAuditConnection(
  username: string,
  clientIp: string,
  deviceInfo: string,
  flag: string,
  fingerprint?: string
) {
  if (!username) return;
  const clean = username.trim();
  const lower = clean.toLowerCase();

  const foundKey = Object.keys(registeredMembers).find((k) => k.toLowerCase() === lower) || clean;
  if (!registeredMembers[foundKey]) {
    registeredMembers[foundKey] = {
      password: hashPassword(crypto.randomBytes(16).toString('hex')),
      originalUsername: clean,
      registeredAt: Date.now(),
      role: 'guest',
      flag: flag || '🇾🇪',
      statusQuote: 'زائر',
      likes: 100,
      points: 500,
      ipAddress: clientIp,
      ipHistory: clientIp && clientIp !== '192.168.1.100' ? [clientIp] : [],
      deviceInfo,
      deviceHistory: deviceInfo ? [deviceInfo] : [],
      deviceFingerprint: fingerprint,
      fingerprintHistory: fingerprint ? [fingerprint] : [],
      lastSeen: Date.now()
    };
  } else {
    const m = registeredMembers[foundKey];
    if (!m.originalUsername) m.originalUsername = foundKey;
    if (clientIp && clientIp !== '192.168.1.100') {
      m.ipAddress = clientIp;
      m.ipHistory = pushBoundedUniqueHistory(m.ipHistory, clientIp, RETENTION_HARD_CAPS.IP_HISTORY_CAP);
    }
    if (deviceInfo) {
      m.deviceInfo = deviceInfo;
      m.deviceHistory = pushBoundedUniqueHistory(m.deviceHistory, deviceInfo, RETENTION_HARD_CAPS.DEVICE_HISTORY_CAP);
    }
    if (fingerprint) {
      m.deviceFingerprint = fingerprint;
      m.fingerprintHistory = pushBoundedUniqueHistory(m.fingerprintHistory, fingerprint, RETENTION_HARD_CAPS.FINGERPRINT_HISTORY_CAP);
    }
    m.lastSeen = Date.now();
  }

  if (isBannableIp(clientIp)) {
    addBoundedSetMapEntry(
      ipToAccountsMap,
      clientIp,
      foundKey,
      RETENTION_HARD_CAPS.IP_ACCOUNTS_MAP_CAP,
      RETENTION_HARD_CAPS.IP_ACCOUNTS_PER_KEY_CAP
    );
    if (deviceInfo) ipToDeviceMap.set(clientIp, deviceInfo);
    if (flag) ipToCountryMap.set(clientIp, flag);
    if (fingerprint) ipToFingerprintMap.set(clientIp, fingerprint);
  }
  if (fingerprint) {
    indexFingerprintAccount(fingerprint, foundKey);
  }

  saveMembers();
}

export function parseDeviceInfo(ua?: string): string {
  if (!ua) return 'هاتف ذكي (Android/iOS)';
  const lower = ua.toLowerCase();
  if (lower.includes('iphone')) return 'iPhone (Apple iOS)';
  if (lower.includes('ipad')) return 'iPad (Apple iPadOS)';
  if (lower.includes('android')) {
    if (lower.includes('samsung')) return 'Samsung Galaxy (Android)';
    if (lower.includes('xiaomi') || lower.includes('redmi')) return 'Xiaomi (Android)';
    if (lower.includes('huawei') || lower.includes('honor')) return 'Huawei (Android)';
    if (lower.includes('pixel')) return 'Google Pixel (Android)';
    return 'هاتف أندرويد (Android)';
  }
  if (lower.includes('windows')) return 'كمبيوتر (Windows PC)';
  if (lower.includes('macintosh') || lower.includes('mac os')) return 'كمبيوتر (Apple Mac)';
  if (lower.includes('linux')) return 'جهاز لينكس (Linux)';
  return 'متصفح هاتف ذكي';
}

export function rebuildAuditMapsFromMembers() {
  for (const [username, m] of Object.entries(registeredMembers)) {
    if (!m) continue;
    if (!m.originalUsername) {
      m.originalUsername = username;
    }
    const allMemberIps = new Set<string>();
    if (m.ipAddress && m.ipAddress !== '127.0.0.1' && m.ipAddress !== '192.168.1.100') {
      allMemberIps.add(m.ipAddress);
    }
    if (Array.isArray(m.ipHistory)) {
      m.ipHistory.forEach((ip) => {
        if (ip && ip !== '127.0.0.1' && ip !== '192.168.1.100') allMemberIps.add(ip);
      });
    }
    allMemberIps.forEach((ip) => {
      addBoundedSetMapEntry(
        ipToAccountsMap,
        ip,
        username,
        RETENTION_HARD_CAPS.IP_ACCOUNTS_MAP_CAP,
        RETENTION_HARD_CAPS.IP_ACCOUNTS_PER_KEY_CAP
      );
      if (m.deviceInfo) ipToDeviceMap.set(ip, m.deviceInfo);
      if (m.flag) ipToCountryMap.set(ip, m.flag);
      if (m.deviceFingerprint) ipToFingerprintMap.set(ip, m.deviceFingerprint);
    });
    if (m.deviceFingerprint) {
      indexFingerprintAccount(m.deviceFingerprint, username);
    }
    if (Array.isArray(m.fingerprintHistory)) {
      m.fingerprintHistory.forEach((fp) => indexFingerprintAccount(fp, username));
    }
  }
}

export function saveMembers() {
  bumpRegisteredMembersVersion();
  const currentMembersCount = Object.keys(registeredMembers).length;
  if (
    serverState.lastBroadcastedMembersCount !== null &&
    currentMembersCount !== serverState.lastBroadcastedMembersCount
  ) {
    serverState.lastBroadcastedMembersCount = currentMembersCount;
    getServerIo().emit('registeredMembersCountUpdated', { count: currentMembersCount });
  }
  if (serverState.engagementMembersSaveTimer) {
    clearTimeout(serverState.engagementMembersSaveTimer);
    serverState.engagementMembersSaveTimer = null;
  }
  if (serverState.saveMembersTimer) return;
  serverState.saveMembersTimer = setTimeout(async () => {
    serverState.saveMembersTimer = null;
    try {
      await dataManager.saveMembers(registeredMembers);
    } catch (err) {
      logger.error('[Data Layer] Error saving members:', err);
    }
  }, 1000);
}

export function scheduleEngagementMembersSave() {
  if (serverState.saveMembersTimer || serverState.engagementMembersSaveTimer) return;
  serverState.engagementMembersSaveTimer = setTimeout(() => {
    serverState.engagementMembersSaveTimer = null;
    saveMembers();
  }, 25000);
}

export function saveFlagCounters() {
  if (serverState.saveFlagCountersTimer) return;
  serverState.saveFlagCountersTimer = setTimeout(async () => {
    serverState.saveFlagCountersTimer = null;
    try {
      await dataManager.save('flag_counters', serverState.flagCounters);
    } catch (err) {
      logger.error('[Data Layer] Error saving flag_counters:', err);
    }
  }, 800);
}

function getUsedFlagNumbersForFlag(cleanFlag: string, excludeUsernameLower?: string): Set<number> {
  const used = new Set<number>();
  for (const [uname, m] of Object.entries(registeredMembers)) {
    if (!m) continue;
    if (excludeUsernameLower && uname.trim().toLowerCase() === excludeUsernameLower) continue;
    if (m.flag === cleanFlag && typeof m.flagNumber === 'number' && m.flagNumber > 0) {
      used.add(m.flagNumber);
    }
    const mapped = m.flagNumbersByFlag?.[cleanFlag];
    if (typeof mapped === 'number' && mapped > 0) {
      used.add(mapped);
    }
  }
  for (const u of users) {
    if (excludeUsernameLower && u.username.trim().toLowerCase() === excludeUsernameLower) continue;
    if (u.flag === cleanFlag && typeof u.flagNumber === 'number' && u.flagNumber > 0) {
      used.add(u.flagNumber);
    }
  }
  return used;
}

export function assignOrGetFlagNumber(username: string, rawFlag?: string): number {
  const cleanFlag = String(rawFlag || '').trim() || '🇾🇪';
  const cleanUser = String(username || '').trim();
  const lowerUser = cleanUser.toLowerCase();
  const regFound = cleanUser ? getRegisteredMember(cleanUser) : null;
  const usedByOthers = getUsedFlagNumbersForFlag(cleanFlag, lowerUser);

  if (regFound) {
    const m = regFound.member;
    const candidate =
      (m.flagNumbersByFlag && typeof m.flagNumbersByFlag[cleanFlag] === 'number'
        ? m.flagNumbersByFlag[cleanFlag]
        : undefined) ?? (m.flag === cleanFlag && typeof m.flagNumber === 'number' ? m.flagNumber : undefined);

    if (typeof candidate === 'number' && candidate > 0 && !usedByOthers.has(candidate)) {
      let dirty = false;
      if (!m.flagNumbersByFlag) {
        m.flagNumbersByFlag = {};
        dirty = true;
      }
      if (m.flagNumbersByFlag[cleanFlag] !== candidate) {
        m.flagNumbersByFlag[cleanFlag] = candidate;
        dirty = true;
      }
      if ((m.flag === cleanFlag || !m.flag) && m.flagNumber !== candidate) {
        m.flagNumber = candidate;
        dirty = true;
      }
      if ((serverState.flagCounters[cleanFlag] || 0) < candidate) {
        serverState.flagCounters[cleanFlag] = candidate;
        saveFlagCounters();
      }
      if (dirty) saveMembers();
      return candidate;
    }
  }

  let maxUsed = Number(serverState.flagCounters[cleanFlag]) || 0;
  for (const n of usedByOthers) {
    if (n > maxUsed) maxUsed = n;
  }
  const nextNum = maxUsed + 1;
  serverState.flagCounters[cleanFlag] = nextNum;
  saveFlagCounters();

  if (regFound) {
    if (!regFound.member.flagNumbersByFlag) regFound.member.flagNumbersByFlag = {};
    regFound.member.flagNumbersByFlag[cleanFlag] = nextNum;
    if (!regFound.member.flag || regFound.member.flag === cleanFlag) {
      regFound.member.flag = cleanFlag;
      regFound.member.flagNumber = nextNum;
    }
    saveMembers();
  }

  return nextNum;
}

export function ensureAllFlagNumbers() {
  try {
    const loadedCounters = dataManager.loadSync<Record<string, number>>('flag_counters', {});
    if (loadedCounters && typeof loadedCounters === 'object') {
      for (const [fl, val] of Object.entries(loadedCounters)) {
        const num = Number(val) || 0;
        if (num > (serverState.flagCounters[fl] || 0)) {
          serverState.flagCounters[fl] = num;
        }
      }
    }
  } catch {}

  const claimedByFlag = new Map<string, Set<number>>();
  const entries = Object.entries(registeredMembers).sort(([aName, a], [bName, b]) => {
    if (aName.toLowerCase() === 'admin') return -1;
    if (bName.toLowerCase() === 'admin') return 1;
    const tA = a?.lastSeen || 0;
    const tB = b?.lastSeen || 0;
    if (tA !== tB) return tA - tB;
    return aName.localeCompare(bName);
  });

  let membersDirty = false;
  let countersDirty = false;

  for (const [, m] of entries) {
    if (!m) continue;
    const fl = String(m.flag || '').trim() || '🇾🇪';
    if (!claimedByFlag.has(fl)) claimedByFlag.set(fl, new Set<number>());
    const claimed = claimedByFlag.get(fl)!;

    const existingNum =
      (m.flagNumbersByFlag && typeof m.flagNumbersByFlag[fl] === 'number' ? m.flagNumbersByFlag[fl] : undefined) ??
      (typeof m.flagNumber === 'number' ? m.flagNumber : undefined);

    if (typeof existingNum === 'number' && existingNum > 0 && !claimed.has(existingNum)) {
      claimed.add(existingNum);
      if (m.flagNumber !== existingNum) {
        m.flagNumber = existingNum;
        membersDirty = true;
      }
      if (!m.flagNumbersByFlag) {
        m.flagNumbersByFlag = {};
        membersDirty = true;
      }
      if (m.flagNumbersByFlag[fl] !== existingNum) {
        m.flagNumbersByFlag[fl] = existingNum;
        membersDirty = true;
      }
      if ((serverState.flagCounters[fl] || 0) < existingNum) {
        serverState.flagCounters[fl] = existingNum;
        countersDirty = true;
      }
    } else if (typeof existingNum === 'number' && claimed.has(existingNum)) {
      m.flagNumber = undefined;
      if (m.flagNumbersByFlag) delete m.flagNumbersByFlag[fl];
      membersDirty = true;
    }
  }

  for (const [, m] of entries) {
    if (!m) continue;
    const fl = String(m.flag || '').trim() || '🇾🇪';
    if (!claimedByFlag.has(fl)) claimedByFlag.set(fl, new Set<number>());
    const claimed = claimedByFlag.get(fl)!;

    if (typeof m.flagNumber === 'number' && m.flagNumber > 0 && claimed.has(m.flagNumber)) {
      continue;
    }
    let next = Math.max(serverState.flagCounters[fl] || 0, ...Array.from(claimed), 0) + 1;
    while (claimed.has(next)) next++;
    claimed.add(next);
    serverState.flagCounters[fl] = next;
    m.flag = fl;
    m.flagNumber = next;
    if (!m.flagNumbersByFlag) m.flagNumbersByFlag = {};
    m.flagNumbersByFlag[fl] = next;
    membersDirty = true;
    countersDirty = true;
  }

  for (const u of users) {
    const fl = String(u.flag || '').trim() || '🇾🇪';
    u.flagNumber = assignOrGetFlagNumber(u.username, fl);
  }
  for (const sess of activeSessions.values()) {
    if (sess?.user) {
      const fl = String(sess.user.flag || '').trim() || '🇾🇪';
      sess.user.flagNumber = assignOrGetFlagNumber(sess.user.username, fl);
    }
  }
  for (const entry of serverState.recentLogins) {
    const fl = String(entry.flag || '').trim() || '🇾🇪';
    entry.flagNumber = assignOrGetFlagNumber(entry.username, fl);
  }

  if (membersDirty) saveMembers();
  if (countersDirty) saveFlagCounters();
}

export function hydrateInitialMembersAndFlagCounters() {
  try {
    const loadedMembers = dataManager.loadMembersSync<Record<string, RegisteredMemberInfo>>(registeredMembers);
    if (loadedMembers && typeof loadedMembers === 'object') {
      Object.assign(registeredMembers, loadedMembers);
    }
    serverState.lastBroadcastedMembersCount = Object.keys(registeredMembers).length;

    let needsUpgrade = false;
    for (const m of Object.values(registeredMembers)) {
      if (m && m.password && !m.password.startsWith('$2a$') && !m.password.startsWith('$2b$')) {
        m.password = hashPassword(m.password);
        needsUpgrade = true;
      }
    }
    if (needsUpgrade) {
      saveMembers();
      logger.info('[Security] ✅ Automated migration: Upgraded stored passwords to secure bcrypt hashes.');
    }

    rebuildAuditMapsFromMembers();
  } catch (err) {
    logger.error('[Data Layer] Error loading members from data layer:', err);
  }
  if (serverState.lastBroadcastedMembersCount === null) {
    serverState.lastBroadcastedMembersCount = Object.keys(registeredMembers).length;
  }

  try {
    const loadedCounters = dataManager.loadSync<Record<string, number>>('flag_counters', {});
    if (loadedCounters && typeof loadedCounters === 'object') {
      for (const k of Object.keys(serverState.flagCounters)) {
        delete serverState.flagCounters[k];
      }
      Object.assign(serverState.flagCounters, loadedCounters);
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading flag_counters:', err);
  }

  ensureAllFlagNumbers();
}

export function serializePendingSocketWarnings(): Record<string, PendingSocketWarningItem[]> {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const out: Record<string, PendingSocketWarningItem[]> = {};
  for (const [uname, items] of pendingSocketWarnings.entries()) {
    const fresh = (Array.isArray(items) ? items : [])
      .filter((w) => w && typeof w.createdAt === 'number' && w.createdAt >= cutoff)
      .slice(-20);
    if (fresh.length > 0) {
      out[uname] = fresh;
    } else {
      pendingSocketWarnings.delete(uname);
    }
  }
  return out;
}

export function loadPendingSocketWarnings() {
  try {
    const data = dataManager.loadSync<Record<string, PendingSocketWarningItem[]>>('pending_socket_warnings', {});
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    if (data && typeof data === 'object') {
      for (const [uname, items] of Object.entries(data)) {
        if (!Array.isArray(items)) continue;
        const fresh = items.filter((w) => w && typeof w.createdAt === 'number' && w.createdAt >= cutoff).slice(-20);
        if (fresh.length > 0) {
          pendingSocketWarnings.set(uname.toLowerCase(), fresh);
        }
      }
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading pending_socket_warnings:', err);
  }
}

export function savePendingSocketWarnings(immediate = false) {
  if (immediate) {
    if (serverState.savePendingSocketWarningsTimer) {
      clearTimeout(serverState.savePendingSocketWarningsTimer);
      serverState.savePendingSocketWarningsTimer = null;
    }
    dataManager.save('pending_socket_warnings', serializePendingSocketWarnings()).catch(() => {});
    return;
  }
  if (serverState.savePendingSocketWarningsTimer) clearTimeout(serverState.savePendingSocketWarningsTimer);
  serverState.savePendingSocketWarningsTimer = setTimeout(() => {
    serverState.savePendingSocketWarningsTimer = null;
    dataManager.save('pending_socket_warnings', serializePendingSocketWarnings()).catch(() => {});
  }, 300);
}

export function deliverPendingWarningsToSocket(targetSocket: SocketIOSocket, username: string) {
  if (!targetSocket || !username) return;
  const lower = username.trim().toLowerCase();
  let hasChanges = false;
  const regFound = getRegisteredMember(username);
  if (regFound?.member) {
    if (Array.isArray(regFound.member.pendingWarnings) && regFound.member.pendingWarnings.length > 0) {
      for (const w of regFound.member.pendingWarnings) {
        targetSocket.emit('officialWarning', w);
      }
      regFound.member.pendingWarnings = [];
      hasChanges = true;
    }
    if (Array.isArray(regFound.member.pendingWarningReplies) && regFound.member.pendingWarningReplies.length > 0) {
      for (const r of regFound.member.pendingWarningReplies) {
        targetSocket.emit('warningReplyReceived', r);
      }
      regFound.member.pendingWarningReplies = [];
      hasChanges = true;
    }
    if (hasChanges) {
      saveMembers();
    }
  }
  const guestPending = pendingSocketWarnings.get(lower);
  if (guestPending && guestPending.length > 0) {
    for (const w of guestPending) {
      targetSocket.emit('officialWarning', w);
    }
    pendingSocketWarnings.delete(lower);
    savePendingSocketWarnings();
  }
}

export function buildAdminActiveSessionsList() {
  const io = getServerIo();
  return Array.from(activeSessions.values())
    .filter((s) => !s.isExplicitlyLoggedOut && s.user?.username)
    .map((s) => ({
      sessionId: getOpaqueSessionId(s.sessionToken),
      username: s.user.username,
      role: s.user.role,
      room: s.user.room,
      ip: s.user.ipAddress || s.user.ip || 'غير مسجل',
      device: s.user.deviceInfo || 'جهاز غير معروف',
      flag: s.user.flag || '🇾🇪',
      lastActive: s.lastActiveTime,
      currentSocketId: s.currentSocketId,
      isOnline: users.some(
        (u) =>
          u.id === s.currentSocketId &&
          u.presenceState !== 'offline' &&
          Boolean(io.sockets.sockets.get(u.id)?.connected)
      )
    }));
}

export function broadcastActiveSessionsUpdate(affectedUsername?: string) {
  const io = getServerIo();
  const adminList = buildAdminActiveSessionsList();
  emitToAuthorizedStaff('activeSessionsList', adminList);

  if (affectedUsername && typeof affectedUsername === 'string') {
    const uLower = affectedUsername.trim().toLowerCase();
    if (!uLower) return;
    const userSessions = Array.from(activeSessions.values()).filter(
      (s) => s.user?.username?.toLowerCase() === uLower && !s.isExplicitlyLoggedOut
    );
    const matchingSockets = new Set<string>();
    users.forEach((u) => {
      if (u.username.toLowerCase() === uLower) matchingSockets.add(u.id);
    });
    userSessions.forEach((s) => {
      if (s.currentSocketId) matchingSockets.add(s.currentSocketId);
    });
    for (const sid of matchingSockets) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      const personalList = userSessions.map((s) => ({
        sessionId: getOpaqueSessionId(s.sessionToken),
        device: s.user.deviceInfo || 'متصفح / جهاز',
        room: s.user.room,
        lastActive: s.lastActiveTime,
        isCurrent: s.currentSocketId === sid
      }));
      sock.emit('myActiveSessionsList', personalList);
    }
  }
}

export function forceDisconnectUserSessions(options: {
  username?: string;
  sessionToken?: string;
  excludeToken?: string;
  excludeSocketId?: string;
  event?: 'kickedByAdmin' | 'sessionRestoreFailed' | 'forceLogout';
  reason?: string;
  by?: string;
  bumpVersion?: boolean;
  skipBroadcastSessions?: boolean;
}): number {
  const io = getServerIo();
  const {
    username,
    sessionToken,
    excludeToken,
    excludeSocketId,
    event = 'kickedByAdmin',
    reason = 'تم إنهاء جلستك.',
    by = 'النظام',
    bumpVersion = true,
    skipBroadcastSessions = false
  } = options;

  const lowerUsername = username ? username.trim().toLowerCase() : '';
  const targetSocketIds = new Set<string>();
  const affectedUsernames = new Set<string>();
  if (username) affectedUsernames.add(username);

  let effectiveSessionUsername = username;

  if (sessionToken && sessionToken !== excludeToken) {
    const sess = activeSessions.get(sessionToken);
    if (sess) {
      if (sess.user?.username && !effectiveSessionUsername) {
        effectiveSessionUsername = sess.user.username;
        affectedUsernames.add(sess.user.username);
      }
      if (sess.currentSocketId && sess.currentSocketId !== excludeSocketId) {
        targetSocketIds.add(sess.currentSocketId);
      }
    }
  }

  for (const [tok, sess] of activeSessions.entries()) {
    if (excludeToken && tok === excludeToken) continue;
    const matchesToken = Boolean(sessionToken && tok === sessionToken);
    const matchesUser = Boolean(lowerUsername && sess.user?.username?.toLowerCase() === lowerUsername);
    if (matchesToken || matchesUser) {
      if (sess.user?.username) affectedUsernames.add(sess.user.username);
      if (sess.currentSocketId && sess.currentSocketId !== excludeSocketId) {
        targetSocketIds.add(sess.currentSocketId);
      }
    }
  }

  if (lowerUsername && (!sessionToken || !excludeToken)) {
    users.forEach((u) => {
      if (u.username.toLowerCase() === lowerUsername && u.id !== excludeSocketId) {
        targetSocketIds.add(u.id);
      }
    });
    for (const [aSid, aUser] of adminPanelUsers.entries()) {
      if (aUser?.username?.toLowerCase() === lowerUsername && aSid !== excludeSocketId) {
        targetSocketIds.add(aSid);
      }
    }
  } else if (!lowerUsername && sessionToken) {
    const effLower = effectiveSessionUsername?.trim().toLowerCase();
    if (effLower) {
      for (const [aSid, aUser] of adminPanelUsers.entries()) {
        if (aUser?.username?.toLowerCase() === effLower && aSid !== excludeSocketId) {
          targetSocketIds.add(aSid);
        }
      }
    }
  }

  if (sessionToken || effectiveSessionUsername) {
    revokeUserSessionTokens({
      sessionToken,
      username: sessionToken ? (bumpVersion ? effectiveSessionUsername : undefined) : effectiveSessionUsername,
      bumpVersion,
      excludeToken
    });
  }

  let terminatedCount = 0;
  let anyPresenceRemoved = false;
  const evictedLiveKitKeys = new Set<string>();
  const evictLiveKitOnce = (roomName?: string, identity?: string) => {
    const cleanRoom = String(roomName || '').trim();
    const cleanIdentity = String(identity || '').trim();
    if (!cleanRoom || !cleanIdentity || cleanRoom === 'خارج الغرف' || cleanRoom === WAITING_ROOM_ID) {
      return;
    }
    const evictKey = `${cleanRoom}\u0000${cleanIdentity.toLowerCase()}`;
    if (evictedLiveKitKeys.has(evictKey)) return;
    evictedLiveKitKeys.add(evictKey);
    void removeLiveKitParticipant({ roomName: cleanRoom, identity: cleanIdentity }).catch(() => {});
  };

  // On full logout / kick / ban / password reset (no excludeToken), also evict LiveKit from
  // matching activeSessions and live user entries even if excludeSocketId skips socket disconnect
  // or the socket transiently disconnected before termination.
  if (!excludeToken) {
    const effLower = (effectiveSessionUsername || '').trim().toLowerCase();
    for (const [tok, sess] of activeSessions.entries()) {
      const matchesToken = Boolean(sessionToken && tok === sessionToken);
      const matchesUser = Boolean(effLower && sess.user?.username?.toLowerCase() === effLower);
      if (matchesToken || matchesUser) {
        evictLiveKitOnce(sess.user?.room, sess.user?.username || effectiveSessionUsername);
      }
    }
    if (effLower) {
      users.forEach((u) => {
        if (u.username.toLowerCase() === effLower) {
          evictLiveKitOnce(u.room, u.username);
        }
      });
    }
  }

  for (const sid of targetSocketIds) {
    if (sid === excludeSocketId) continue;
    terminatedCount++;

    const uIdx = users.findIndex((u) => u.id === sid);
    const liveUser = uIdx !== -1 ? users[uIdx] : undefined;
    const uname = liveUser?.username || effectiveSessionUsername;
    if (uname) affectedUsernames.add(uname);
    evictLiveKitOnce(liveUser?.room, uname);

    serverRuntimeHooks.endActivePrivateCallForUser(sid, uname, 'تم إنهاء الجلسة');
    clearVoiceFallbackForUser(sid, io);
    serverRuntimeHooks.cleanupUserLiveState(sid, undefined, uname);
    if (uname) {
      const clearedRooms = clearUserRaiseHandEverywhere(uname);
      clearedRooms.forEach((r) => io.to(r).emit('raiseHandQueueUpdated', { room: r, queue: getRaiseHandQueue(r) }));
    }

    if (uIdx !== -1 && liveUser) {
      if (liveUser.micSlot !== null || liveUser.isVoice) {
        serverRuntimeHooks.releaseUserMic(liveUser, liveUser.room);
      }
      users.splice(uIdx, 1);
      anyPresenceRemoved = true;
      const wasWaiting = Boolean(liveUser.isInWaitingRoom);
      if (liveUser.room && liveUser.room !== 'خارج الغرف' && liveUser.room !== WAITING_ROOM_ID) {
        serverRuntimeHooks.emitRoomPresenceDelta(liveUser.room, 'leave', liveUser, sid);
      }
      if (wasWaiting) {
        serverRuntimeHooks.broadcastWaitingRoomToStaff();
      }
      serverRuntimeHooks.emitPresenceDelta('leave', liveUser);
      const uLow = liveUser.username.toLowerCase();
      serverRuntimeHooks.clearWaitingRoomTimer(uLow);
      if (pendingAwayTimers.has(uLow)) {
        clearTimeout(pendingAwayTimers.get(uLow)!);
        pendingAwayTimers.delete(uLow);
      }
      if (pendingMicGraceTimers.has(uLow)) {
        clearTimeout(pendingMicGraceTimers.get(uLow)!);
        pendingMicGraceTimers.delete(uLow);
      }
    }

    adminPanelUsers.delete(sid);

    const targetSock = io.sockets.sockets.get(sid) as AnnotatedSocket | undefined;
    if (targetSock) {
      targetSock.__explicitTermination = true;
      if (event === 'sessionRestoreFailed') {
        targetSock.emit('sessionRestoreFailed', { reason });
      } else if (event === 'forceLogout') {
        targetSock.emit('forceLogout', { reason: 'terminated', message: reason });
      } else {
        targetSock.emit('kickedByAdmin', { reason, by });
      }
      try {
        targetSock.disconnect(true);
      } catch {}
    } else {
      if (event === 'sessionRestoreFailed') {
        io.to(sid).emit('sessionRestoreFailed', { reason });
      } else if (event === 'forceLogout') {
        io.to(sid).emit('forceLogout', { reason: 'terminated', message: reason });
      } else {
        io.to(sid).emit('kickedByAdmin', { reason, by });
      }
    }
  }

  if (anyPresenceRemoved) {
    serverRuntimeHooks.broadcastRoomsUpdate();
    io.emit('roomStatsUpdated', serverRuntimeHooks.getRoomStatistics());
  }

  if (!skipBroadcastSessions) {
    const primaryAffected = effectiveSessionUsername || Array.from(affectedUsernames)[0];
    broadcastActiveSessionsUpdate(primaryAffected);
  }

  return Math.max(terminatedCount, sessionToken ? 1 : 0);
}

serverRuntimeHooks.broadcastActiveSessionsUpdate = broadcastActiveSessionsUpdate;
