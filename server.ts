import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import fs from 'fs';
import { dataManager } from './server/data/dataAdapter.ts';
import { storageManager } from './server/storage/storageAdapter.ts';
import { serverLogger as logger } from './server/utils/logger.ts';
import { sharedClusterStore } from './server/cluster/sharedClusterStore.ts';
import {
  registerClusterSyncSubscriptions,
  hydrateAllClusterStates,
  type ClusterSyncCoordinatorDeps
} from './server/cluster/clusterSyncCoordinator.ts';
import { buildAllowedOriginsSet, createOriginValidator } from './server/http/authCookieHelpers.ts';
import { registerAuthAndUtilityRoutes } from './server/http/authAndUtilityRoutes.ts';
import { registerBackupService } from './server/http/backupRoutes.ts';
import { registerSeoAndDiscoveryRoutes } from './server/http/seoAndDiscoveryRoutes.ts';
import { registerYouTubeSearchRoutes, pruneYouTubeSearchCache } from './server/media/youtubeSearchService.ts';
import { registerUploadMediaRoutes } from './server/http/uploadMediaRoutes.ts';
import {
  registerPresenceAndHttpRoutes,
  registerStaticAndClientDeliveryRoutes
} from './server/http/presenceAndStaticRoutes.ts';
import { attachSocketConnectionEntrypoint } from './server/sockets/connectionEntrypoint.ts';
import { clearAppIconRenderCache } from './server/media/appIconBuilder.ts';
import { DEFAULT_APP_ICON } from './src/utils/emblemsSystem.ts';
import { socketFloodGuard } from './server/security/floodGuard.ts';
import { createBotEngine } from './bot.ts';
import { registerBotController } from './botController.ts';
import { pruneStalePushSubscriptions } from './server/push/webPushService.ts';
import { flushOrphanMediaCleanup, drainOrphanMediaCleanup } from './server/media/orphanMediaGc.ts';
import { recordPointsLedger } from './server/games/serverGamesEngine.ts';
import { RETENTION_HARD_CAPS } from './server/utils/retentionAndMediaPolicy.ts';
import { sanitizeText, sanitizeUrl } from './server/utils/textAndCssSanitizers.ts';
import {
  normalizeDeviceFingerprint,
  getPersistentUid,
  getHardwareCore,
  getCrossBrowserHwId,
  type FingerprintComponents,
  parseFingerprintComponents,
  areFingerprintsFromSameDevice
} from './server/security/deviceFingerprint.ts';
import {
  toPublicMediaUrl,
  canUseLocalMediaFallback,
  ensureMediaUrlNotBase64,
  hashPassword,
  verifyPassword,
  getDefaultEngagement,
  calculateEngagementStars,
  scheduleCompactLocalJsonMirror,
  flushLocalJsonMirrors
} from './server/utils/passwordAndMediaUtils.ts';
import {
  ROOT_DIR,
  uploadsDir,
  WAITING_ROOM_ID,
  DEFAULT_MONITORED_WORDS,
  users,
  adminPanelUsers,
  activeSessions,
  usernameToSessionMap,
  uidToUsernameMap,
  revokedSessionTokens,
  pendingCookieGrants,
  bannedUsers,
  roomMicSlots,
  roomSettingsMap,
  roomPinnedMessages,
  roomPinnedMessagesMulti,
  roomPollsMap,
  activeLiveBroadcasts,
  watchTogetherPullCooldown,
  activePrivateCalls,
  loggedCallIds,
  offlinePrivateMessages,
  privateChatHistory,
  userLikeCooldownMap,
  userLastMessageTime,
  kickedCooldownMap,
  loginAttemptsMap,
  ipToAccountsMap,
  ipToDeviceMap,
  ipToCountryMap,
  ipToFingerprintMap,
  fingerprintToAccountsMap,
  ipFilterViolationsMap,
  filterAlerts,
  wallPosts,
  registeredMembers,
  chatHistory,
  messageReactionsUsersMap,
  recentClientTempIds,
  serverState,
  serverRuntimeHooks,
  setServerIo,
  getCurrentTimeString,
  invalidateConfigVersionCache,
  findSocketUser,
  getRegisteredMember,
  getRegisteredMemberByDisplayName,
  getRegisteredMemberByOriginalUsername,
  resolveUserDisplayName
} from './server/state/serverState.ts';
import {
  initializeConfigStore,
  isSupremeHassan,
  isStaffUser,
  hasPermission,
  emitToAuthorizedStaff,
  isEphemeralRoomsEnabled,
  isEphemeralPrivateEnabled,
  saveMonitoredWords,
  saveRolePermissions,
  saveMessageRetentionLimits,
  saveAuditLogs,
  saveRoomSettings,
  saveRoomPinnedMessages,
  saveRoomPolls,
  saveWatchTogetherStates,
  findRoomDefinition,
  resolveCanonicalRoomId
} from './server/config/configStore.ts';
import {
  initSessionSigningSecret,
  loadSessionRevocations,
  saveSessionRevocations,
  serializeSessionRevocations,
  loadPendingSocketWarnings,
  serializePendingSocketWarnings,
  revokeUserSessionTokens,
  verifySignedSessionTokenPayload,
  hydrateInitialSessions,
  persistActiveSessions,
  setAuthCookies,
  clearAuthCookies,
  resolveVerifiedHttpSession,
  resolveVerifiedHttpSessionClusterAware,
  getAuthorizedUploadSession,
  isAdminClaimRequired,
  getOpaqueUserId,
  saveMembers,
  assignOrGetFlagNumber,
  ensureAllFlagNumbers,
  hydrateInitialMembersAndFlagCounters,
  broadcastActiveSessionsUpdate,
  buildAdminActiveSessionsList,
  forceDisconnectUserSessions
} from './server/security/sessionAndIdentityService.ts';
import {
  broadcastRecentLoginsToLobby,
  bumpWatchTogetherRoomSeq,
  clearPrivateCallSession,
  scheduleClusterPresenceSync,
  getAllRegisteredMembersPayload,
  broadcastAllRegisteredMembers,
  emitRegisteredMemberDelta,
  sendRoomUsersSnapshot,
  emitRoomPresenceDelta,
  broadcastRoomUsers,
  broadcastAllUsers,
  emitPresenceDelta,
  countActiveRoomOccupants,
  getRoomStatistics,
  broadcastRoomMicSlots,
  getActiveVoiceCountForRoom,
  getChatRoomsWithLiveCounts,
  broadcastRoomsUpdate,
  clearPendingPresenceTimersForUser,
  finalizeDisconnectedUserOffline,
  scheduleOfflineGraceTimer
} from './server/realtime/presenceAndBroadcastService.ts';
import {
  logMonitorEvent,
  loadBans,
  loadJailed,
  loadMutes,
  applyClusterModerationSnapshot
} from './server/security/moderationAndFilterService.ts';
import {
  pruneRoomChatHistory,
  saveHistory,
  hydrateInitialChatHistory,
  publishRoomChatUpsert,
  getPmPairKey,
  loadOfflinePrivateMessages,
  pruneOfflinePrivateMessages,
  saveOfflinePrivateMessages,
  loadPrivateChatHistory,
  prunePrivateChatHistory,
  savePrivateChatHistory,
  sweepExpiredSelfDestructPms,
  pruneWallPosts,
  loadWallPosts,
  loadStories,
  clearRoomQuizExpiryTimer,
  registerAppMediaRefCollector,
  startContentAndEngagementIntervals,
  hydrateAllCollectionsFromStorage
} from './server/data/contentAndRetentionService.ts';
import { DEFAULT_ROLES_CONFIG, type ChatRoom, type ConnectedUser, type GlobalAppearance, type PrivateMessage, type UserSession } from './server/types.ts';

