import type { Server as SocketIOServer, Socket } from 'socket.io';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import { socketFloodGuard } from '../security/floodGuard.ts';
import { scheduleOrphanMediaCleanup } from '../media/orphanMediaGc.ts';
import { hasUserPushSubscription, sendWebPushToUser } from '../push/webPushService.ts';
import { incrementUserQuestProgress } from '../games/serverGamesEngine.ts';
import { getRaiseHandQueue, clearUserRaiseHandEverywhere } from '../audio/sfuAdapter.ts';
import {
  sanitizeText,
  sanitizeUrl,
  sanitizeSafeGiftOrEmblemUrl,
  sanitizeCssColor,
  sanitizeCssValue
} from '../utils/textAndCssSanitizers.ts';
import {
  WAITING_ROOM_ID,
  users,
  adminPanelUsers,
  activeSessions,
  usernameToSessionMap,
  uidToUsernameMap,
  revokedSessionTokens,
  bannedUsers,
  bannedIps,
  bannedRecords,
  bannedDeviceFingerprints,
  jailedUsernames,
  jailedIps,
  jailedRecords,
  mutedUsers,
  mutedRecords,
  kickedCooldownMap,
  loginAttemptsMap,
  ipToAccountsMap,
  ipToFingerprintMap,
  ipToDeviceMap,
  ipToCountryMap,
  fingerprintToAccountsMap,
  offlinePrivateMessages,
  pendingSocketWarnings,
  privateChatHistory,
  uploadsDir,
  wallPosts,
  storiesList,
  roomMicSlots,
  roomSettingsMap,
  roomPinnedMessages,
  roomPinnedMessagesMulti,
  roomPollsMap,
  activeLiveBroadcasts,
  activePrivateCalls,
  loggedCallIds,
  chatHistory,
  pendingRoomBroadcastTimers,
  filterAlerts,
  flagToCodeMap,
  pendingAwayTimers,
  pendingMicGraceTimers,
  pendingClosingTimers,
  activeMicTurnTimers,
  roomQuizExpiryTimers,
  watchTogetherPullCooldown,
  watchTogetherRoomSeq,
  userLikeCooldownMap,
  userLastMessageTime,
  messageReactionsUsersMap,
  recentClientTempIds,
  subscribedRegMembersSockets,
  lastRegMembersSigBySocket,
  registeredMembers,
  regMemberLowerKeyMap,
  serverState,
  computeVersionHash,
  getCurrentTimeString,
  registerClientTempId,
  findSocketUser,
  toPublicConnectedUser,
  toPublicLobbyPreviewUser,
  getRegisteredMember,
  getRegisteredMemberByDisplayName,
  getRegisteredMemberByOriginalUsername,
  resolveUserDisplayName,
  getRegisteredMembersVersionString
} from '../state/serverState.ts';
import {
  getFlagFromCountryCode,
  toPublicMediaUrl,
  canUseLocalMediaFallback,
  ensureMediaUrlNotBase64,
  hashPassword,
  verifyPassword,
  getDefaultEngagement,
  calculateEngagementStars,
  pruneExpiredMemberPerks,
  sanitizeBgAspect,
  unlinkCatalogUploadIfUnused
} from '../utils/passwordAndMediaUtils.ts';
import {
  getRoleLevel,
  isSupremeHassan,
  isUsernameSupremeHassan,
  isStaffUser,
  emitToAuthorizedStaff,
  hasPermission,
  saveRolePermissions,
  saveRolesConfig,
  saveShortcuts,
  expandShortcuts,
  saveChatRooms,
  saveRoomSettings,
  saveRoomPinnedMessages,
  saveRoomPolls,
  saveWatchTogetherStates,
  findRoomDefinition,
  resolveCanonicalRoomId,
  getRoomSettings,
  saveMessageRetentionLimits,
  saveMonitoredWords,
  saveServerSecurity,
  getPublicServerSecurity,
  saveLikesSettings,
  saveStaffMemos,
  saveAuditLogs,
  saveRecentLogins,
  saveGlobalAppearance,
  saveGeneralWelcome,
  saveEmblems,
  saveMembershipDesignCatalog,
  saveChatQualitySettings,
  buildGlobalAppearanceSyncPayload,
  getBuiltInThemeStyle,
  getWallVersionString,
  getWallMetaSnapshot,
  getConfigVersionsSnapshot
} from '../config/configStore.ts';
import {
  issueCookieGrant,
  saveSessionRevocations,
  getMemberTokenVersion,
  bumpMemberTokenVersion,
  revokeUserSessionTokens,
  registerActiveSession,
  signSessionToken,
  verifySignedSessionTokenPayload,
  getOpaqueUserId,
  resolveUsernameFromUid,
  getOpaqueSessionId,
  persistActiveSessions,
  getEnvAdminPassword,
  isAdminClaimRequired,
  isBannableIp,
  getRealClientIp,
  recordMemberAuditConnection,
  parseDeviceInfo,
  rebuildAuditMapsFromMembers,
  saveMembers,
  scheduleEngagementMembersSave,
  assignOrGetFlagNumber,
  savePendingSocketWarnings,
  deliverPendingWarningsToSocket,
  broadcastActiveSessionsUpdate,
  forceDisconnectUserSessions
} from '../security/sessionAndIdentityService.ts';
import {
  getDefaultStatusByRole,
  recordRecentLogin,
  broadcastRecentLoginsToLobby,
  getRecentLogins,
  serializeLiveBroadcast,
  bumpWatchTogetherRoomSeq,
  cleanupWatchTogetherHost,
  cleanupUserLiveState,
  getActiveCallForUserOrSocket,
  clearPrivateCallSession,
  endActivePrivateCallForUser,
  getPresenceSnapshot,
  getAllRegisteredMembersPayload,
  broadcastAllRegisteredMembers,
  emitRegisteredMemberDelta,
  sendRoomUsersSnapshot,
  emitRoomPresenceDelta,
  broadcastRoomUsers,
  broadcastAllUsers,
  emitPresenceDelta,
  getRoomStatistics,
  getMicSlotsForRoom,
  broadcastRoomMicSlots,
  clearMicTurnTimer,
  releaseUserMic,
  getChatRoomsWithLiveCounts,
  broadcastRoomsUpdate,
  clearWaitingRoomTimer,
  getWaitingRoomUsersPayload,
  broadcastWaitingRoomToStaff,
  evaluateWaitingRoomEntry,
  approveUserFromWaitingRoom,
  scheduleWaitingRoomAutoApprove,
  clearPendingPresenceTimersForUser,
  scheduleOfflineGraceTimer
} from '../realtime/presenceAndBroadcastService.ts';
import {
  canPerformModeration,
  canModerateAuthorContent,
  logMonitorEvent,
  addFingerprintToBanSet,
  getAllBanRecordIps,
  getAllRecordFingerprints,
  recordBanBypassAttempt,
  collectBanTargetIdentity,
  liftComprehensiveBan,
  cleanExpiredBans,
  saveBans,
  saveJailed,
  saveMutes,
  findActiveMuteMatch,
  syncMuteRecordOnReentry,
  applyPersistentMute,
  clearPersistentMute,
  syncModerationSnapshotToCluster,
  checkAndLogMonitoredWords
} from '../security/moderationAndFilterService.ts';
import {
  pruneRoomChatHistory,
  saveHistory,
  recordRoomDeletedMessage,
  getRoomDeletedMessageIdsSince,
  sanitizeRoomMessageForClient,
  emitRecentRoomHistoryToSocket,
  publishRoomChatUpsert,
  emitRoomContextSync,
  moveConnectedUserToRoom,
  getPmPairKey,
  pruneOfflinePrivateMessages,
  saveOfflinePrivateMessages,
  prunePrivateChatHistory,
  savePrivateChatHistory,
  pruneWallPosts,
  serializeWallPostForClient,
  saveWallPosts,
  getActiveStories,
  saveStories,
  clearRoomQuizExpiryTimer
} from '../data/contentAndRetentionService.ts';
import { attachLiveBroadcastAndPollsHandlers } from './liveBroadcastAndPollsHandlers.ts';
import { attachGamesAndWatchHandlers } from './gamesAndWatchHandlers.ts';
import { attachVoiceMicHandlers, clearVoiceFallbackForUser } from './voiceMicHandlers.ts';
import { attachWallAndStoriesHandlers } from './wallAndStoriesHandlers.ts';
import { attachPrivateChatAndCallsHandlers } from './privateChatAndCallsHandlers.ts';
import { attachAdminModerationHandlers } from './adminModerationHandlers.ts';
import { attachEmblemsGiftsAndRolesHandlers } from './emblemsGiftsAndRolesHandlers.ts';
import { attachAppearanceAndMembershipHandlers } from './appearanceAndMembershipHandlers.ts';
import { attachSessionLifecycleAndShortcutsHandlers } from './sessionLifecycleAndShortcutsHandlers.ts';
import { attachRoomEntryAndSwitchHandlers } from './roomEntryAndSwitchHandlers.ts';
import { attachRoomChatAndProfileHandlers } from './roomChatAndProfileHandlers.ts';
import type { AnnotatedSocket, ConnectedUser, PrivateMessage, StoredMessage, UserSession } from '../types.ts';

