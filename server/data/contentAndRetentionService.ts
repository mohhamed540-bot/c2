import fs from 'fs';
import path from 'path';
import type { Socket as SocketIOSocket } from 'socket.io';
import { DEFAULT_APP_ICON } from '../../src/utils/emblemsSystem.ts';
import { computeAppIconCacheVersion, isCustomAppIconUrl } from '../../src/utils/appIconSync.ts';
import { getRaiseHandQueue, getWatchTogetherState } from '../audio/sfuAdapter.ts';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import {
  buildGlobalAppearanceSyncPayload,
  bumpWallVersion,
  emitToAuthorizedStaff,
  getRoomSettings,
  getWallMetaSnapshot,
  hasPermission,
  initializeConfigStore,
  isEphemeralPrivateEnabled,
  isEphemeralRoomsEnabled,
  isSupremeHassan,
  resolveCanonicalRoomId
} from '../config/configStore.ts';
import { dataManager } from '../data/dataAdapter.ts';
import {
  getActiveLiveRoomQuiz,
  initServerGamesEngine,
  reloadServerGamesFromStorage,
  sanitizeQuizForClient
} from '../games/serverGamesEngine.ts';
import {
  registerMediaDeleter,
  registerMediaRefCollector,
  scheduleOrphanMediaCleanup
} from '../media/orphanMediaGc.ts';
import { initWebPushService, reloadWebPushFromStorage, setDefaultPushIconResolver } from '../push/webPushService.ts';
import {
  broadcastAllRegisteredMembers,
  broadcastRecentLoginsToLobby,
  broadcastRoomUsers,
  broadcastRoomsUpdate,
  cleanupUserLiveState,
  emitPresenceDelta,
  emitRoomPresenceDelta,
  getChatRoomsWithLiveCounts,
  getPublicMicSlotsForRoom,
  getRoomStatistics,
  releaseUserMic,
  sendRoomUsersSnapshot,
  serializeLiveBroadcast
} from '../realtime/presenceAndBroadcastService.ts';
import { loadBans, loadJailed, loadMutes } from '../security/moderationAndFilterService.ts';
import {
  ensureAllFlagNumbers,
  getMemberTokenVersion,
  loadOrCreateSessionSigningSecret,
  loadPendingSocketWarnings,
  loadSessionRevocations,
  persistActiveSessions,
  rebuildAuditMapsFromMembers,
  saveMembers,
  syncAdminEnvPassword
} from '../security/sessionAndIdentityService.ts';
import {
  activeLiveBroadcasts,
  activeSessions,
  chatHistory,
  getCurrentTimeString,
  getRegisteredMember,
  getServerIo,
  invalidateConfigVersionCache,
  LEGACY_RANK_BADGES_SET,
  offlinePrivateMessages,
  pendingExpiredStoriesForArchive,
  privateChatHistory,
  regMemberLowerKeyMap,
  registeredMembers,
  revokedSessionTokens,
  roomDeletedMessagesLog,
  roomPinnedMessages,
  roomPinnedMessagesMulti,
  roomPollsMap,
  roomQuizExpiryTimers,
  serverRuntimeHooks,
  serverState,
  storiesList,
  toPublicConnectedUser,
  uidToUsernameMap,
  uploadsDir,
  usernameToSessionMap,
  users,
  WAITING_ROOM_ID,
  wallPosts
} from '../state/serverState.ts';
import { storageManager } from '../storage/storageAdapter.ts';
import type {
  ConnectedUser,
  PrivateMessage,
  RegisteredMemberInfo,
  StoryItem,
  StoredMessage,
  UserSession,
  WallPost
} from '../types.ts';
import { serverLogger as logger } from '../utils/logger.ts';
import {
  calculateEngagementStars,
  getDefaultEngagement,
  hashPassword,
  pruneExpiredMemberPerks
} from '../utils/passwordAndMediaUtils.ts';
import {
  clampRetentionNumber,
  evictOldestListBuckets,
  pruneOfflinePmQueue,
  RETENTION_HARD_CAPS
} from '../utils/retentionAndMediaPolicy.ts';
import { sanitizeText } from '../utils/textAndCssSanitizers.ts';

export function collectRoomMsgMediaUrls(msg?: StoredMessage): string[] {
  if (!msg) return [];
  const urls: string[] = [];
  if (msg.mediaUrl) urls.push(msg.mediaUrl);
  if (msg.voiceNote?.audioUrl) urls.push(msg.voiceNote.audioUrl);
  if (Array.isArray(msg.mediaAlbum)) {
    for (const item of msg.mediaAlbum) {
      const u = typeof item === 'string' ? item : item?.url;
      if (u) urls.push(u);
    }
  }
  return urls;
}

export function pruneRoomChatHistory(roomId?: string) {
  const limit = isEphemeralRoomsEnabled()
    ? 50
    : clampRetentionNumber(
        serverState.messageRetentionLimits.roomMaxMessages,
        RETENTION_HARD_CAPS.ROOM_MAX_MIN,
        RETENTION_HARD_CAPS.ROOM_MAX_LIMIT,
        200
      );
  const evictedMedia: string[] = [];
  if (roomId) {
    const roomMsgs = chatHistory.filter((m) => m.room === roomId);
    if (roomMsgs.length > limit) {
      const excess = roomMsgs.length - limit;
      const idsToRemove = new Set(roomMsgs.slice(0, excess).map((m) => m.id));
      for (let i = chatHistory.length - 1; i >= 0; i--) {
        if (idsToRemove.has(chatHistory[i].id)) {
          const [removed] = chatHistory.splice(i, 1);
          evictedMedia.push(...collectRoomMsgMediaUrls(removed));
        }
      }
    }
  } else {
    const countByRoom: Record<string, number> = {};
    const toRemove = new Set<string>();
    for (let i = chatHistory.length - 1; i >= 0; i--) {
      const r = chatHistory[i].room;
      countByRoom[r] = (countByRoom[r] || 0) + 1;
      if (countByRoom[r] > limit) {
        toRemove.add(chatHistory[i].id);
      }
    }
    if (toRemove.size > 0) {
      for (let i = chatHistory.length - 1; i >= 0; i--) {
        if (toRemove.has(chatHistory[i].id)) {
          const [removed] = chatHistory.splice(i, 1);
          evictedMedia.push(...collectRoomMsgMediaUrls(removed));
        }
      }
    }
  }
  if (evictedMedia.length > 0) {
    scheduleOrphanMediaCleanup(evictedMedia);
  }
}