// Re-export shared types and public APIs consumed by socket modules, tests, and auxiliary tooling
export type * from './server/types.ts';
export {
  normalizeDeviceFingerprint,
  getPersistentUid,
  getHardwareCore,
  getCrossBrowserHwId,
  type FingerprintComponents,
  parseFingerprintComponents,
  areFingerprintsFromSameDevice,
  sanitizeUrl,
  ensureMediaUrlNotBase64,
  hashPassword,
  verifyPassword,
  getDefaultEngagement,
  calculateEngagementStars,
  scheduleCompactLocalJsonMirror,
  WAITING_ROOM_ID,
  DEFAULT_ROLES_CONFIG,
  DEFAULT_MONITORED_WORDS,
  findSocketUser,
  getRegisteredMember,
  getRegisteredMemberByDisplayName,
  getRegisteredMemberByOriginalUsername,
  resolveUserDisplayName,
  hasPermission,
  emitToAuthorizedStaff,
  isEphemeralRoomsEnabled,
  isEphemeralPrivateEnabled,
  saveMonitoredWords,
  saveRolePermissions,
  findRoomDefinition,
  resolveCanonicalRoomId,
  persistActiveSessions,
  forceDisconnectUserSessions,
  broadcastActiveSessionsUpdate,
  buildAdminActiveSessionsList,
  assignOrGetFlagNumber,
  ensureAllFlagNumbers,
  hydrateInitialMembersAndFlagCounters,
  saveMembers,
  broadcastRecentLoginsToLobby,
  getAllRegisteredMembersPayload,
  broadcastAllRegisteredMembers,
  emitRegisteredMemberDelta,
  sendRoomUsersSnapshot,
  emitRoomPresenceDelta,
  broadcastRoomUsers,
  broadcastAllUsers,
  emitPresenceDelta,
  countActiveRoomOccupants,
  getRoomStatistics,
  broadcastRoomMicSlots,
  getActiveVoiceCountForRoom,
  getChatRoomsWithLiveCounts,
  broadcastRoomsUpdate,
  clearPendingPresenceTimersForUser,
  finalizeDisconnectedUserOffline,
  scheduleOfflineGraceTimer,
  pruneRoomChatHistory,
  pruneWallPosts,
  getPmPairKey,
  loadOfflinePrivateMessages,
  pruneOfflinePrivateMessages,
  saveOfflinePrivateMessages,
  loadPrivateChatHistory,
  prunePrivateChatHistory,
  savePrivateChatHistory,
  hydrateAllCollectionsFromStorage
};