export interface ConnectionEntrypointDeps {
  botEngine: {
    isBotUsername: (username: string) => boolean;
    onUserJoinedRoom: (u: ConnectedUser, roomId: string) => void;
    onRoomMessage: (u: ConnectedUser, messageObj: StoredMessage, cleanMsg: string) => void;
    onPrivateMessage: (sender: ConnectedUser, targetUsername: string, text: string, pm: PrivateMessage) => void;
    onRoomDeleted: (roomId: string) => void;
    onBotKicked: (username: string, room: string) => void;
  };
  botController: {
    attachSocketHandlers: (socket: Socket) => void;
  };
  checkHttpRateLimitAsync: (bucket: string, key: string, maxRequests: number, windowMs: number) => Promise<boolean>;
}

export function attachSocketConnectionEntrypoint(io: SocketIOServer, deps: ConnectionEntrypointDeps): void {
  const { botEngine, botController, checkHttpRateLimitAsync } = deps;

  io.on('connection', (socket) => {
    // Determine real client IP and verified country flag BEFORE socket.use middleware to avoid TDZ
    const clientIp = getRealClientIp(socket);
    const trustCf = process.env.TRUST_CF_HEADER === 'true';
    const hasVerifiedCloudGeo = Boolean(
      (trustCf && socket.handshake.headers['cf-ray']) ||
        socket.handshake.headers['x-appengine-country'] ||
        trustCf
    );
    const cfCountry = hasVerifiedCloudGeo
      ? (((socket.handshake.headers['cf-ipcountry'] || socket.handshake.headers['x-appengine-country']) as string) || '')
      : '';
    const detectedRealFlag = cfCountry && cfCountry !== 'XX' && cfCountry !== 'T1' ? getFlagFromCountryCode(cfCountry) : '';

    // High-performance socket anti-flood & rate limiter middleware
    socket.use(([event, ...args], next) => {
      // Whitelist heartbeats, latency pongs, background presence, and critical system hooks
      if (
        event === 'keepAlivePing' ||
        event === 'keepAlivePong' ||
        event === 'userPresenceChange' ||
        event === 'restoreSession' ||
        event === 'syncRoomMessages' ||
        event === 'getBotsAdminState' ||
        event === 'pmCallSignal' ||
        event === 'pmCallAudioChunk' ||
        event === 'voiceSignal' ||
        event === 'liveSignal' ||
        event === 'disconnect'
      ) {
        return next();
      }
      const user = findSocketUser(socket.id);
      const isExempt = Boolean(user && isStaffUser(user));
      const distributedFloodKey = user?.username
        ? `u:${user.username.trim().toLowerCase()}`
        : clientIp
          ? `ip:${clientIp}`
          : undefined;
      if (!socketFloodGuard.isAllowed(socket.id, Boolean(isExempt), distributedFloodKey)) {
        const floodMsg = '⚠️ تم رصد إرسال فائق السرعة (Anti-Flood Guard). يرجى التمهل لثوانٍ قليلة.';
        socket.emit('systemAlert', floodMsg);
        const maybeAck = args.length > 0 ? args[args.length - 1] : undefined;
        if (typeof maybeAck === 'function') {
          try {
            (maybeAck as (res: { ok: boolean; error?: string }) => void)({ ok: false, error: floodMsg });
          } catch {}
        }
        return;
      }
      next();
    });

    // Attach Bot Management Socket Handlers
    botController.attachSocketHandlers(socket);

    const onlineUsersSnapshot = getPresenceSnapshot()
      .filter((u) => (u.presenceState !== 'offline' || u.isSuspendedReconnect || u.isBot) && !u.isGhost && !u.isInWaitingRoom)
      .map((u) => toPublicLobbyPreviewUser(u));
    const currentConnectedCount = onlineUsersSnapshot.filter((u) => u.presenceState !== 'offline').length;

    const clientVersions =
      socket.handshake.auth &&
      typeof socket.handshake.auth === 'object' &&
      socket.handshake.auth.cachedVersions &&
      typeof socket.handshake.auth.cachedVersions === 'object'
        ? (socket.handshake.auth.cachedVersions as Record<string, string>)
        : {};
    const srvVersions = getConfigVersionsSnapshot();

    // Send initial configuration payload cleanly, omitting unchanged large config blocks and deferring wallPosts/registeredMembers on demand
    socket.emit('initialRoster', {
      onlineCount: currentConnectedCount,
      registeredMembersCount: Object.keys(registeredMembers).length,
      users: onlineUsersSnapshot,
      needsAdminSetup: isAdminClaimRequired(),
      ...(clientVersions.rooms !== srvVersions.rooms ? { rooms: getChatRoomsWithLiveCounts() } : {}),
      ...(clientVersions.roomStats !== srvVersions.roomStats ? { roomStats: getRoomStatistics() } : {}),
      marqueeTicker: serverState.serverSecurity.marqueeTicker,
      ...(clientVersions.recentLogins !== srvVersions.recentLogins ? { recentLogins: getRecentLogins() } : {}),
      ...(clientVersions.retentionLimits !== srvVersions.retentionLimits
        ? { messageRetentionLimits: serverState.messageRetentionLimits }
        : {}),
      versions: srvVersions,
      ...(clientVersions.shortcuts !== srvVersions.shortcuts ? { shortcuts: serverState.chatShortcuts } : {}),
      ...(clientVersions.appearance !== srvVersions.appearance
        ? {
            likesSettings: serverState.likesSettings,
            globalAppearance: buildGlobalAppearanceSyncPayload(),
            generalWelcome: serverState.generalWelcomeSettings
          }
        : {}),
      ...(clientVersions.emblems !== srvVersions.emblems ? { emblemsConfig: serverState.emblemsConfig } : {}),
      ...(clientVersions.roles !== srvVersions.roles
        ? {
            rolesConfig: serverState.rolesConfig,
            rolePermissions: serverState.rolePermissions
          }
        : {}),
      wallMeta: getWallMetaSnapshot(),
      ...(clientVersions.serverSecurity !== srvVersions.serverSecurity
        ? {
            serverSecurity: {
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
            }
          }
        : {}),
      ...(clientVersions.quality !== srvVersions.quality
        ? { chatQualitySettings: serverState.chatQualitySettings }
        : {})
    });

    socket.on('getRecentLogins', () => {
      socket.emit('recentLoginsUpdated', getRecentLogins());
    });

    socket.on('requestRecentLogins', () => {
      socket.emit('recentLoginsUpdated', getRecentLogins());
    });

    socket.on('getMessageRetentionLimits', () => {
      socket.emit('messageRetentionLimitsUpdated', serverState.messageRetentionLimits);
    });

    socket.on(
      'syncChatConfig',
      ({
        roomId,
        cachedVersions: syncVersions
      }: { roomId?: string; cachedVersions?: Record<string, string> } = {}) => {
        const user = findSocketUser(socket.id);
        const targetRoomId = roomId || user?.room || 'الغرفة العامة';
        const currentRoomSettings = roomSettingsMap[targetRoomId] || {
          isChatLocked: false,
          slowModeSeconds: 0,
          isVoiceLocked: false
        };
        const reqVer = syncVersions && typeof syncVersions === 'object' ? syncVersions : {};
        const currentVer = getConfigVersionsSnapshot();
        const isInLobby = !targetRoomId || targetRoomId === 'خارج الغرف';
        socket.emit('chatConfigSync', {
          ...(reqVer.rooms !== currentVer.rooms ? { rooms: getChatRoomsWithLiveCounts() } : {}),
          roomSettings: currentRoomSettings,
          ...(reqVer.retentionLimits !== currentVer.retentionLimits
            ? { messageRetentionLimits: serverState.messageRetentionLimits }
            : {}),
          ...(isInLobby && reqVer.recentLogins !== currentVer.recentLogins
            ? { recentLogins: getRecentLogins() }
            : {}),
          versions: currentVer,
          ...(reqVer.appearance !== currentVer.appearance
            ? {
                globalAppearance: buildGlobalAppearanceSyncPayload(),
                generalWelcome: serverState.generalWelcomeSettings,
                likesSettings: serverState.likesSettings
              }
            : {}),
          ...(reqVer.emblems !== currentVer.emblems ? { emblemsConfig: serverState.emblemsConfig } : {}),
          ...(reqVer.roles !== currentVer.roles
            ? {
                rolesConfig: serverState.rolesConfig,
                rolePermissions: serverState.rolePermissions
              }
            : {}),
          ...(reqVer.shortcuts !== currentVer.shortcuts ? { shortcuts: serverState.chatShortcuts } : {}),
          ...(reqVer.serverSecurity !== currentVer.serverSecurity
            ? {
                serverSecurity: {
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
                }
              }
            : {}),
          ...(reqVer.quality !== currentVer.quality
            ? { chatQualitySettings: serverState.chatQualitySettings }
            : {})
        });
        socket.emit('currentLiveBroadcast', serializeLiveBroadcast(activeLiveBroadcasts.get(targetRoomId)));
      }
    );

    // Admin Data on-demand (core moderation/permissions/retention only — logs, alerts, words, members, bots load per active tab)
    socket.on('getAdminData', () => {
      const admin = findSocketUser(socket.id);
      if (admin && isStaffUser(admin)) {
        socket.emit('adminInitialData', {
          bannedList: Array.from(bannedRecords.values()),
          mutedList: Array.from(mutedRecords.values()),
          staffMemos: serverState.staffMemos,
          rolePermissions: serverState.rolePermissions,
          rolesConfig: serverState.rolesConfig,
          serverSecurity: serverState.serverSecurity,
          messageRetentionLimits: serverState.messageRetentionLimits,
          filterAlertsCount: filterAlerts.length,
          registeredMembersCount: Object.keys(registeredMembers).length
        });
      }
    });

    socket.on('getRegisteredMembers', (payload?: { version?: string }) => {
      subscribedRegMembersSockets.add(socket.id);
      const requester = findSocketUser(socket.id);
      const canSeeStaffPii = Boolean(
        requester && (
          isSupremeHassan(requester) ||
          hasPermission(requester.role, 'canAccessControlPanel') ||
          hasPermission(requester.role, 'canRevealNicks')
        )
      );
      const versionTag = `${getRegisteredMembersVersionString()}:${canSeeStaffPii ? 'staff' : 'pub'}`;
      if (payload && typeof payload === 'object' && payload.version && payload.version === versionTag) {
        socket.emit('registeredMembersNotModified', { version: versionTag });
        return;
      }
      const membersPayload = requester
        ? getAllRegisteredMembersPayload(getRoleLevel(requester.role), socket.id, requester.role)
        : getAllRegisteredMembersPayload(0, socket.id, 'guest', undefined, true);
      lastRegMembersSigBySocket.set(socket, computeVersionHash(membersPayload));
      socket.emit('allRegisteredMembers', membersPayload);
      socket.emit('registeredMembersMeta', { version: versionTag, count: membersPayload.length });
    });

    // Modular Live Broadcast, Polls, Raise Hand, Watch Together & Games/Economy Handlers
    attachLiveBroadcastAndPollsHandlers(socket, {
      io,
      users,
      activeLiveBroadcasts,
      roomPollsMap,
      isSupremeHassan,
      hasPermission,
      getRoleLevel,
      sanitizeText,
      releaseUserMic,
      serializeLiveBroadcast,
      resolveCanonicalRoomId,
      cleanupUserLiveState,
      getActiveCallForUserOrSocket,
      saveRoomPolls,
      logMonitorEvent
    });

    attachGamesAndWatchHandlers(socket, {
      io,
      users,
      registeredMembers,
      chatHistory,
      wallPosts,
      activeSessions,
      watchTogetherPullCooldown,
      watchTogetherRoomSeq,
      roomQuizExpiryTimers,
      findSocketUser,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      saveWatchTogetherStates,
      saveMembers,
      saveHistory,
      saveWallPosts,
      persistActiveSessions,
      pruneRoomChatHistory,
      getCurrentTimeString,
      logMonitorEvent,
      bumpWatchTogetherRoomSeq,
      clearRoomQuizExpiryTimer,
      broadcastRoomUsers,
      emitRoomPresenceDelta: (r, t, u, ex) => emitRoomPresenceDelta(r, t, u as ConnectedUser, ex),
      emitPresenceDelta: (t, u) => emitPresenceDelta(t, u as ConnectedUser),
      emitRegisteredMemberDelta,
      serializeWallPostForClient
    });

    attachVoiceMicHandlers(socket, {
      io,
      users,
      activeLiveBroadcasts,
      activeSessions,
      activeMicTurnTimers,
      WAITING_ROOM_ID,
      getLikesSettings: () => serverState.likesSettings,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoomSettings,
      getMicSlotsForRoom,
      findRoomDefinition,
      toPublicConnectedUser,
      releaseUserMic,
      clearMicTurnTimer,
      getActiveCallForUserOrSocket,
      broadcastRoomMicSlots,
      broadcastRoomsUpdate,
      emitPresenceDelta,
      getCurrentTimeString,
      logMonitorEvent
    });

    attachWallAndStoriesHandlers(socket, {
      io,
      users,
      wallPosts,
      storiesList,
      recentClientTempIds,
      getServerSecurity: () => serverState.serverSecurity,
      getLikesSettings: () => serverState.likesSettings,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      sanitizeUrl,
      expandShortcuts,
      canUseLocalMediaFallback,
      registerClientTempId,
      getWallVersionString,
      serializeWallPostForClient,
      pruneWallPosts,
      saveWallPosts,
      saveStories,
      saveMembers,
      scheduleEngagementMembersSave,
      getDefaultEngagement,
      calculateEngagementStars,
      incrementUserQuestProgress,
      checkAndLogMonitoredWords,
      scheduleOrphanMediaCleanup,
      checkHttpRateLimitAsync,
      sendWebPushToUser,
      getCurrentTimeString,
      getActiveStories,
      getConfigVersionsSnapshot,
      canModerateAuthorContent,
      logMonitorEvent
    });

    attachPrivateChatAndCallsHandlers(socket, {
      io,
      users,
      privateChatHistory,
      offlinePrivateMessages,
      activePrivateCalls,
      loggedCallIds,
      userLikeCooldownMap,
      recentClientTempIds,
      getServerSecurity: () => serverState.serverSecurity,
      getLikesSettings: () => serverState.likesSettings,
      getMessageRetentionLimits: () => serverState.messageRetentionLimits,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      expandShortcuts,
      ensureMediaUrlNotBase64,
      getPmPairKey,
      resolveUserDisplayName,
      savePrivateChatHistory,
      prunePrivateChatHistory,
      saveOfflinePrivateMessages,
      pruneOfflinePrivateMessages,
      saveMembers,
      registerClientTempId,
      scheduleOrphanMediaCleanup,
      checkAndLogMonitoredWords,
      sendWebPushToUser,
      hasUserPushSubscription,
      incrementUserQuestProgress,
      getActiveCallForUserOrSocket,
      clearPrivateCallSession,
      endActivePrivateCallForUser,
      releaseUserMic,
      cleanupUserLiveState,
      clearVoiceFallbackForUser: (socketId: string) => clearVoiceFallbackForUser(socketId, io),
      isBotUsername: (u) => botEngine.isBotUsername(u),
      onBotPrivateMessage: (sender, targetUsername, text, pm) =>
        botEngine.onPrivateMessage(sender, targetUsername, text, pm),
      logMonitorEvent
    });

    attachAdminModerationHandlers(socket, {
      io,
      clientIp,
      WAITING_ROOM_ID,
      users,
      registeredMembers,
      regMemberLowerKeyMap,
      adminPanelUsers,
      activeSessions,
      usernameToSessionMap,
      uidToUsernameMap,
      bannedUsers,
      bannedIps,
      bannedRecords,
      jailedUsernames,
      jailedIps,
      jailedRecords,
      mutedUsers,
      mutedRecords,
      kickedCooldownMap,
      ipToAccountsMap,
      ipToFingerprintMap,
      ipToDeviceMap,
      ipToCountryMap,
      fingerprintToAccountsMap,
      offlinePrivateMessages,
      pendingSocketWarnings,
      privateChatHistory,
      wallPosts,
      storiesList,
      recentLogins: serverState.recentLogins,
      chatRooms: serverState.chatRooms,
      roomMicSlots,
      roomSettingsMap,
      roomPinnedMessages,
      roomPinnedMessagesMulti,
      roomPollsMap: roomPollsMap as unknown as Map<string, unknown[]>,
      activeLiveBroadcasts,
      chatHistory,
      pendingRoomBroadcastTimers,
      rolesConfig: serverState.rolesConfig,
      filterAlerts,
      messageRetentionLimits: serverState.messageRetentionLimits,
      getServerSecurity: () => serverState.serverSecurity,
      getChatQualitySettings: () => serverState.chatQualitySettings,
      setChatQualitySettings: (next) => { serverState.chatQualitySettings = next; },
      getLikesSettings: () => serverState.likesSettings,
      setLikesSettings: (next) => { serverState.likesSettings = next; },
      getStaffMemos: () => serverState.staffMemos,
      setStaffMemos: (next) => { serverState.staffMemos = next; },
      getMonitoredWords: () => serverState.monitoredWords,
      setMonitoredWords: (next) => { serverState.monitoredWords = next; },
      getMonitorLogs: () => serverState.monitorLogs,
      setMonitorLogs: (next) => { serverState.monitorLogs = next; },
      findSocketUser,
      isSupremeHassan,
      isUsernameSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      getRegisteredMemberByDisplayName,
      getRegisteredMemberByOriginalUsername,
      isBotUsername: (u) => botEngine.isBotUsername(u),
      onBotRoomDeleted: (roomId) => botEngine.onRoomDeleted(roomId),
      onBotKicked: (username, room) => botEngine.onBotKicked(username, room),
      sanitizeText,
      sanitizeUrl,
      sanitizeCssValue,
      expandShortcuts,
      hashPassword,
      toPublicConnectedUser,
      getPublicServerSecurity,
      emitToAuthorizedStaff,
      broadcastAllUsers,
      emitPresenceDelta,
      broadcastRecentLoginsToLobby,
      broadcastAllRegisteredMembers,
      emitRegisteredMemberDelta,
      broadcastRoomUsers,
      sendRoomUsersSnapshot,
      emitRoomPresenceDelta,
      broadcastRoomsUpdate,
      broadcastRoomMicSlots,
      broadcastWaitingRoomToStaff,
      getMicSlotsForRoom,
      getRoomSettings,
      getRoomStatistics,
      findRoomDefinition,
      resolveCanonicalRoomId,
      getWaitingRoomUsersPayload,
      approveUserFromWaitingRoom,
      clearWaitingRoomTimer,
      canPerformModeration,
      collectBanTargetIdentity,
      liftComprehensiveBan,
      findActiveMuteMatch,
      applyPersistentMute,
      clearPersistentMute,
      isBannableIp,
      addFingerprintToBanSet,
      assignOrGetFlagNumber,
      revokeUserSessionTokens,
      forceDisconnectUserSessions,
      broadcastActiveSessionsUpdate,
      registerActiveSession,
      persistActiveSessions,
      getOpaqueSessionId,
      getOpaqueUserId,
      issueCookieGrant,
      bumpMemberTokenVersion,
      endActivePrivateCallForUser,
      cleanupUserLiveState,
      releaseUserMic,
      moveConnectedUserToRoom,
      ensureMediaUrlNotBase64,
      saveBans,
      saveMutes,
      saveJailed,
      syncModerationCluster: syncModerationSnapshotToCluster,
      saveMembers,
      saveChatRooms,
      saveRoomSettings,
      saveRoomPinnedMessages,
      saveServerSecurity,
      saveChatQualitySettings,
      saveLikesSettings,
      saveStaffMemos,
      saveMonitoredWords,
      saveAuditLogs,
      saveMessageRetentionLimits,
      saveHistory,
      saveWallPosts,
      saveStories,
      saveRecentLogins,
      savePrivateChatHistory,
      saveOfflinePrivateMessages,
      savePendingSocketWarnings,
      saveWatchTogetherStates,
      pruneRoomChatHistory,
      pruneWallPosts,
      prunePrivateChatHistory,
      getCurrentTimeString,
      getPmPairKey,
      getActiveStories,
      getRecentLogins,
      rebuildAuditMapsFromMembers,
      scheduleOrphanMediaCleanup,
      checkHttpRateLimitAsync,
      publishRoomChatUpsert,
      computeVersionHash,
      signSessionToken,
      syncRenameInCallsAndBroadcasts: (lowerOld, newName) => {
        for (const call of activePrivateCalls.values()) {
          let changed = false;
          if (call.callerUsername.toLowerCase() === lowerOld) {
            call.callerUsername = newName;
            changed = true;
          }
          if (call.calleeUsername.toLowerCase() === lowerOld) {
            call.calleeUsername = newName;
            changed = true;
          }
          if (changed) {
            void sharedClusterStore.syncClusterPrivateCall({
              callId: call.callId,
              callerSocketId: call.callerSocketId,
              callerUsername: call.callerUsername,
              calleeSocketId: call.calleeSocketId,
              calleeUsername: call.calleeUsername,
              callType: call.callType,
              accepted: call.accepted,
              createdAt: call.createdAt,
              acceptedAt: call.acceptedAt
            });
          }
        }
        for (const [roomKey, live] of activeLiveBroadcasts.entries()) {
          if (live.broadcasterUsername?.toLowerCase() === lowerOld) {
            live.broadcasterUsername = newName;
            void sharedClusterStore.syncClusterLiveBroadcast(roomKey, live);
          }
        }
      },
      logMonitorEvent
    });

    attachEmblemsGiftsAndRolesHandlers(socket, {
      io,
      clientIp,
      users,
      registeredMembers,
      activeSessions,
      chatHistory,
      wallPosts,
      chatRooms: serverState.chatRooms,
      emblemsConfig: serverState.emblemsConfig,
      getGlobalAppearance: () => serverState.globalAppearance,
      getGeneralWelcomeSettings: () => serverState.generalWelcomeSettings,
      getRolesConfig: () => serverState.rolesConfig,
      setRolesConfig: (next) => {
        serverState.rolesConfig.splice(0, serverState.rolesConfig.length, ...next);
      },
      rolePermissions: serverState.rolePermissions,
      findSocketUser,
      isSupremeHassan,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      sanitizeUrl,
      sanitizeSafeGiftOrEmblemUrl,
      canUseLocalMediaFallback,
      toPublicMediaUrl,
      ensureMediaUrlNotBase64,
      checkHttpRateLimitAsync,
      getCurrentTimeString,
      pruneRoomChatHistory,
      saveEmblems,
      saveGlobalAppearance,
      saveGeneralWelcome,
      saveRolesConfig,
      saveRolePermissions,
      saveMembers,
      saveHistory,
      saveWallPosts,
      persistActiveSessions,
      broadcastRoomUsers,
      emitRoomPresenceDelta,
      broadcastAllUsers,
      emitPresenceDelta,
      broadcastAllRegisteredMembers,
      emitRegisteredMemberDelta,
      logMonitorEvent
    });

    attachAppearanceAndMembershipHandlers(socket, {
      io,
      users,
      registeredMembers,
      activeSessions,
      getGlobalAppearance: () => serverState.globalAppearance,
      getGlobalAppearanceSyncPayload: buildGlobalAppearanceSyncPayload,
      getThemeStyle: getBuiltInThemeStyle,
      getConfigVersionsSnapshot,
      membershipDesignCatalog: serverState.membershipDesignCatalog,
      findSocketUser,
      isSupremeHassan,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      sanitizeUrl,
      sanitizeCssColor,
      sanitizeCssValue,
      sanitizeBgAspect,
      ensureMediaUrlNotBase64,
      toPublicConnectedUser,
      unlinkCatalogUploadIfUnused: (url) =>
        unlinkCatalogUploadIfUnused(url, serverState.membershipDesignCatalog, uploadsDir),
      saveGlobalAppearance,
      saveMembershipDesignCatalog,
      saveMembers,
      persistActiveSessions,
      broadcastRoomUsers,
      emitRoomPresenceDelta,
      broadcastAllUsers,
      emitPresenceDelta,
      broadcastAllRegisteredMembers,
      emitRegisteredMemberDelta,
      broadcastRecentLoginsToLobby,
      logMonitorEvent
    });

    attachSessionLifecycleAndShortcutsHandlers(socket, {
      io,
      clientIp,
      WAITING_ROOM_ID,
      users,
      adminPanelUsers,
      activeSessions,
      usernameToSessionMap,
      revokedSessionTokens,
      bannedUsers,
      bannedIps,
      bannedRecords,
      jailedUsernames,
      jailedIps,
      bannedDeviceFingerprints,
      fingerprintToAccountsMap,
      kickedCooldownMap,
      pendingAwayTimers,
      pendingMicGraceTimers,
      pendingClosingTimers,
      activeLiveBroadcasts,
      activePrivateCalls,
      offlinePrivateMessages,
      chatHistory,
      filterAlerts,
      roomSettingsMap,
      emblemsConfig: serverState.emblemsConfig,
      membershipDesignCatalog: serverState.membershipDesignCatalog,
      rolePermissions: serverState.rolePermissions,
      messageRetentionLimits: serverState.messageRetentionLimits,
      getServerSecurity: () => serverState.serverSecurity,
      getGlobalAppearance: () => serverState.globalAppearance,
      getGlobalAppearanceSyncPayload: buildGlobalAppearanceSyncPayload,
      getGeneralWelcomeSettings: () => serverState.generalWelcomeSettings,
      getLikesSettings: () => serverState.likesSettings,
      getChatQualitySettings: () => serverState.chatQualitySettings,
      getRolesConfig: () => serverState.rolesConfig,
      getChatShortcuts: () => serverState.chatShortcuts,
      setChatShortcuts: (next) => { serverState.chatShortcuts = next; },
      findSocketUser,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      sanitizeText,
      getCurrentTimeString,
      getMicSlotsForRoom,
      getRoomSettings,
      findRoomDefinition,
      resolveCanonicalRoomId,
      getChatRoomsWithLiveCounts,
      getRoomStatistics,
      getRecentLogins,
      getConfigVersionsSnapshot,
      toPublicConnectedUser,
      releaseUserMic,
      cleanupUserLiveState,
      cleanupWatchTogetherHost,
      clearWaitingRoomTimer,
      deliverPendingWarningsToSocket,
      emitRoomContextSync,
      emitRecentRoomHistoryToSocket,
      getRoomDeletedMessageIdsSince,
      sanitizeRoomMessageForClient,
      pruneExpiredMemberPerks,
      assignOrGetFlagNumber,
      parseDeviceInfo,
      getRealClientIp,
      recordMemberAuditConnection,
      resolveUsernameFromUid,
      getOpaqueUserId,
      getMemberTokenVersion,
      verifySignedSessionTokenPayload,
      registerActiveSession,
      revokeUserSessionTokens,
      forceDisconnectUserSessions,
      broadcastActiveSessionsUpdate,
      endActivePrivateCallForUser,
      cleanExpiredBans,
      getAllBanRecordIps,
      getAllRecordFingerprints,
      recordBanBypassAttempt,
      findActiveMuteMatch,
      syncMuteRecordOnReentry,
      pruneRoomChatHistory,
      publishRoomChatUpsert,
      saveShortcuts,
      saveHistory,
      saveMembers,
      saveBans,
      saveSessionRevocations,
      saveOfflinePrivateMessages,
      persistActiveSessions,
      broadcastRoomMicSlots,
      broadcastRoomUsers,
      sendRoomUsersSnapshot,
      emitRoomPresenceDelta,
      broadcastAllUsers,
      emitPresenceDelta,
      broadcastRoomsUpdate,
      broadcastWaitingRoomToStaff,
      emitRegisteredMemberDelta,
      broadcastRecentLoginsToLobby,
      logMonitorEvent
    });

    attachRoomEntryAndSwitchHandlers(socket, {
      io,
      clientIp,
      detectedRealFlag,
      WAITING_ROOM_ID,
      users,
      adminPanelUsers,
      registeredMembers,
      activeSessions,
      usernameToSessionMap,
      revokedSessionTokens,
      loginAttemptsMap,
      kickedCooldownMap,
      bannedUsers,
      bannedIps,
      bannedRecords,
      bannedDeviceFingerprints,
      jailedUsernames,
      jailedIps,
      ipToAccountsMap,
      ipToDeviceMap,
      ipToCountryMap,
      ipToFingerprintMap,
      fingerprintToAccountsMap,
      pendingAwayTimers,
      pendingMicGraceTimers,
      pendingClosingTimers,
      offlinePrivateMessages,
      chatHistory,
      chatRooms: serverState.chatRooms,
      filterAlerts,
      flagToCodeMap,
      rolePermissions: serverState.rolePermissions,
      getServerSecurity: () => serverState.serverSecurity,
      getGeneralWelcomeSettings: () => serverState.generalWelcomeSettings,
      getRolesConfig: () => serverState.rolesConfig,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      getRegisteredMemberByDisplayName,
      isBotUsername: (u) => botEngine.isBotUsername(u),
      onBotJoinedRoom: (u, roomId) => botEngine.onUserJoinedRoom(u, roomId),
      sanitizeText,
      isAdminClaimRequired,
      getEnvAdminPassword,
      verifyPassword,
      hashPassword,
      isBannableIp,
      parseDeviceInfo,
      cleanExpiredBans,
      getAllBanRecordIps,
      getAllRecordFingerprints,
      recordBanBypassAttempt,
      findRoomDefinition,
      getRoomSettings,
      assignOrGetFlagNumber,
      recordMemberAuditConnection,
      getDefaultStatusByRole,
      getMemberTokenVersion,
      bumpMemberTokenVersion,
      signSessionToken,
      findActiveMuteMatch,
      syncMuteRecordOnReentry,
      pruneExpiredMemberPerks,
      evaluateWaitingRoomEntry,
      getDefaultEngagement,
      registerActiveSession,
      recordRecentLogin,
      toPublicConnectedUser,
      issueCookieGrant,
      scheduleWaitingRoomAutoApprove,
      emitRoomContextSync,
      emitRecentRoomHistoryToSocket,
      deliverPendingWarningsToSocket,
      releaseUserMic,
      cleanupUserLiveState,
      getCurrentTimeString,
      publishRoomChatUpsert,
      pruneRoomChatHistory,
      checkHttpRateLimitAsync,
      saveBans,
      saveMembers,
      saveSessionRevocations,
      persistActiveSessions,
      saveOfflinePrivateMessages,
      saveHistory,
      broadcastRoomUsers,
      sendRoomUsersSnapshot,
      emitRoomPresenceDelta,
      broadcastWaitingRoomToStaff,
      broadcastAllUsers,
      broadcastAllRegisteredMembers,
      emitRegisteredMemberDelta,
      emitPresenceDelta,
      broadcastRoomsUpdate,
      broadcastActiveSessionsUpdate,
      logMonitorEvent,
      getMessageRetentionLimits: () => serverState.messageRetentionLimits
    });

    attachRoomChatAndProfileHandlers(socket, {
      io,
      WAITING_ROOM_ID,
      users,
      chatRooms: serverState.chatRooms,
      chatHistory,
      activeSessions,
      userLastMessageTime,
      roomPinnedMessages,
      roomPinnedMessagesMulti,
      messageReactionsUsersMap,
      recentClientTempIds,
      getServerSecurity: () => serverState.serverSecurity,
      getLikesSettings: () => serverState.likesSettings,
      getMessageRetentionLimits: () => serverState.messageRetentionLimits,
      findSocketUser,
      isSupremeHassan,
      isStaffUser,
      hasPermission,
      getRoleLevel,
      getRegisteredMember,
      getRoomSettings,
      resolveCanonicalRoomId,
      sanitizeText,
      sanitizeUrl,
      sanitizeCssColor,
      expandShortcuts,
      ensureMediaUrlNotBase64,
      resolveUserDisplayName,
      getCurrentTimeString,
      registerClientTempId,
      scheduleOrphanMediaCleanup,
      checkAndLogMonitoredWords,
      clearRoomQuizExpiryTimer,
      getDefaultEngagement,
      calculateEngagementStars,
      scheduleEngagementMembersSave,
      publishRoomChatUpsert,
      recordRoomDeletedMessage,
      sanitizeRoomMessageForClient,
      pruneRoomChatHistory,
      saveHistory,
      saveMembers,
      saveRoomPinnedMessages,
      persistActiveSessions,
      checkHttpRateLimitAsync,
      verifyPassword,
      hashPassword,
      bumpMemberTokenVersion,
      signSessionToken,
      revokeUserSessionTokens,
      forceDisconnectUserSessions,
      broadcastActiveSessionsUpdate,
      registerActiveSession,
      issueCookieGrant,
      getRecentLogins,
      toPublicConnectedUser,
      broadcastAllRegisteredMembers,
      emitRegisteredMemberDelta,
      broadcastRoomUsers,
      emitRoomPresenceDelta,
      broadcastAllUsers,
      emitPresenceDelta,
      broadcastRecentLoginsToLobby,
      emitToAuthorizedStaff,
      canModerateAuthorContent,
      onBotRoomMessage: (u, messageObj, cleanMsg) => botEngine.onRoomMessage(u, messageObj, cleanMsg),
      logMonitorEvent
    });

    // ================= STAGE 10: USER SELF-SERVICE ACTIVE SESSIONS =================
    socket.on('getMyActiveSessions', () => {
      const user = users.find((u) => u.id === socket.id);
      if (!user || user.role === 'guest') return;
      const uLower = user.username.toLowerCase();
      const list = Array.from(activeSessions.values())
        .filter((s) => s.user?.username?.toLowerCase() === uLower && !s.isExplicitlyLoggedOut)
        .map((s) => ({
          sessionId: getOpaqueSessionId(s.sessionToken),
          device: s.user.deviceInfo || 'متصفح / جهاز',
          room: s.user.room,
          lastActive: s.lastActiveTime,
          isCurrent: s.currentSocketId === socket.id
        }));
      socket.emit('myActiveSessionsList', list);
    });

    socket.on('revokeMyOtherSessions', () => {
      const user = users.find((u) => u.id === socket.id);
      if (!user || user.role === 'guest') return;
      const uLower = user.username.toLowerCase();
      let currentToken = user.sessionToken;
      if (!currentToken) {
        for (const [tok, sess] of activeSessions.entries()) {
          if (sess.currentSocketId === socket.id && sess.user?.username?.toLowerCase() === uLower) {
            currentToken = tok;
            break;
          }
        }
      }
      let matchingOtherCount = 0;
      for (const [tok, sess] of activeSessions.entries()) {
        if (sess.user?.username?.toLowerCase() === uLower && !sess.isExplicitlyLoggedOut && tok !== currentToken && sess.currentSocketId !== socket.id) {
          matchingOtherCount++;
        }
      }
      if (matchingOtherCount > 0) {
        forceDisconnectUserSessions({
          username: user.username,
          excludeToken: currentToken,
          excludeSocketId: socket.id,
          event: 'kickedByAdmin',
          reason: 'تم تسجيل الخروج من هذا الجهاز عبر إعدادات الأمان.',
          by: user.username,
          bumpVersion: false
        });
      } else {
        broadcastActiveSessionsUpdate(user.username);
      }
      socket.emit(
        'systemAlert',
        matchingOtherCount > 0
          ? `تم تسجيل الخروج من ${matchingOtherCount} جلسة أخرى بنجاح 🔒`
          : 'لا توجد جلسات أخرى نشطة حالياً.'
      );
    });

    // Disconnect handler: Preserves presence across phone screen locks & background sleep
    socket.on('disconnect', () => {
      if (socket.id) {
        const discUser = users.find((u) => u.id === socket.id);
        if (discUser) {
          const clearedRooms = clearUserRaiseHandEverywhere(discUser.username);
          clearedRooms.forEach((r) => io.to(r).emit('raiseHandQueueUpdated', { room: r, queue: getRaiseHandQueue(r) }));
        }
      }
      socketFloodGuard.reset(socket.id);
      subscribedRegMembersSockets.delete(socket.id);
      const annotatedSock = socket as AnnotatedSocket;
      if (adminPanelUsers.has(socket.id) || annotatedSock.__isAdminPanelSocket) {
        adminPanelUsers.delete(socket.id);
        return;
      }
      if (annotatedSock.__supersededBySessionRestore || annotatedSock.__explicitTermination) {
        return;
      }
      const disconnectedUser = users.find((u) => u.id === socket.id);
      const hadSpeakingBeforeDisconnect = Boolean(disconnectedUser?.isSpeaking);
      if (disconnectedUser && disconnectedUser.room && disconnectedUser.room !== 'خارج الغرف') {
        socket.to(disconnectedUser.room).emit('userTyping', {
          userId: disconnectedUser.id,
          username: disconnectedUser.username,
          room: disconnectedUser.room,
          isTyping: false,
          timestamp: Date.now()
        });
      }

      let session: UserSession | undefined;
      for (const s of activeSessions.values()) {
        if (s.currentSocketId === socket.id) {
          session = s;
          break;
        }
      }

      // Purge immediately on disconnect if user explicitly triggered logout (via socket or HTTP /api/auth/logout)
      if ((session && session.isExplicitlyLoggedOut) || annotatedSock.__explicitLogoutPending) {
        const targetName = session?.user?.username || disconnectedUser?.username;
        const explicitCall = getActiveCallForUserOrSocket(socket.id, targetName);
        if (explicitCall) {
          clearPrivateCallSession(explicitCall.callId);
          const peerSocketId =
            explicitCall.callerSocketId === socket.id ? explicitCall.calleeSocketId : explicitCall.callerSocketId;
          if (peerSocketId && peerSocketId !== socket.id) {
            io.to(peerSocketId).emit('pmCallEnded', {
              callId: explicitCall.callId,
              fromId: socket.id,
              reason: 'انتهت المكالمة الخاصة'
            });
          }
        }
        cleanupUserLiveState(socket.id, undefined, targetName);
        clearVoiceFallbackForUser(socket.id, io);
        const index = users.findIndex(
          (u) => u.id === socket.id || (targetName && u.username.toLowerCase() === targetName.toLowerCase())
        );
        if (index !== -1) {
          const user = users[index];
          const wasWaiting = Boolean(user.isInWaitingRoom);

          if (user.micSlot !== null || user.isVoice) {
            releaseUserMic(user, user.room);
          } else {
            broadcastRoomsUpdate();
          }
          users.splice(index, 1);

          logMonitorEvent('leave', `سجل ${user.username} خروجاً رسمياً من الدردشة`, user.username);

          if (user.room && user.room !== 'خارج الغرف' && user.room !== WAITING_ROOM_ID) {
            emitRoomPresenceDelta(user.room, 'leave', user, socket.id);
          }
          if (wasWaiting) {
            broadcastWaitingRoomToStaff();
          }
          io.emit('userPresenceUpdated', { userId: user.id, username: user.username, state: 'offline', suspended: false });
          emitPresenceDelta('leave', user);
          io.emit('roomStatsUpdated', getRoomStatistics());
          emitRegisteredMemberDelta('upsert', user.username);
          broadcastRecentLoginsToLobby();
        }
        if (targetName) {
          const uLower = targetName.toLowerCase();
          clearWaitingRoomTimer(uLower);
          clearPendingPresenceTimersForUser(uLower);
        }
        if (session) {
          activeSessions.delete(session.sessionToken);
          usernameToSessionMap.delete(session.user.username.toLowerCase());
        }
        broadcastActiveSessionsUpdate(targetName);
        return;
      }

      // Temporary disconnect / network drop:
      // Immediately mark user gray/offline (isSuspendedReconnect=true) while holding session in grace window
      // per Control Panel settings (offlineGraceSeconds & micGraceSeconds).
      const user = users.find((u) => u.id === socket.id);
      if (user) {
        user.isSpeaking = false;
        user.presenceState = 'offline';
        user.isSuspendedReconnect = true;
        user.lastActiveTime = Date.now();
        const uName = user.username;
        const disconnectedSocketId = socket.id;

        if (session) {
          session.lastActiveTime = Date.now();
          session.user.isSpeaking = false;
          session.user.presenceState = 'offline';
          session.user.isSuspendedReconnect = true;
        }

        io.emit('userPresenceUpdated', {
          userId: user.id,
          username: user.username,
          state: 'offline',
          suspended: true
        });
        if (user.room && user.room !== 'خارج الغرف' && user.room !== WAITING_ROOM_ID) {
          emitRoomPresenceDelta(user.room, 'update', user, socket.id);
        }
        emitPresenceDelta('update', user);
        emitRegisteredMemberDelta('upsert', user.username);
        broadcastRecentLoginsToLobby();
        broadcastRoomsUpdate();

        scheduleOfflineGraceTimer(uName, disconnectedSocketId);
        const micGraceMs = Math.max(10, Number(serverState.serverSecurity.micGraceSeconds ?? 90)) * 1000;

        // Grace period for mic preservation on momentary disconnect / tab switch
        if (user.micSlot !== null) {
          const slotRoom = user.room;
          const slotNum = user.micSlot;
          const uLower = uName.toLowerCase();
          if (pendingMicGraceTimers.has(uLower)) {
            clearTimeout(pendingMicGraceTimers.get(uLower)!);
            pendingMicGraceTimers.delete(uLower);
          }

          const micTimer = setTimeout(() => {
            pendingMicGraceTimers.delete(uLower);
            // Check if user reconnected with a new socket ID
            const currentU = users.find((u) => u.username.toLowerCase() === uLower);
            if (!currentU || currentU.id === disconnectedSocketId || (currentU.presenceState === 'offline' && !currentU.isSuspendedReconnect)) {
              // Still not reconnected after micGraceMs: safely free the mic slot
              if (currentU && currentU.room === slotRoom) {
                currentU.micSlot = null;
                currentU.isVoice = false;
                currentU.isSpeaking = false;
                currentU.isSharingMusic = false;
              }
              for (const sess of activeSessions.values()) {
                if (sess.user && sess.user.username.toLowerCase() === uLower) {
                  sess.user.micSlot = null;
                  sess.user.isVoice = false;
                  sess.user.isSpeaking = false;
                  sess.user.isSharingMusic = false;
                }
              }
              clearMicTurnTimer(uName, slotRoom);
              const slots = getMicSlotsForRoom(slotRoom);
              const slot = slots.find((s) => s.slotNumber === slotNum);
              if (slot && (!slot.user || slot.user.id === disconnectedSocketId)) {
                slot.user = null;
                broadcastRoomMicSlots(slotRoom);
                io.to(slotRoom).emit('userLeftVoice', { userId: disconnectedSocketId, username: uName, slotNumber: slotNum });
                if (currentU && currentU.room === slotRoom) {
                  emitRoomPresenceDelta(slotRoom, 'update', currentU);
                } else {
                  broadcastRoomUsers(slotRoom);
                }
                broadcastRoomsUpdate();
              }
            }
          }, micGraceMs);
          pendingMicGraceTimers.set(uLower, micTimer);
        }
      }

      if (session && !user) {
        session.lastActiveTime = Date.now();
        session.user.isSpeaking = false;
      }

      // Clean up unaccepted ringing calls or start grace timer for accepted calls on disconnect
      const pendingCall = getActiveCallForUserOrSocket(socket.id, disconnectedUser?.username);
      if (pendingCall) {
        const isCallerDc =
          pendingCall.callerSocketId === socket.id ||
          Boolean(disconnectedUser && pendingCall.callerUsername.toLowerCase() === disconnectedUser.username.toLowerCase());
        const peerSocketId = isCallerDc ? pendingCall.calleeSocketId : pendingCall.callerSocketId;
        const peerUsername = isCallerDc ? pendingCall.calleeUsername : pendingCall.callerUsername;
        const peerLive =
          users.find((u) => u.username.toLowerCase() === peerUsername.toLowerCase()) ||
          (peerSocketId ? users.find((u) => u.id === peerSocketId) : undefined) ||
          sharedClusterStore
            .getRemotePresenceUsers<ConnectedUser>()
            .find(
              (u) =>
                (typeof u.username === 'string' && u.username.toLowerCase() === peerUsername.toLowerCase()) ||
                (peerSocketId && u.id === peerSocketId)
            );
        const destPeerId = peerLive?.id || peerSocketId;

        if (!pendingCall.accepted) {
          const keepRingingViaPush = !isCallerDc && hasUserPushSubscription(pendingCall.calleeUsername);
          if (!keepRingingViaPush) {
            clearPrivateCallSession(pendingCall.callId);
            if (destPeerId && destPeerId !== socket.id) {
              io.to(destPeerId).emit('pmCallEnded', {
                callId: pendingCall.callId,
                fromId: socket.id,
                fromUsername: disconnectedUser?.username,
                reason: 'انقطع الاتصال قبل الرد على المكالمة'
              });
            }
          }
        } else if (!pendingCall.disconnectTimer) {
          const dcCallId = pendingCall.callId;
          const dcUsername =
            disconnectedUser?.username || (isCallerDc ? pendingCall.callerUsername : pendingCall.calleeUsername);
          pendingCall.disconnectTimer = setTimeout(() => {
            const activeNow = activePrivateCalls.get(dcCallId);
            if (!activeNow) return;
            const dcLiveLocal = users.find((u) => u.username.toLowerCase() === dcUsername.toLowerCase());
            const dcLiveRemote = sharedClusterStore
              .getRemotePresenceUsers<ConnectedUser>()
              .find((u) => typeof u.username === 'string' && u.username.toLowerCase() === dcUsername.toLowerCase() && u.presenceState !== 'offline');
            const dcSocketAlive = Boolean(
              (dcLiveLocal && io.sockets.sockets.get(dcLiveLocal.id)?.connected) || dcLiveRemote
            );
            if (dcSocketAlive) {
              const nextSockId = (dcLiveLocal || dcLiveRemote)!.id;
              if (isCallerDc) activeNow.callerSocketId = nextSockId;
              else activeNow.calleeSocketId = nextSockId;
              activeNow.disconnectTimer = undefined;
              void sharedClusterStore.syncClusterPrivateCall({
                callId: activeNow.callId,
                callerSocketId: activeNow.callerSocketId,
                callerUsername: activeNow.callerUsername,
                calleeSocketId: activeNow.calleeSocketId,
                calleeUsername: activeNow.calleeUsername,
                callType: activeNow.callType,
                accepted: activeNow.accepted,
                createdAt: activeNow.createdAt,
                acceptedAt: activeNow.acceptedAt
              });
              return;
            }
            clearPrivateCallSession(dcCallId);
            const peerNow =
              users.find((u) => u.username.toLowerCase() === peerUsername.toLowerCase()) ||
              (peerSocketId ? users.find((u) => u.id === peerSocketId) : undefined) ||
              sharedClusterStore
                .getRemotePresenceUsers<ConnectedUser>()
                .find(
                  (u) =>
                    (typeof u.username === 'string' && u.username.toLowerCase() === peerUsername.toLowerCase()) ||
                    (peerSocketId && u.id === peerSocketId)
                );
            if (peerNow?.id) {
              io.to(peerNow.id).emit('pmCallEnded', {
                callId: dcCallId,
                fromId: socket.id,
                fromUsername: dcUsername,
                reason: 'انقطع اتصال الطرف الآخر'
              });
            }
            const callKindLabel = activeNow.callType === 'video' ? 'فيديو' : 'صوتية';
            const secs = activeNow.acceptedAt ? Math.max(0, Math.round((Date.now() - activeNow.acceptedAt) / 1000)) : 0;
            const logText = `📞 انتهت مكالمة ${callKindLabel} خاصة (${Math.floor(secs / 60)}:${(secs % 60).toString().padStart(2, '0')})`;
            const logKeyPair = getPmPairKey(activeNow.callerUsername, activeNow.calleeUsername);
            if (!loggedCallIds.has(dcCallId)) {
              loggedCallIds.add(dcCallId);
              void sharedClusterStore.publishClusterCallLogged(dcCallId);
              const now = Date.now();
              const notice: PrivateMessage = {
                id: `call-log-${now}-${Math.random().toString(36).substring(2, 6)}`,
                fromId: activeNow.callerSocketId,
                fromUsername: activeNow.callerUsername,
                toId: activeNow.calleeSocketId,
                toUsername: activeNow.calleeUsername,
                text: logText,
                isCallNotification: true,
                time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
                timestamp: now
              };
              if (!privateChatHistory.has(logKeyPair)) privateChatHistory.set(logKeyPair, []);
              privateChatHistory.get(logKeyPair)!.push(notice);
              prunePrivateChatHistory(logKeyPair);
              savePrivateChatHistory();
              if (peerNow?.id) io.to(peerNow.id).emit('newPrivateMessage', notice);
            }
          }, 12_000);
          if (typeof pendingCall.disconnectTimer.unref === 'function') pendingCall.disconnectTimer.unref();
        }
      }

      // Clean up active live broadcast and voice fallback state if this socket disconnected
      clearVoiceFallbackForUser(socket.id, io);
      cleanupUserLiveState(socket.id);

      // Emit delta update only if speaking state changed on temporary disconnect
      if (hadSpeakingBeforeDisconnect && disconnectedUser) {
        emitPresenceDelta('update', disconnectedUser);
      }
    });
  });
}