export function saveHistory(opts: { skipClusterSync?: boolean } = {}) {
  if (isEphemeralRoomsEnabled()) {
    if (serverState.saveHistoryTimer) {
      clearTimeout(serverState.saveHistoryTimer);
      serverState.saveHistoryTimer = null;
    }
    return;
  }
  const skipClusterSync = Boolean(opts.skipClusterSync);
  if (serverState.saveHistoryTimer) return;
  serverState.saveHistoryTimer = setTimeout(async () => {
    serverState.saveHistoryTimer = null;
    if (isEphemeralRoomsEnabled()) return;
    try {
      await dataManager.saveChatHistory(chatHistory);
      if (!skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
        void sharedClusterStore.syncClusterRecentMessagesSnapshot(
          chatHistory.slice(-400) as unknown as Array<Record<string, unknown>>,
          400
        );
      }
    } catch (err) {
      logger.error('[Data Layer] Error saving history:', err);
    }
  }, 800);
}

export function hydrateInitialChatHistory() {
  try {
    if (!isEphemeralRoomsEnabled()) {
      const loaded = dataManager.loadChatHistorySync<StoredMessage[]>([]);
      if (Array.isArray(loaded)) {
        chatHistory.splice(0, chatHistory.length, ...loaded);
      }
    } else {
      chatHistory.splice(0, chatHistory.length);
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading chat history:', err);
    chatHistory.splice(0, chatHistory.length);
  }
}

export function recordRoomDeletedMessage(roomId: string, messageId: string, deletedAt = Date.now()) {
  if (!roomId || !messageId) return;
  const canonical = resolveCanonicalRoomId(roomId) || roomId;
  let arr = roomDeletedMessagesLog.get(canonical);
  if (!arr) {
    arr = [];
    roomDeletedMessagesLog.set(canonical, arr);
  }
  arr.push({ id: messageId, deletedAt });
  if (arr.length > 150) {
    arr.splice(0, arr.length - 150);
  }
}

export function getRoomDeletedMessageIdsSince(roomId: string, sinceTs: number): string[] {
  if (!roomId || !sinceTs || sinceTs <= 0) return [];
  const canonical = resolveCanonicalRoomId(roomId) || roomId;
  const arr = roomDeletedMessagesLog.get(canonical);
  if (!arr || arr.length === 0) return [];
  return arr.filter((entry) => entry.deletedAt > sinceTs).map((entry) => entry.id);
}

export function sanitizeRoomMessageForClient(m: StoredMessage): StoredMessage {
  if (m.badge && LEGACY_RANK_BADGES_SET.has(m.badge.trim())) {
    const { badge: _b, badgeColor: _bc, ...rest } = m;
    return rest;
  }
  return m;
}

export function buildRecentRoomHistoryPayload(
  roomId: string,
  viewer?: Pick<ConnectedUser, 'role'> | null,
  limit = 35
): { room: string; messages: StoredMessage[]; hasMore: boolean } {
  const canonical = resolveCanonicalRoomId(roomId) || roomId;
  if (!canonical || canonical === 'خارج الغرف' || canonical === WAITING_ROOM_ID) {
    return { room: canonical || roomId, messages: [], hasMore: false };
  }
  const safeLimit = Math.min(100, Math.max(10, Number(limit) || 35));
  const isAdminViewer = Boolean(viewer && (isSupremeHassan(viewer) || hasPermission(viewer.role, 'canDeleteMessage')));
  const roomCfg = getRoomSettings(canonical);
  const canSeeDeleted = isAdminViewer && Boolean(roomCfg.showDeletedNotice);
  const canonicalLower = canonical.trim().toLowerCase();
  const roomMsgs = chatHistory
    .filter(
      (m) =>
        (resolveCanonicalRoomId(m.room) === canonical || (m.room || '').trim().toLowerCase() === canonicalLower) &&
        (!m.isDeleted || canSeeDeleted)
    )
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  const sliced = roomMsgs.slice(-safeLimit).map(sanitizeRoomMessageForClient);
  return {
    room: canonical,
    messages: sliced,
    hasMore: roomMsgs.length > safeLimit
  };
}

export function emitRecentRoomHistoryToSocket(
  targetSocket: SocketIOSocket,
  roomId: string,
  viewer?: Pick<ConnectedUser, 'role'> | null,
  options?: { isRestore?: boolean; limit?: number }
) {
  const canonical = resolveCanonicalRoomId(roomId) || roomId;
  if (isEphemeralRoomsEnabled()) {
    targetSocket.emit('roomHistoryMeta', {
      room: canonical,
      hasMore: false,
      isRestore: Boolean(options?.isRestore)
    });
    targetSocket.emit('chatHistory', []);
    return;
  }
  const payload = buildRecentRoomHistoryPayload(roomId, viewer, options?.limit ?? 35);
  targetSocket.emit('roomHistoryMeta', {
    room: payload.room,
    hasMore: payload.hasMore,
    isRestore: Boolean(options?.isRestore)
  });
  targetSocket.emit('chatHistory', payload.messages);
}

export function publishRoomChatUpsert(msg: StoredMessage) {
  if (isEphemeralRoomsEnabled()) return;
  if (!msg?.room || !sharedClusterStore.getStatus().redisConnected) return;
  void sharedClusterStore.publishClusterRoomMessageEvent({
    op: 'upsert',
    room: msg.room,
    message: msg as unknown as Record<string, unknown>
  });
}

export function emitRoomContextSync(targetSocket: SocketIOSocket, roomId: string) {
  if (!targetSocket || !roomId || roomId === 'خارج الغرف') return;
  const settings = getRoomSettings(roomId);
  targetSocket.emit('roomSettingsUpdated', { room: roomId, settings });
  targetSocket.emit('pinnedTopic', settings.pinnedTopic || '');
  targetSocket.emit('roomPinnedMessageUpdated', roomPinnedMessages[roomId] ?? null);
  targetSocket.emit('roomPinnedMessagesUpdated', roomPinnedMessagesMulti[roomId] || []);
  targetSocket.emit('roomPollsUpdated', { room: roomId, polls: roomPollsMap.get(roomId) || [] });
  targetSocket.emit('raiseHandQueueUpdated', { room: roomId, queue: getRaiseHandQueue(roomId) });
  targetSocket.emit(
    'watchTogetherUpdated',
    getWatchTogetherState(roomId) || {
      room: roomId,
      videoId: '',
      title: '',
      isPlaying: false,
      positionSeconds: 0,
      updatedBy: '',
      hostUsername: '',
      hostDisplayName: '',
      updatedAt: Date.now()
    }
  );
  const activeQuiz = getActiveLiveRoomQuiz(roomId);
  if (activeQuiz) {
    targetSocket.emit('roomQuizStateUpdated', sanitizeQuizForClient(activeQuiz));
  }
  targetSocket.emit('micSlotsUpdated', getPublicMicSlotsForRoom(roomId));
  targetSocket.emit('currentLiveBroadcast', serializeLiveBroadcast(activeLiveBroadcasts.get(roomId)));
}

export function moveConnectedUserToRoom(
  target: ConnectedUser,
  targetRoomId: string,
  options?: {
    actorUsername?: string;
    announceRooms?: boolean;
    customOldRoomText?: string;
    customNewRoomText?: string;
  }
) {
  if (!target || !targetRoomId) return;
  const io = getServerIo();
  const resolvedTargetRoomId = resolveCanonicalRoomId(targetRoomId);
  if (!resolvedTargetRoomId) return;
  const oldRoom = target.room;
  if (oldRoom === resolvedTargetRoomId) return;

  if (target.micSlot !== null || target.isVoice) {
    releaseUserMic(target, oldRoom);
  }
  cleanupUserLiveState(target.id, oldRoom);

  target.room = resolvedTargetRoomId;

  for (const sess of activeSessions.values()) {
    if (sess.user && sess.user.username.toLowerCase() === target.username.toLowerCase()) {
      sess.user.room = resolvedTargetRoomId;
      sess.user.micSlot = null;
      sess.user.isVoice = false;
    }
  }
  persistActiveSessions();

  const targetSocket = io.sockets.sockets.get(target.id);
  if (targetSocket) {
    if (oldRoom && oldRoom !== 'خارج الغرف') {
      targetSocket.leave(oldRoom);
      io.to(oldRoom).emit('userTyping', {
        userId: target.id,
        username: target.username,
        room: oldRoom,
        isTyping: false,
        timestamp: Date.now()
      });
    }
    if (resolvedTargetRoomId && resolvedTargetRoomId !== 'خارج الغرف') {
      targetSocket.join(resolvedTargetRoomId);
    }
    targetSocket.emit('forceMoveRoom', { room: resolvedTargetRoomId });
    targetSocket.emit('roomJoined', { user: toPublicConnectedUser(target, { includePii: true }) });
    if (resolvedTargetRoomId === 'خارج الغرف') {
      targetSocket.emit('roomUsers', { room: 'خارج الغرف', users: [] });
      targetSocket.emit('currentLiveBroadcast', null);
      targetSocket.emit('roomHistoryMeta', { room: 'خارج الغرف', hasMore: false });
      targetSocket.emit('chatHistory', []);
    } else {
      emitRoomContextSync(targetSocket, resolvedTargetRoomId);
      emitRecentRoomHistoryToSocket(targetSocket, resolvedTargetRoomId, target);
    }
  } else {
    io.to(target.id).emit('forceMoveRoom', { room: resolvedTargetRoomId });
  }

  if (resolvedTargetRoomId && resolvedTargetRoomId !== 'خارج الغرف') {
    users
      .filter((u) => u.room === resolvedTargetRoomId && u.isVoice && u.id !== target.id)
      .forEach((speaker) => {
        io.to(speaker.id).emit('voiceNewListener', {
          id: target.id,
          username: target.username
        });
      });
  }

  const shouldAnnounce = options?.announceRooms !== false && !target.isGhost;
  if (shouldAnnounce) {
    const newRoomObj = serverState.chatRooms.find((r) => r.id === resolvedTargetRoomId);
    const newRoomTitle = newRoomObj?.name || resolvedTargetRoomId;
    const actorSuffix = options?.actorUsername ? ` بواسطة ${options.actorUsername}` : '';
    const nowTs = Date.now();
    const nowTime = getCurrentTimeString();

    if (oldRoom && oldRoom !== 'خارج الغرف') {
      const leaveTransferMsg: StoredMessage = {
        id: `move-out-${nowTs}-${Math.random().toString(36).substring(2, 6)}`,
        room: oldRoom,
        username: target.username,
        displayName: target.displayName || target.username,
        avatarUrl: target.avatarUrl,
        nameBannerUrl: target.nameBannerUrl,
        flag: target.flag,
        badge: `${newRoomTitle} | نُقل إلى`,
        badgeColor: 'text-amber-400',
        text:
          options?.customOldRoomText ||
          `تم نقل ${target.username} من هذه الغرفة إلى [${newRoomTitle}]${actorSuffix} 🚪`,
        time: nowTime,
        timestamp: nowTs
      };
      chatHistory.push(leaveTransferMsg);
      pruneRoomChatHistory(oldRoom);
      io.to(oldRoom).emit('message', leaveTransferMsg);
    }

    if (resolvedTargetRoomId && resolvedTargetRoomId !== 'خارج الغرف') {
      const enterTransferMsg: StoredMessage = {
        id: `move-in-${nowTs}-${Math.random().toString(36).substring(2, 6)}`,
        room: resolvedTargetRoomId,
        username: target.username,
        displayName: target.displayName || target.username,
        avatarUrl: target.avatarUrl,
        nameBannerUrl: target.nameBannerUrl,
        flag: target.flag,
        badge: `${newRoomTitle} | نُقل إلى`,
        badgeColor: 'text-emerald-400',
        text:
          options?.customNewRoomText ||
          `تم نقل ${target.username} إلى ${newRoomTitle}${actorSuffix} أهلاً وسهلاً 🦅`,
        time: nowTime,
        timestamp: nowTs + 1
      };
      chatHistory.push(enterTransferMsg);
      pruneRoomChatHistory(resolvedTargetRoomId);
      io.to(resolvedTargetRoomId).emit('message', enterTransferMsg);
    }

    saveHistory();
  }

  if (oldRoom && oldRoom !== 'خارج الغرف') {
    emitRoomPresenceDelta(oldRoom, 'leave', target, target.id);
  }
  if (resolvedTargetRoomId && resolvedTargetRoomId !== 'خارج الغرف') {
    if (targetSocket) {
      sendRoomUsersSnapshot(targetSocket, resolvedTargetRoomId);
    }
    emitRoomPresenceDelta(resolvedTargetRoomId, 'join', target, target.id);
  }
  emitPresenceDelta('update', target);
  broadcastRoomsUpdate();
}

export function getPmPairKey(u1: string, u2: string): string {
  return [u1.trim().toLowerCase(), u2.trim().toLowerCase()].sort().join(':::');
}

export function loadOfflinePrivateMessages() {
  if (isEphemeralPrivateEnabled()) {
    offlinePrivateMessages.clear();
    return;
  }
  try {
    const data = dataManager.loadOfflinePrivateMessagesSync<Record<string, PrivateMessage[]>>({});
    if (data && typeof data === 'object') {
      offlinePrivateMessages.clear();
      for (const [key, msgs] of Object.entries(data)) {
        if (Array.isArray(msgs) && msgs.length > 0) {
          offlinePrivateMessages.set(key.toLowerCase(), msgs);
        }
      }
      pruneOfflinePrivateMessages();
    }
  } catch (err) {
    logger.error('Error loading offline private messages:', err);
  }
}

export function pruneOfflinePrivateMessages(usernameLower?: string): boolean {
  const evictedMedia: string[] = [];
  const collectPmMedia = (pm?: PrivateMessage) => {
    if (!pm) return;
    if (pm.mediaUrl) evictedMedia.push(pm.mediaUrl);
    if (pm.voiceNote?.audioUrl) evictedMedia.push(pm.voiceNote.audioUrl);
  };
  let changed = false;
  const now = Date.now();

  if (usernameLower) {
    const key = usernameLower.trim().toLowerCase();
    const list = offlinePrivateMessages.get(key);
    if (list) {
      const { kept, removed } = pruneOfflinePmQueue(
        list,
        RETENTION_HARD_CAPS.OFFLINE_PM_PER_USER_CAP,
        RETENTION_HARD_CAPS.OFFLINE_PM_MAX_AGE_MS,
        now
      );
      if (removed.length > 0 || kept.length !== list.length) {
        changed = true;
        removed.forEach(collectPmMedia);
      }
      if (kept.length === 0) {
        offlinePrivateMessages.delete(key);
      } else if (kept.length !== list.length) {
        offlinePrivateMessages.set(key, kept);
      }
    }
  } else {
    for (const [key, list] of offlinePrivateMessages.entries()) {
      const { kept, removed } = pruneOfflinePmQueue(
        list,
        RETENTION_HARD_CAPS.OFFLINE_PM_PER_USER_CAP,
        RETENTION_HARD_CAPS.OFFLINE_PM_MAX_AGE_MS,
        now
      );
      if (removed.length > 0 || kept.length !== list.length) {
        changed = true;
        removed.forEach(collectPmMedia);
      }
      if (kept.length === 0) {
        offlinePrivateMessages.delete(key);
      } else if (kept.length !== list.length) {
        offlinePrivateMessages.set(key, kept);
      }
    }
  }

  if (offlinePrivateMessages.size > RETENTION_HARD_CAPS.OFFLINE_PM_TOTAL_USERS_CAP) {
    const evictedBuckets = evictOldestListBuckets(
      offlinePrivateMessages,
      RETENTION_HARD_CAPS.OFFLINE_PM_TOTAL_USERS_CAP
    );
    if (evictedBuckets.length > 0) {
      changed = true;
      for (const bucket of evictedBuckets) {
        bucket.messages.forEach(collectPmMedia);
      }
    }
  }

  if (evictedMedia.length > 0) {
    scheduleOrphanMediaCleanup(evictedMedia);
  }
  return changed;
}

export function saveOfflinePrivateMessages(opts: { usernameLower?: string; skipClusterSync?: boolean } = {}) {
  if (isEphemeralPrivateEnabled()) {
    if (serverState.saveOfflinePmTimer) {
      clearTimeout(serverState.saveOfflinePmTimer);
      serverState.saveOfflinePmTimer = null;
    }
    return;
  }
  if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected && opts.usernameLower) {
    const key = opts.usernameLower.trim().toLowerCase();
    const list = offlinePrivateMessages.get(key) || [];
    void sharedClusterStore.syncClusterOfflinePm(
      key,
      list as unknown as Array<Record<string, unknown>>
    );
  }
  if (serverState.saveOfflinePmTimer) clearTimeout(serverState.saveOfflinePmTimer);
  serverState.saveOfflinePmTimer = setTimeout(() => {
    serverState.saveOfflinePmTimer = null;
    if (isEphemeralPrivateEnabled()) return;
    try {
      const obj: Record<string, PrivateMessage[]> = {};
      for (const [key, msgs] of offlinePrivateMessages.entries()) {
        if (msgs && msgs.length > 0) {
          obj[key] = msgs;
        }
      }
      dataManager.saveOfflinePrivateMessages(obj);
    } catch (err) {
      logger.error('Error saving offline private messages:', err);
    }
  }, 300);
}