const app = express();
app.set('trust proxy', 1);

// Production, Security, and Cross-Origin Headers
const allowedOrigins = buildAllowedOriginsSet();
const { isOriginAllowed, isValidSameOriginMutation } = createOriginValidator(allowedOrigins);

app.use((req, res, next) => {
  const requestOrigin = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (requestOrigin) {
    if (isOriginAllowed(requestOrigin, hostHeader)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else if (req.method === 'OPTIONS') {
      return res.sendStatus(403);
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, x-session-token, x-filename, x-mime-type, x-mediatype, x-purpose'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const isProdPolicy = process.env.NODE_ENV === 'production';
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
      isProdPolicy ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' data: blob: https:",
      isProdPolicy
        ? "connect-src 'self' ws: wss: https:"
        : "connect-src 'self' ws: wss: https: http://localhost:* http://127.0.0.1:*",
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'"
    ].join('; ')
  );
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

const httpServer = createServer(app);
httpServer.keepAliveTimeout = 310000;
httpServer.headersTimeout = 320000;

const io = new SocketIOServer(httpServer, {
  cors: (req, callback) => {
    const origin = req.headers.origin;
    const hostHeader = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    if (isOriginAllowed(origin, hostHeader)) {
      return callback(null, { origin: true, methods: ['GET', 'POST'], credentials: true });
    }
    return callback(new Error('Origin not allowed by CORS'), { origin: false });
  },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    const hostHeader = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    if (isOriginAllowed(origin, hostHeader)) {
      return callback(null, true);
    }
    return callback('Origin not allowed by CORS', false);
  },
  maxHttpBufferSize: 50 * 1024 * 1024,
  pingTimeout: 25000,
  pingInterval: 15000,
  connectTimeout: 45000,
  upgradeTimeout: 30000,
  allowUpgrades: true,
  perMessageDeflate: { threshold: 512 },
  httpCompression: { threshold: 1024 },
  allowEIO3: false,
  transports: ['websocket', 'polling']
});
setServerIo(io);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

app.use(
  compression({
    threshold: 512,
    level: 6,
    filter: (req, res) => {
      if (req.path === '/api/keepalive' || req.path.startsWith('/uploads/')) {
        return false;
      }
      if (req.headers['x-no-compression']) {
        return false;
      }
      return compression.filter(req, res);
    }
  })
);

// Block workspace-uploaded prompt attachments from ever being served via static or Vite middleware
app.use('/assets/aistudio', (_req, res) => {
  res.status(404).end();
});

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use(
  '/uploads',
  express.static(uploadsDir, {
    maxAge: '1d',
    immutable: false,
    etag: true,
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (/\.(svg|x?html?|xml|m?js|cjs|wasm|swf|pdf)$/i.test(filePath)) {
        res.setHeader('Content-Disposition', 'attachment');
      }
    }
  })
);

async function checkHttpRateLimitAsync(
  bucket: string,
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<boolean> {
  return sharedClusterStore.checkRateLimit(bucket, key, maxRequests, windowMs);
}

// Synchronous bootstrap hydration from disk / local cache prior to server listeners
initSessionSigningSecret();
loadSessionRevocations();
loadPendingSocketWarnings();
initializeConfigStore();
hydrateInitialSessions();
hydrateInitialMembersAndFlagCounters();
loadBans();
loadJailed();
loadMutes();
hydrateInitialChatHistory();
loadWallPosts();
loadStories();
sweepExpiredSelfDestructPms(false);
registerAppMediaRefCollector();

// Register HTTP & Utility Routes
registerAuthAndUtilityRoutes(app, {
  getIo: () => io,
  dataManager,
  storageManager,
  clusterStore: sharedClusterStore,
  getPendingCookieGrants: () => pendingCookieGrants,
  getRegisteredMembers: () => registeredMembers,
  getRegisteredMember: (username) => getRegisteredMember(username),
  getConnectedUsers: () => users,
  getAdminPanelUsers: () => adminPanelUsers,
  resolveVerifiedHttpSession,
  resolveVerifiedHttpSessionClusterAware: (token, expectedUsername, expectedCookieUserId) =>
    resolveVerifiedHttpSessionClusterAware(token, expectedUsername, expectedCookieUserId),
  isValidSameOriginMutation,
  setAuthCookies,
  clearAuthCookies,
  getOpaqueUserId,
  isStaffUser,
  isAdminClaimRequired,
  hashPassword,
  verifyPassword,
  saveMembers,
  revokeUserSessionTokens,
  forceDisconnectUserSessions: (opts) => forceDisconnectUserSessions(opts),
  broadcastActiveSessionsUpdate: (uname) => broadcastActiveSessionsUpdate(uname),
  sanitizeText,
  verifySignedSessionTokenPayload: (token, expectedUsername) =>
    Boolean(verifySignedSessionTokenPayload(token, expectedUsername)),
  isUserBanned: (username, role) =>
    !isSupremeHassan(role || '') && bannedUsers.has(String(username || '').trim().toLowerCase())
});

const { loadAutoBackupState, scheduleAutoBackupLoop, stopAutoBackupTimers } = registerBackupService(app, {
  baseDir: ROOT_DIR,
  loadSync: (key, defaultValue) => dataManager.loadSync(key, defaultValue),
  save: (key, data) => dataManager.save(key, data),
  getExportSnapshotData: () => ({
    rooms: serverState.chatRooms,
    rolesConfig: serverState.rolesConfig,
    rolePermissions: serverState.rolePermissions,
    globalAppearance: serverState.globalAppearance,
    chatShortcuts: serverState.chatShortcuts,
    serverSecurity: serverState.serverSecurity,
    registeredMembers,
    wallPosts
  }),
  verifyAdminSession: async (token, cookieUserId) => {
    const sess = await resolveVerifiedHttpSessionClusterAware(token, undefined, cookieUserId);
    if (!sess || !isStaffUser(sess.user)) return null;
    return sess;
  },
  isValidSameOriginMutation,
  logMonitorEvent: (category, message, actor) => logMonitorEvent(category, message, actor)
});
serverRuntimeHooks.loadAutoBackupState = loadAutoBackupState;
serverRuntimeHooks.scheduleAutoBackupLoop = scheduleAutoBackupLoop;

registerSeoAndDiscoveryRoutes(app, {
  getChatRooms: () => serverState.chatRooms,
  getOnlineUsers: () => users
});

registerYouTubeSearchRoutes(app, { clusterStore: sharedClusterStore });

registerUploadMediaRoutes(app, {
  storageManager,
  clusterStore: sharedClusterStore,
  getAuthorizedUploadSession: (req) => getAuthorizedUploadSession(req, isValidSameOriginMutation),
  isSupremeHassan: (u) => isSupremeHassan(typeof u === 'string' ? u : u?.role || ''),
  hasPermission,
  canUseLocalMediaFallback,
  getCompressionLevel: () => serverState.chatQualitySettings.compressionLevel,
  toPublicMediaUrl
});

registerPresenceAndHttpRoutes(app, { isValidSameOriginMutation });

// Initialize Bot Engine & Controller and register hooks
const botEngine = createBotEngine({
  io,
  dataManager,
  users,
  registeredMembers,
  chatRooms: serverState.chatRooms,
  chatHistory,
  getCurrentTimeString,
  saveHistory,
  pruneRoomChatHistory,
  saveMembers,
  broadcastRoomUsers,
  emitRoomPresenceDelta: (room, type, targetUser, excludeSocketId) =>
    emitRoomPresenceDelta(room, type, targetUser as ConnectedUser, excludeSocketId),
  broadcastAllUsers,
  emitPresenceDelta: (type, targetUser) => emitPresenceDelta(type, targetUser as ConnectedUser),
  broadcastAllRegisteredMembers,
  broadcastRoomsUpdate,
  logMonitorEvent,
  hashPassword,
  privateChatHistory,
  getPmPairKey,
  savePrivateChatHistory,
  prunePrivateChatHistory,
  offlinePrivateMessages,
  saveOfflinePrivateMessages,
  pruneOfflinePrivateMessages,
  assignOrGetFlagNumber,
  publishRoomChatUpsert,
  onAwardTriviaPoints: (targetUsername: string, pts: number, reason: string) => {
    const cleanTarget = String(targetUsername || '').trim();
    if (!cleanTarget || !Number.isFinite(pts) || pts <= 0) return;
    const regFound = getRegisteredMember(cleanTarget)?.member;
    let newBalance = 0;
    if (regFound) {
      regFound.points = (regFound.points || 0) + pts;
      newBalance = regFound.points;
      saveMembers();
    }
    const liveUser = users.find((u) => u.username.toLowerCase() === cleanTarget.toLowerCase());
    if (liveUser) {
      liveUser.points = regFound ? regFound.points : (liveUser.points || 0) + pts;
      newBalance = liveUser.points;
      io.to(liveUser.id).emit('userPointsUpdated', {
        points: liveUser.points,
        reason: reason || 'فوز في مسابقة البوت الذكي 🎯',
        added: pts
      });
    }
    recordPointsLedger(cleanTarget, pts, 'game_win', reason || 'فوز في مسابقة البوت الذكي 🎯');
    if (newBalance > 0) {
      emitRegisteredMemberDelta('upsert', cleanTarget);
    }
  }
});

const botController = registerBotController({
  io,
  botEngine,
  users,
  findSocketUser,
  logMonitorEvent,
  getRoleLevel: (r) => {
    const found = serverState.rolesConfig.find((item) => item.id.toLowerCase() === String(r || '').trim().toLowerCase());
    return found ? found.level : 10;
  }
});

serverRuntimeHooks.isBotUsername = (u) => botEngine.isBotUsername(u);
serverRuntimeHooks.onBotUserJoinedRoom = (u, roomId) => botEngine.onUserJoinedRoom(u, roomId);
serverRuntimeHooks.onBotRoomMessage = (u, messageObj, cleanMsg) => botEngine.onRoomMessage(u, messageObj, cleanMsg);
serverRuntimeHooks.onBotPrivateMessage = (sender, targetUsername, text, pm) =>
  botEngine.onPrivateMessage(sender, targetUsername, text, pm);
serverRuntimeHooks.onBotRoomDeleted = (roomId) => botEngine.onRoomDeleted(roomId);
serverRuntimeHooks.onBotKicked = (username, room) => botEngine.onBotKicked(username, room);
serverRuntimeHooks.onBotRehydrate = (emitToClients = false) => botEngine.rehydrateFromStorage(emitToClients);

dataManager.onHydrated(() => {
  hydrateAllCollectionsFromStorage(true);
});

// Attach modular Socket.IO connection handlers
attachSocketConnectionEntrypoint(io, {
  botEngine,
  botController,
  checkHttpRateLimitAsync
});

// Start recurring intervals (stories expiry, perks expiry, engagement ticker, PM self-destruct, orphan GC, memory pruning, idle sweep)
startContentAndEngagementIntervals();

setInterval(() => {
  sweepExpiredSelfDestructPms(true);
}, 20_000).unref?.();

setInterval(() => {
  flushOrphanMediaCleanup().catch(() => {});
}, 10 * 60_000).unref?.();

// Periodic Server Memory Cleanup & Rate Limiter Pruning (every 10 minutes)
setInterval(() => {
  try {
    const now = Date.now();
    for (const [key, timestamp] of userLikeCooldownMap.entries()) {
      if (now - timestamp > 2 * 60 * 1000) {
        userLikeCooldownMap.delete(key);
      }
    }
    for (const username of Object.keys(userLastMessageTime)) {
      if (now - userLastMessageTime[username] > 5 * 60 * 1000) {
        delete userLastMessageTime[username];
      }
    }
    if (filterAlerts.length > 200) {
      filterAlerts.splice(0, filterAlerts.length - 200);
    }
    if (serverState.monitorLogs.length > RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP) {
      serverState.monitorLogs.length = RETENTION_HARD_CAPS.MONITOR_LOGS_RAM_CAP;
    }

    let revocationsDirty = false;
    for (const [revTok, exp] of revokedSessionTokens.entries()) {
      if (!exp || exp <= now) {
        revokedSessionTokens.delete(revTok);
        revocationsDirty = true;
      }
    }
    if (revocationsDirty) {
      saveSessionRevocations();
    }

    while (ipToAccountsMap.size > RETENTION_HARD_CAPS.IP_ACCOUNTS_MAP_CAP) {
      const oldestIp = ipToAccountsMap.keys().next().value;
      if (oldestIp === undefined) break;
      ipToAccountsMap.delete(oldestIp);
      ipToDeviceMap.delete(oldestIp);
      ipToCountryMap.delete(oldestIp);
      ipToFingerprintMap.delete(oldestIp);
    }
    for (const ipKey of ipToDeviceMap.keys()) {
      if (!ipToAccountsMap.has(ipKey)) ipToDeviceMap.delete(ipKey);
    }
    for (const ipKey of ipToCountryMap.keys()) {
      if (!ipToAccountsMap.has(ipKey)) ipToCountryMap.delete(ipKey);
    }
    for (const ipKey of ipToFingerprintMap.keys()) {
      if (!ipToAccountsMap.has(ipKey)) ipToFingerprintMap.delete(ipKey);
    }
    while (fingerprintToAccountsMap.size > RETENTION_HARD_CAPS.FINGERPRINT_MAP_CAP) {
      const oldestFpKey = fingerprintToAccountsMap.keys().next().value;
      if (oldestFpKey === undefined) break;
      fingerprintToAccountsMap.delete(oldestFpKey);
    }

    const filterWindowMs = (serverState.serverSecurity.autoIpBanWindowMinutes || 10) * 60 * 1000;
    for (const [ipKey, entries] of ipFilterViolationsMap.entries()) {
      const fresh = entries.filter((v) => now - v.timestamp < filterWindowMs);
      if (fresh.length === 0) ipFilterViolationsMap.delete(ipKey);
      else ipFilterViolationsMap.set(ipKey, fresh);
    }
    for (const [key, entry] of loginAttemptsMap.entries()) {
      if (entry.lockedUntil <= now && now - entry.lockedUntil > 15 * 60 * 1000) {
        loginAttemptsMap.delete(key);
      }
    }
    for (const [key, expiry] of kickedCooldownMap.entries()) {
      if (expiry <= now) kickedCooldownMap.delete(key);
    }
    sharedClusterStore.pruneExpiredRateLimits(now);
    pruneYouTubeSearchCache(now);
    for (const [key, entry] of recentClientTempIds.entries()) {
      if (now - entry.ts > 60_000) recentClientTempIds.delete(key);
    }
    if (messageReactionsUsersMap.size > 500) {
      const activeIds = new Set(chatHistory.map((m) => m.id));
      for (const msgId of messageReactionsUsersMap.keys()) {
        if (!activeIds.has(msgId)) {
          messageReactionsUsersMap.delete(msgId);
        }
      }
    }
    if (pruneOfflinePrivateMessages() && !isEphemeralPrivateEnabled()) {
      saveOfflinePrivateMessages();
    }
    prunePrivateChatHistory();
    pruneStalePushSubscriptions(now);
    while (uidToUsernameMap.size > RETENTION_HARD_CAPS.UID_TO_USERNAME_MAP_CAP) {
      const oldestUid = uidToUsernameMap.keys().next().value;
      if (oldestUid === undefined) break;
      uidToUsernameMap.delete(oldestUid);
    }
  } catch (err) {
    logger.warn('[Server Maintenance] Pruning warning:', err);
  }
}, 10 * 60 * 1000).unref?.();

// Periodic disconnected / idle user & session sweep (every 15s)
setInterval(() => {
  const now = Date.now();
  const oneHourAgo = now - 3600 * 1000;
  const guestIdleCutoff = now - RETENTION_HARD_CAPS.GUEST_SESSION_IDLE_MS;
  const offlineGraceMs = Math.max(10, Number(serverState.serverSecurity.offlineGraceSeconds ?? 60)) * 1000;
  const offlineCutoff = now - offlineGraceMs;
  let sessionRemoved = false;

  for (let i = users.length - 1; i >= 0; i--) {
    const u = users[i];
    if (u.isBot) continue;
    const isSocketAlive = io.sockets.sockets.get(u.id)?.connected;
    const lastActive = u.lastActiveTime || u.joinedAt || 0;
    if (!isSocketAlive && (lastActive < offlineCutoff || (u.presenceState === 'offline' && !u.isSuspendedReconnect))) {
      finalizeDisconnectedUserOffline(u, u.id, 'sweep');
    }
  }

  for (const [token, session] of activeSessions.entries()) {
    const socketConnected = io.sockets.sockets.get(session.currentSocketId)?.connected;
    const sLower = session.user?.username?.toLowerCase() || '';
    const adminPanelConnected = sLower
      ? Array.from(adminPanelUsers.entries()).some(
          ([aid, au]) => au.username.toLowerCase() === sLower && Boolean(io.sockets.sockets.get(aid)?.connected)
        )
      : false;
    const cutoff = session.user?.role === 'guest' ? guestIdleCutoff : oneHourAgo;
    if (!socketConnected && !adminPanelConnected && session.lastActiveTime < cutoff) {
      const uIdx = users.findIndex((u) => u.username.toLowerCase() === sLower);
      if (uIdx !== -1) {
        const removed = users[uIdx];
        finalizeDisconnectedUserOffline(removed, removed.id, 'sweep');
      }
      activeSessions.delete(token);
      usernameToSessionMap.delete(sLower);
      sessionRemoved = true;
    }
  }

  if (sessionRemoved) {
    persistActiveSessions();
    broadcastActiveSessionsUpdate();
  }
}, 15000).unref?.();

async function startServer() {
  let port = 3000;
  const portArgIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    port = parseInt(process.argv[portArgIndex + 1], 10) || 3000;
  } else if (process.env.PORT) {
    port = parseInt(process.env.PORT, 10) || 3000;
  }

  let host = '0.0.0.0';
  const hostArgIndex = process.argv.findIndex((arg) => arg === '--host' || arg === '-h');
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    host = process.argv[hostArgIndex + 1];
  } else if (process.env.HOST) {
    host = process.env.HOST;
  }

  await registerStaticAndClientDeliveryRoutes(app, httpServer);

  try {
    const clusterDeps: ClusterSyncCoordinatorDeps = {
      io,
      users: users as unknown as ClusterSyncCoordinatorDeps['users'],
      activeSessions: activeSessions as unknown as ClusterSyncCoordinatorDeps['activeSessions'],
      usernameToSessionMap,
      revokedSessionTokens,
      roomMicSlots: roomMicSlots as unknown as ClusterSyncCoordinatorDeps['roomMicSlots'],
      chatHistory: chatHistory as unknown as ClusterSyncCoordinatorDeps['chatHistory'],
      activeLiveBroadcasts: activeLiveBroadcasts as unknown as ClusterSyncCoordinatorDeps['activeLiveBroadcasts'],
      watchTogetherPullCooldown,
      activePrivateCalls: activePrivateCalls as unknown as ClusterSyncCoordinatorDeps['activePrivateCalls'],
      loggedCallIds,
      roomPollsMap: roomPollsMap as unknown as ClusterSyncCoordinatorDeps['roomPollsMap'],
      roomPinnedMessages,
      roomPinnedMessagesMulti,
      roomSettingsMap: roomSettingsMap as unknown as ClusterSyncCoordinatorDeps['roomSettingsMap'],
      offlinePrivateMessages: offlinePrivateMessages as unknown as ClusterSyncCoordinatorDeps['offlinePrivateMessages'],
      privateChatHistory: privateChatHistory as unknown as ClusterSyncCoordinatorDeps['privateChatHistory'],
      userLikeCooldownMap,
      kickedCooldownMap,
      registeredMembers: registeredMembers as unknown as ClusterSyncCoordinatorDeps['registeredMembers'],
      getChatRooms: () => serverState.chatRooms as unknown as Array<Record<string, unknown>>,
      setChatRooms: (rooms) => {
        serverState.chatRooms.splice(0, serverState.chatRooms.length, ...(rooms as unknown as ChatRoom[]));
        invalidateConfigVersionCache('rooms');
      },
      setGlobalAppearance: (appearance, opts) => {
        if (!appearance || typeof appearance !== 'object') return;
        serverState.globalAppearance = {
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
          customThemes: [],
          ...(appearance as unknown as Partial<GlobalAppearance>)
        };
        invalidateConfigVersionCache('appearance');
        clearAppIconRenderCache();
        if (!opts?.skipSave) {
          void dataManager.saveGlobalAppearance(serverState.globalAppearance).catch((err) => {
            logger.error('Error saving synced cluster globalAppearance:', err);
          });
        }
      },
      revokeUserSessionTokens,
      broadcastAllUsers,
      broadcastRoomsUpdate,
      broadcastRoomMicSlots,
      getChatRoomsWithLiveCounts,
      getRoomStatistics,
      pruneRoomChatHistory,
      prunePrivateChatHistory,
      pruneOfflinePrivateMessages,
      saveHistory,
      saveWatchTogetherStates,
      saveRoomPolls,
      saveRoomPinnedMessages,
      saveRoomSettings,
      saveOfflinePrivateMessages,
      savePrivateChatHistory,
      bumpWatchTogetherRoomSeq,
      clearPrivateCallSession,
      clearRoomQuizExpiryTimer,
      applyClusterModerationSnapshot,
      scheduleClusterPresenceSync
    };
    registerClusterSyncSubscriptions(clusterDeps);

    const redisConnected = await sharedClusterStore.connect();
    if (redisConnected) {
      sharedClusterStore.attachSocketAdapter(io);
      await hydrateAllClusterStates(clusterDeps);
      logger.info(`🔗 Socket.IO Redis Pub/Sub & ClusterStore connected (instance=${sharedClusterStore.instanceId})`);
    }

    await dataManager.whenReady(6000);
    logger.info(`📦 Data storage ready (isCloudConnected: ${dataManager.isCloudConnected()})`);
  } catch (err) {
    logger.warn('⚠️ Data storage warmup warning (proceeding with best effort):', err);
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      logger.error(`❌ Port ${port} is already in use by another process.`);
    } else {
      logger.error('❌ HTTP server encountered an error:', err);
    }
  });

  httpServer.listen(port, host, () => {
    logger.info(`🚀 ProChat Hassan Server running on http://${host}:${port}`);
  });

  process.on('SIGTERM', () => void triggerGracefulShutdown('SIGTERM', 0));
  process.on('SIGINT', () => void triggerGracefulShutdown('SIGINT', 0));
}