export function loadPrivateChatHistory() {
  if (isEphemeralPrivateEnabled()) {
    privateChatHistory.clear();
    return;
  }
  try {
    const data = dataManager.loadPrivateChatHistorySync<Record<string, PrivateMessage[]>>({});
    if (data && typeof data === 'object') {
      privateChatHistory.clear();
      for (const [pairKey, msgs] of Object.entries(data)) {
        if (Array.isArray(msgs) && msgs.length > 0) {
          privateChatHistory.set(pairKey, msgs);
        }
      }
      prunePrivateChatHistory();
    }
  } catch (err) {
    logger.error('Error loading private chat history:', err);
  }
}

export function prunePrivateChatHistory(pairKey?: string) {
  const maxRetention = isEphemeralPrivateEnabled()
    ? 30
    : Math.max(1, serverState.messageRetentionLimits.privateMaxMessages || 100);
  const evictedMedia: string[] = [];
  const collectPmMedia = (pm?: PrivateMessage) => {
    if (!pm) return;
    if (pm.mediaUrl) evictedMedia.push(pm.mediaUrl);
    if (pm.voiceNote?.audioUrl) evictedMedia.push(pm.voiceNote.audioUrl);
  };
  if (pairKey) {
    const list = privateChatHistory.get(pairKey);
    if (list) {
      if (list.length === 0) {
        privateChatHistory.delete(pairKey);
      } else if (list.length > maxRetention) {
        const excess = list.length - maxRetention;
        const removed = list.splice(0, excess);
        removed.forEach(collectPmMedia);
      }
    }
  } else {
    for (const [key, msgs] of privateChatHistory.entries()) {
      if (!Array.isArray(msgs) || msgs.length === 0) {
        privateChatHistory.delete(key);
        continue;
      }
      if (msgs.length > maxRetention) {
        const excess = msgs.length - maxRetention;
        const removed = msgs.splice(0, excess);
        removed.forEach(collectPmMedia);
      }
    }
  }

  if (privateChatHistory.size > RETENTION_HARD_CAPS.PRIVATE_CHAT_PAIRS_RAM_CAP) {
    const evictedPairs = evictOldestListBuckets(
      privateChatHistory,
      RETENTION_HARD_CAPS.PRIVATE_CHAT_PAIRS_RAM_CAP
    );
    for (const pair of evictedPairs) {
      pair.messages.forEach(collectPmMedia);
    }
  }

  if (evictedMedia.length > 0) scheduleOrphanMediaCleanup(evictedMedia);
}

export function savePrivateChatHistory() {
  if (isEphemeralPrivateEnabled()) {
    if (serverState.savePrivateChatHistoryTimer) {
      clearTimeout(serverState.savePrivateChatHistoryTimer);
      serverState.savePrivateChatHistoryTimer = null;
    }
    return;
  }
  if (serverState.savePrivateChatHistoryTimer) clearTimeout(serverState.savePrivateChatHistoryTimer);
  serverState.savePrivateChatHistoryTimer = setTimeout(() => {
    serverState.savePrivateChatHistoryTimer = null;
    if (isEphemeralPrivateEnabled()) return;
    try {
      const obj: Record<string, PrivateMessage[]> = {};
      const maxRetention = Math.max(1, serverState.messageRetentionLimits.privateMaxMessages || 100);
      for (const [pairKey, msgs] of privateChatHistory.entries()) {
        if (msgs && msgs.length > 0) {
          obj[pairKey] = msgs.slice(-maxRetention);
        }
      }
      dataManager.savePrivateChatHistory(obj);
    } catch (err) {
      logger.error('Error saving private chat history:', err);
    }
  }, 400);
}

export function sweepExpiredSelfDestructPms(emitToLiveUsers: boolean) {
  const io = getServerIo();
  const now = Date.now();
  let historyChanged = false;
  let offlineChanged = false;
  const changedOfflineRecipients = new Set<string>();
  const clusterRemotes = sharedClusterStore.getStatus().redisConnected
    ? sharedClusterStore.getRemotePresenceUsers<{ id: string; username?: string }>()
    : [];

  for (const [pairKey, list] of privateChatHistory.entries()) {
    const expiredIds: string[] = [];
    const expiredMedia: string[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m.selfDestructAt && m.selfDestructAt <= now) {
        expiredIds.push(m.id);
        if (m.mediaUrl) expiredMedia.push(m.mediaUrl);
        if (m.voiceNote?.audioUrl) expiredMedia.push(m.voiceNote.audioUrl);
        list.splice(i, 1);
        historyChanged = true;
      }
    }
    if (expiredIds.length > 0) {
      for (const mid of expiredIds) {
        void sharedClusterStore.publishClusterPrivateChatEvent({
          op: 'pmHistoryDelete',
          pairKey,
          messageId: mid
        });
      }
      if (emitToLiveUsers) {
        const parts = pairKey.split(':::');
        const notifiedIds = new Set<string>();
        users.forEach((u) => {
          if (parts.includes(u.username.toLowerCase())) {
            notifiedIds.add(u.id);
            expiredIds.forEach((mid) => io.to(u.id).emit('privateMessageDeleted', { messageId: mid }));
          }
        });
        for (const r of clusterRemotes) {
          if (r.id && !notifiedIds.has(r.id) && r.username && parts.includes(r.username.toLowerCase())) {
            notifiedIds.add(r.id);
            expiredIds.forEach((mid) => io.to(r.id).emit('privateMessageDeleted', { messageId: mid }));
          }
        }
      }
      if (expiredMedia.length > 0) scheduleOrphanMediaCleanup(expiredMedia);
    }
  }

  for (const [recipientKey, list] of offlinePrivateMessages.entries()) {
    if (!Array.isArray(list)) continue;
    const expiredMedia: string[] = [];
    let recipientChanged = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m.selfDestructAt && m.selfDestructAt <= now) {
        if (m.mediaUrl) expiredMedia.push(m.mediaUrl);
        if (m.voiceNote?.audioUrl) expiredMedia.push(m.voiceNote.audioUrl);
        list.splice(i, 1);
        offlineChanged = true;
        recipientChanged = true;
      }
    }
    if (list.length === 0) {
      offlinePrivateMessages.delete(recipientKey);
    }
    if (recipientChanged) {
      changedOfflineRecipients.add(recipientKey);
    }
    if (expiredMedia.length > 0) scheduleOrphanMediaCleanup(expiredMedia);
  }

  if (historyChanged) savePrivateChatHistory();
  if (offlineChanged) {
    saveOfflinePrivateMessages();
    for (const rk of changedOfflineRecipients) {
      void sharedClusterStore.syncClusterOfflinePm(
        rk,
        (offlinePrivateMessages.get(rk) || []) as unknown as Array<Record<string, unknown>>
      );
    }
  }
}