let isGracefulShutdownInProgress = false;
async function triggerGracefulShutdown(signal?: string, exitCode = 0): Promise<void> {
  if (isGracefulShutdownInProgress) return;
  isGracefulShutdownInProgress = true;

  const hardExitTimer = setTimeout(() => {
    logger.error(`⏱️ [Shutdown] Forced exit after timeout (signal=${signal || 'manual'}).`);
    process.exit(exitCode);
  }, 5000);
  hardExitTimer.unref?.();

  try {
    logger.info(`🛑 Server shutting down (${signal || 'manual'}), committing all pending database writes...`);
    const pendingFlushOps: Array<Promise<unknown>> = [];

    if (serverState.engagementMembersSaveTimer) {
      clearTimeout(serverState.engagementMembersSaveTimer);
      serverState.engagementMembersSaveTimer = null;
      pendingFlushOps.push(dataManager.saveMembers(registeredMembers).catch(() => {}));
    }
    if (serverState.saveMembersTimer) {
      clearTimeout(serverState.saveMembersTimer);
      serverState.saveMembersTimer = null;
      pendingFlushOps.push(dataManager.saveMembers(registeredMembers).catch(() => {}));
    }
    if (serverState.persistSessionsTimer) {
      clearTimeout(serverState.persistSessionsTimer);
      serverState.persistSessionsTimer = null;
      const sessionsObj: Record<string, UserSession> = {};
      for (const [token, sess] of activeSessions.entries()) {
        if (!sess.isExplicitlyLoggedOut) {
          sessionsObj[token] = sess;
        }
      }
      pendingFlushOps.push(dataManager.saveSessions(sessionsObj).catch(() => {}));
    }
    if (serverState.saveFlagCountersTimer) {
      clearTimeout(serverState.saveFlagCountersTimer);
      serverState.saveFlagCountersTimer = null;
      pendingFlushOps.push(dataManager.save('flag_counters', serverState.flagCounters).catch(() => {}));
    }
    if (serverState.saveHistoryTimer) {
      clearTimeout(serverState.saveHistoryTimer);
      serverState.saveHistoryTimer = null;
      if (!isEphemeralRoomsEnabled()) {
        pendingFlushOps.push(dataManager.saveChatHistory(chatHistory).catch(() => {}));
      }
    }
    if (serverState.saveOfflinePmTimer) {
      clearTimeout(serverState.saveOfflinePmTimer);
      serverState.saveOfflinePmTimer = null;
      if (!isEphemeralPrivateEnabled()) {
        const offlineObj: Record<string, PrivateMessage[]> = {};
        for (const [key, msgs] of offlinePrivateMessages.entries()) {
          if (msgs && msgs.length > 0) offlineObj[key] = msgs;
        }
        pendingFlushOps.push(dataManager.saveOfflinePrivateMessages(offlineObj).catch(() => {}));
      }
    }
    if (serverState.savePrivateChatHistoryTimer) {
      clearTimeout(serverState.savePrivateChatHistoryTimer);
      serverState.savePrivateChatHistoryTimer = null;
      if (!isEphemeralPrivateEnabled()) {
        const pmHistoryObj: Record<string, PrivateMessage[]> = {};
        const maxRetention = Math.max(1, serverState.messageRetentionLimits.privateMaxMessages || 100);
        for (const [pairKey, msgs] of privateChatHistory.entries()) {
          if (msgs && msgs.length > 0) pmHistoryObj[pairKey] = msgs.slice(-maxRetention);
        }
        pendingFlushOps.push(dataManager.savePrivateChatHistory(pmHistoryObj).catch(() => {}));
      }
    }
    if (serverState.saveSessionRevocationsTimer) {
      clearTimeout(serverState.saveSessionRevocationsTimer);
      serverState.saveSessionRevocationsTimer = null;
      pendingFlushOps.push(dataManager.save('session_revocations', serializeSessionRevocations()).catch(() => {}));
    }
    if (serverState.savePendingSocketWarningsTimer) {
      clearTimeout(serverState.savePendingSocketWarningsTimer);
      serverState.savePendingSocketWarningsTimer = null;
      pendingFlushOps.push(dataManager.save('pending_socket_warnings', serializePendingSocketWarnings()).catch(() => {}));
    }

    saveAuditLogs(true);
    saveMonitoredWords();
    saveMessageRetentionLimits();
    stopAutoBackupTimers();
    socketFloodGuard.destroy();
    pendingFlushOps.push(drainOrphanMediaCleanup(1500).catch(() => {}));
    await Promise.all(pendingFlushOps);
    await flushLocalJsonMirrors();
    await dataManager.close().catch(() => {});
    await sharedClusterStore.shutdown().catch(() => {});
    io.close();
    httpServer.close();
  } catch (e) {
    logger.error('Error during shutdown flush:', e);
  } finally {
    clearTimeout(hardExitTimer);
  }
  process.exit(exitCode);
}

process.on('uncaughtException', (err) => {
  logger.error('💥 Fatal Uncaught Exception, initiating graceful shutdown:', err);
  void triggerGracefulShutdown('uncaughtException', 1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('⚠️ Trapped Unhandled Rejection at:', promise, 'reason:', reason);
});

startServer().catch((err) => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});