export function pruneWallPosts() {
  const limit = clampRetentionNumber(
    serverState.messageRetentionLimits.wallMaxPosts,
    RETENTION_HARD_CAPS.WALL_MAX_MIN,
    RETENTION_HARD_CAPS.WALL_MAX_LIMIT,
    100
  );
  if (wallPosts.length > limit) {
    const evicted = wallPosts.splice(limit);
    const evictedUrls = evicted.map((p) => p?.mediaUrl).filter((u): u is string => Boolean(u));
    if (evictedUrls.length > 0) {
      scheduleOrphanMediaCleanup(evictedUrls);
    }
    bumpWallVersion();
  }
}

export function serializeWallPostForClient(post: WallPost): WallPost {
  if (!post || !('flag' in post)) return post;
  const { flag: _omitFlag, ...rest } = post;
  return rest;
}

export function saveWallPosts() {
  pruneWallPosts();
  bumpWallVersion();
  try {
    dataManager.saveWallPosts(wallPosts);
  } catch (err) {
    logger.error('[Data Layer] Error saving wall posts:', err);
  }
}

export function loadWallPosts() {
  try {
    const data = dataManager.loadWallPostsSync<WallPost[]>([]);
    if (Array.isArray(data)) {
      const mapped = data.map((p) => {
        let ts = p.timestamp;
        if (!ts && p.id?.startsWith('post-')) {
          const parsed = Number(p.id.replace('post-', ''));
          if (parsed && !isNaN(parsed)) ts = parsed;
        }
        const { flag: _omitFlag, ...postRest } = p;
        return {
          ...postRest,
          timestamp: ts || Date.now(),
          updatedAt: p.updatedAt || ts || Date.now(),
          time: p.time && p.time !== 'الآن' ? p.time : getCurrentTimeString()
        };
      });
      wallPosts.splice(0, wallPosts.length, ...mapped);
      pruneWallPosts();
      bumpWallVersion();
      return;
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading wall posts:', err);
  }
  wallPosts.splice(0, wallPosts.length);
}

export function archiveExpiredStoriesList(expiredStories: StoryItem[]): { archivedCount: number; unarchivedUrls: string[] } {
  if (!Array.isArray(expiredStories) || expiredStories.length === 0) {
    return { archivedCount: 0, unarchivedUrls: [] };
  }
  let archivedCount = 0;
  let membersChanged = false;
  const unarchivedUrls: string[] = [];
  const now = Date.now();

  for (const story of expiredStories) {
    if (!story || !story.mediaUrl) continue;
    const regFound = story.username ? getRegisteredMember(story.username) : null;
    if (!regFound || regFound.member.role === 'guest') {
      unarchivedUrls.push(story.mediaUrl);
      continue;
    }
    const member = regFound.member;
    if (!Array.isArray(member.archivedStories)) member.archivedStories = [];
    if (!member.archivedStories.some((a) => a.id === story.id)) {
      member.archivedStories.unshift({
        id: story.id,
        title: sanitizeText(story.caption || 'خاطرة مؤرشفة').slice(0, 60) || 'خاطرة مؤرشفة',
        mediaUrl: story.mediaUrl,
        mediaType: story.mediaType === 'video' ? 'video' : 'image',
        createdAt: story.createdAt || now,
        archivedAt: now
      });
      if (member.archivedStories.length > 30) {
        const evicted = member.archivedStories.slice(30);
        member.archivedStories = member.archivedStories.slice(0, 30);
        evicted.forEach((ev) => {
          if (ev?.mediaUrl) unarchivedUrls.push(ev.mediaUrl);
        });
      }
      archivedCount++;
      membersChanged = true;
    }
  }
  if (membersChanged) {
    saveMembers();
  }
  return { archivedCount, unarchivedUrls };
}

export function getActiveStories(): StoryItem[] {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return storiesList
    .filter((s) => s.createdAt > cutoff)
    .map((s) => {
      if (!('flag' in s)) return s;
      const { flag: _omitFlag, ...rest } = s;
      return rest;
    });
}

export function saveStories() {
  try {
    dataManager.saveStories(getActiveStories());
  } catch (err) {
    logger.error('[Data Layer] Error saving stories:', err);
  }
}

export function loadStories() {
  try {
    const data = dataManager.loadStoriesSync<StoryItem[]>([]);
    if (Array.isArray(data)) {
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const expired = data.filter((s: StoryItem) => s && s.createdAt <= cutoff);
      const active = data.filter((s: StoryItem) => s && s.createdAt > cutoff);
      storiesList.splice(0, storiesList.length, ...active);
      if (expired.length > 0) {
        if (Object.keys(registeredMembers).length > 1) {
          const { unarchivedUrls } = archiveExpiredStoriesList(expired);
          if (unarchivedUrls.length > 0) {
            scheduleOrphanMediaCleanup(unarchivedUrls);
          }
          saveStories();
        } else {
          pendingExpiredStoriesForArchive.push(...expired);
        }
      }
      return;
    }
  } catch (err) {
    logger.error('[Data Layer] Error loading stories:', err);
  }
  storiesList.splice(0, storiesList.length);
}

export function clearRoomQuizExpiryTimer(roomId: string) {
  const existing = roomQuizExpiryTimers.get(roomId);
  if (existing) {
    clearTimeout(existing);
    roomQuizExpiryTimers.delete(roomId);
  }
}

export function registerAppMediaRefCollector() {
  registerMediaRefCollector({
    getAllActiveUrls: () => {
      const refs = new Set<string>();
      const add = (u?: string | null) => {
        if (typeof u === 'string' && u.trim()) refs.add(u.trim());
      };
      chatHistory.forEach((m) => {
        add(m.mediaUrl);
        add(m.voiceNote?.audioUrl);
        m.mediaAlbum?.forEach((it) => add(typeof it === 'string' ? it : it?.url));
      });
      wallPosts.forEach((p) => add(p.mediaUrl));
      storiesList.forEach((s) => add(s.mediaUrl));
      for (const list of privateChatHistory.values()) {
        list.forEach((pm) => {
          add(pm.mediaUrl);
          add(pm.voiceNote?.audioUrl);
        });
      }
      for (const list of offlinePrivateMessages.values()) {
        list.forEach((pm) => {
          add(pm.mediaUrl);
          add(pm.voiceNote?.audioUrl);
        });
      }
      Object.values(registeredMembers).forEach((m) => {
        add(m?.avatarUrl);
        add(m?.nameBannerUrl);
        add(m?.memberBg);
        add(m?.profileBg);
        add(m?.wallpaper);
        m?.giftBadges?.forEach((g) => add(g));
        m?.storyHighlights?.forEach((h) => add(h?.mediaUrl));
        m?.archivedStories?.forEach((a) => add(a?.mediaUrl));
      });
      serverState.chatRooms.forEach((r) => add(r.bannerUrl));
      add(serverState.globalAppearance.bannerUrl);
      add(serverState.globalAppearance.logoUrl);
      add(serverState.globalAppearance.wallpaper);
      serverState.membershipDesignCatalog.customBgs?.forEach((b) => add(b?.imageUrl));
      serverState.membershipDesignCatalog.customFrames?.forEach((f) => add(f?.imageUrl));
      return refs;
    }
  });

  registerMediaDeleter((url) => storageManager.deleteFile(url));
}

export function startContentAndEngagementIntervals() {
  setInterval(() => {
    const prevCount = storiesList.length;
    const now = Date.now();
    const cutoff = now - 24 * 60 * 60 * 1000;

    const expiredStories = storiesList.filter((s) => s && s.createdAt <= cutoff);
    const cleaned = getActiveStories();
    if (expiredStories.length > 0 || cleaned.length !== prevCount) {
      const { unarchivedUrls } = archiveExpiredStoriesList(expiredStories);
      unarchivedUrls.forEach((mediaUrl) => {
        if (mediaUrl.startsWith('/uploads/')) {
          const filename = path.basename(mediaUrl);
          const filePath = path.join(uploadsDir, filename);
          if (fs.existsSync(filePath)) {
            try { fs.unlinkSync(filePath); } catch {}
          }
        }
      });
      storiesList.splice(0, storiesList.length, ...cleaned);
      saveStories();
      getServerIo().emit('storiesUpdated', getActiveStories());
      if (unarchivedUrls.length > 0) {
        scheduleOrphanMediaCleanup(unarchivedUrls);
      }
    }
  }, 5 * 60 * 1000).unref?.();

  setInterval(() => {
    const io = getServerIo();
    const now = Date.now();
    let anyChanged = false;
    const affectedRooms = new Set<string>();
    for (const [uname, reg] of Object.entries(registeredMembers)) {
      const live = users.find((u) => u.username.toLowerCase() === uname.toLowerCase());
      const res = pruneExpiredMemberPerks(reg, live, now);
      if (res.changed) anyChanged = true;
      if (res.styleChanged && live) {
        io.emit('userStyleUpdated', {
          username: live.username,
          avatarFrame: live.avatarFrame,
          nameGradient: live.nameGradient
        });
        if (live.room && live.room !== 'خارج الغرف') affectedRooms.add(live.room);
      }
    }
    if (anyChanged) saveMembers();
    affectedRooms.forEach((r) => broadcastRoomUsers(r));
  }, 5 * 60 * 1000).unref?.();

  setInterval(() => {
    let hasChanges = false;
    users.forEach((u) => {
      const reg = getRegisteredMember(u.username)?.member;
      if (reg) {
        if (!reg.engagement) {
          reg.engagement = getDefaultEngagement();
        }
        reg.engagement.activeTimeMinutes += 1;
        if (u.micSlot !== null || u.isSpeaking) {
          reg.engagement.micTimeMinutes += 1;
        }
        const updated = calculateEngagementStars(reg.engagement);
        reg.engagement.starsLevel = updated.starsLevel;
        reg.engagement.progressPercent = updated.progressPercent;
        u.engagement = reg.engagement;
        hasChanges = true;
      }
    });

    if (hasChanges) {
      saveMembers();
    }
  }, 60000).unref?.();
}

export function hydrateAllCollectionsFromStorage(isRehydration = false) {
  try {
    serverState.sessionSigningSecret = loadOrCreateSessionSigningSecret();
    uidToUsernameMap.clear();
    loadSessionRevocations();
    loadPendingSocketWarnings();
    initializeConfigStore();
    loadOfflinePrivateMessages();
    loadPrivateChatHistory();
    loadWallPosts();
    loadStories();
    loadBans();
    loadJailed();
    loadMutes();
    serverRuntimeHooks.loadAutoBackupState();
    serverRuntimeHooks.scheduleAutoBackupLoop();

    setDefaultPushIconResolver(() => {
      const currentUrl = serverState.globalAppearance.appIconUrl || serverState.emblemsConfig.appIconUrl;
      if (!isCustomAppIconUrl(currentUrl)) return '/pwa-192x192.png';
      const ver = computeAppIconCacheVersion(currentUrl);
      return ver ? `/pwa-192x192.png?v=${ver}` : '/pwa-192x192.png';
    });
    initWebPushService();
    initServerGamesEngine();
    if (isRehydration) {
      reloadWebPushFromStorage();
      reloadServerGamesFromStorage();
    }
    sweepExpiredSelfDestructPms(false);

    const loadedMembers = dataManager.loadMembersSync<Record<string, RegisteredMemberInfo>>({});
    if (loadedMembers && typeof loadedMembers === 'object' && Object.keys(loadedMembers).length > 0) {
      Object.assign(registeredMembers, loadedMembers);
      for (const m of Object.values(registeredMembers)) {
        if (m && m.password && !m.password.startsWith('$2a$') && !m.password.startsWith('$2b$')) {
          m.password = hashPassword(m.password);
        }
      }
    }
    if (pendingExpiredStoriesForArchive.length > 0) {
      const toArchive = pendingExpiredStoriesForArchive.splice(0);
      archiveExpiredStoriesList(toArchive);
      saveStories();
    }

    syncAdminEnvPassword();

    const loadedSessions = dataManager.loadSessionsSync<Record<string, UserSession>>({});
    if (loadedSessions && typeof loadedSessions === 'object') {
      (Object.values(loadedSessions) as UserSession[]).forEach((sess) => {
        if (sess && sess.sessionToken && sess.user && !sess.isExplicitlyLoggedOut) {
          if (sess.user.username.toLowerCase() === 'admin') {
            sess.user.role = 'hassan';
          }
          const minVer = getMemberTokenVersion(sess.user.username);
          const sessVer = typeof sess.tokenVersion === 'number' && sess.tokenVersion >= 1 ? sess.tokenVersion : 1;
          if (sessVer >= minVer && !revokedSessionTokens.has(sess.sessionToken)) {
            activeSessions.set(sess.sessionToken, sess);
            usernameToSessionMap.set(sess.user.username.toLowerCase(), sess.sessionToken);
          }
        }
      });
    }

    if (isEphemeralRoomsEnabled()) {
      chatHistory.splice(0, chatHistory.length);
    } else {
      const historyData = dataManager.loadChatHistorySync<StoredMessage[]>([]);
      if (Array.isArray(historyData) && historyData.length > 0) {
        chatHistory.splice(0, chatHistory.length, ...historyData);
        pruneRoomChatHistory();
      }
    }
    pruneWallPosts();

    invalidateConfigVersionCache();
    regMemberLowerKeyMap.clear();

    if (isRehydration) {
      rebuildAuditMapsFromMembers();
      ensureAllFlagNumbers();
      serverRuntimeHooks.onBotRehydrate(false);
      logger.info('🔄 [Data Layer] Re-hydrated all collections from persistent/cloud storage.');
      const io = getServerIo();
      io.emit('rolesConfigUpdated', serverState.rolesConfig);
      io.emit('rolePermissionsUpdated', serverState.rolePermissions);
      io.emit('roomsUpdated', getChatRoomsWithLiveCounts());
      io.emit('roomStatsUpdated', getRoomStatistics());
      io.emit('wallMetaUpdated', getWallMetaSnapshot());
      io.emit('storiesUpdated', getActiveStories());
      io.emit('shortcutsUpdated', serverState.chatShortcuts);
      io.emit('emblemsUpdated', serverState.emblemsConfig);
      io.emit('membershipDesignCatalogUpdated', serverState.membershipDesignCatalog);
      const rehydratedAppIcon =
        serverState.globalAppearance.appIconUrl || serverState.emblemsConfig.appIconUrl || DEFAULT_APP_ICON;
      io.emit('falconAssetsUpdated', {
        falconChatBanner: serverState.emblemsConfig.falconChatBanner,
        falconAvatarIcon: serverState.emblemsConfig.falconAvatarIcon,
        appIconUrl: rehydratedAppIcon,
        appIconVersion: computeAppIconCacheVersion(rehydratedAppIcon)
      });
      io.emit('globalAppearanceUpdated', buildGlobalAppearanceSyncPayload());
      io.emit('chatQualityUpdated', serverState.chatQualitySettings);
      broadcastAllRegisteredMembers();
      emitToAuthorizedStaff('monitoredWordsUpdated', serverState.monitoredWords);
      io.emit('messageRetentionLimitsUpdated', serverState.messageRetentionLimits);
      broadcastRecentLoginsToLobby();
    }
  } catch (err) {
    logger.error('Error during hydrateAllCollectionsFromStorage:', err);
  }
}

// Register content runtime hooks
serverRuntimeHooks.getActiveStories = getActiveStories;
serverRuntimeHooks.emitRoomContextSync = emitRoomContextSync;
serverRuntimeHooks.emitRecentRoomHistoryToSocket = emitRecentRoomHistoryToSocket;
serverRuntimeHooks.pruneRoomChatHistory = pruneRoomChatHistory;
serverRuntimeHooks.saveHistory = saveHistory;
serverRuntimeHooks.publishRoomChatUpsert = publishRoomChatUpsert;
