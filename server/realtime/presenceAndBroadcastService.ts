import type { Socket as SocketIOSocket } from 'socket.io';
import type { WaitingRoomUserItem } from '../../src/types/chat.ts';
import {
  clearUserRaiseHandEverywhere,
  clearWatchTogetherHost,
  getRaiseHandQueue
} from '../audio/sfuAdapter.ts';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import {
  emitToAuthorizedStaff,
  findRoomDefinition,
  getRoleLevel,
  getRoomSettings,
  hasPermission,
  isStaffUser,
  isSupremeHassan,
  resolveCanonicalRoomId,
  saveRecentLogins,
  saveWatchTogetherStates
} from '../config/configStore.ts';
import {
  assignOrGetFlagNumber,
  broadcastActiveSessionsUpdate,
  persistActiveSessions,
  revokeUserSessionTokens,
  saveSessionRevocations
} from '../security/sessionAndIdentityService.ts';
import { clearVoiceFallbackForUser } from '../sockets/voiceMicHandlers.ts';
import {
  activeLiveBroadcasts,
  activeMicTurnTimers,
  activePrivateCalls,
  activeSessions,
  adminPanelUsers,
  chatHistory,
  computeVersionHash,
  filterAlerts,
  findSocketUser,
  fingerprintToAccountsMap,
  getCurrentTimeString,
  getRegisteredMember,
  getRegisteredMembersVersionString,
  getServerIo,
  ipToAccountsMap,
  jailedUsernames,
  lastAllUsersSigBySocket,
  lastOnlineCountBySocket,
  lastRegMembersSigBySocket,
  LEGACY_RANK_STATUS_QUOTES,
  pendingAwayTimers,
  pendingClosingTimers,
  pendingMicGraceTimers,
  pendingMicSlotsBroadcastTimers,
  pendingRoomBroadcastTimers,
  registeredMembers,
  roomMicSlots,
  serverRuntimeHooks,
  serverState,
  subscribedRegMembersSockets,
  toPublicConnectedUser,
  usernameToSessionMap,
  users,
  WAITING_ROOM_ID,
  waitingRoomAutoApproveTimers,
  watchTogetherRoomSeq
} from '../state/serverState.ts';
import type {
  ActivePrivateCallSession,
  AnnotatedSocket,
  ChatRoom,
  ConnectedUser,
  RecentLoginEntry,
  RegisteredMemberInfo,
  RoomLiveBroadcast,
  StoredMessage
} from '../types.ts';
import { buildDisconnectLeaveRoomMessage } from '../utils/disconnectLeaveMessage.ts';
import { getDefaultEngagement } from '../utils/passwordAndMediaUtils.ts';

export function isCustomStatusQuote(rawQuote?: string): boolean {
  const q = (rawQuote || '').trim();
  return Boolean(q && q !== 'عضو جديد' && q !== '..' && !LEGACY_RANK_STATUS_QUOTES.has(q));
}

export function getDefaultStatusByRole(_role?: string): string {
  return 'متواجد في شات حسان برو';
}

export function recordRecentLogin(entry: RecentLoginEntry) {
  const member = getRegisteredMember(entry.username)?.member;
  const user = users.find((u) => u.username.toLowerCase() === entry.username.toLowerCase());
  const resolvedRole = entry.role || user?.role || member?.role || 'member';
  const rawQuote = entry.statusQuote || user?.statusQuote || member?.statusQuote;
  const resolvedQuote = isCustomStatusQuote(rawQuote)
    ? rawQuote!.trim()
    : getDefaultStatusByRole(resolvedRole);

  const enrichedEntry: RecentLoginEntry = {
    ...entry,
    displayName: entry.displayName || user?.displayName || member?.displayName || entry.username,
    avatarUrl: entry.avatarUrl || entry.avatar || user?.avatarUrl || member?.avatarUrl,
    avatar: entry.avatar || entry.avatarUrl || user?.avatarUrl || member?.avatarUrl,
    nameBannerUrl: entry.nameBannerUrl || user?.nameBannerUrl || member?.nameBannerUrl,
    nameColor: entry.nameColor !== undefined ? (entry.nameColor || undefined) : (user?.nameColor || member?.nameColor || undefined),
    nameGradient: entry.nameGradient !== undefined ? (entry.nameGradient || undefined) : (user?.nameGradient || member?.nameGradient || undefined),
    statusQuote: resolvedQuote,
    statusColor: entry.statusColor !== undefined ? (entry.statusColor || undefined) : (user?.statusColor || member?.statusColor || undefined),
    flag: entry.flag || user?.flag || member?.flag || '🇾🇪',
    flagNumber: entry.flagNumber || user?.flagNumber || member?.flagNumber,
    role: resolvedRole
  };
  const updatedRecent = [
    enrichedEntry,
    ...serverState.recentLogins.filter((e) => e.username.toLowerCase() !== entry.username.toLowerCase())
  ].slice(0, 10);
  serverState.recentLogins.splice(0, serverState.recentLogins.length, ...updatedRecent);
  saveRecentLogins();
  broadcastRecentLoginsToLobby();
}

export function broadcastRecentLoginsToLobby() {
  const io = getServerIo();
  const payload = getRecentLogins();
  for (const [socketId, s] of io.sockets.sockets.entries()) {
    const u = findSocketUser(socketId);
    if (!u || !u.room || u.room === 'خارج الغرف') {
      s.emit('recentLoginsUpdated', payload);
    }
  }
}

export function getRecentLogins(): RecentLoginEntry[] {
  if (serverState.recentLogins.length > 0) {
    return serverState.recentLogins.map((e) => {
      const onlineUser = users.find((u) => u.username.toLowerCase() === e.username.toLowerCase());
      const member = getRegisteredMember(e.username)?.member;
      const resolvedRole = onlineUser?.role || member?.role || e.role || 'member';
      const rawQuote = onlineUser?.statusQuote || member?.statusQuote || e.statusQuote;
      const resolvedQuote = isCustomStatusQuote(rawQuote)
        ? rawQuote!.trim()
        : getDefaultStatusByRole(resolvedRole);
      return {
        ...e,
        displayName: onlineUser?.displayName || member?.displayName || e.displayName || e.username,
        avatarUrl: onlineUser?.avatarUrl || member?.avatarUrl || e.avatarUrl || e.avatar,
        avatar: onlineUser?.avatarUrl || member?.avatarUrl || e.avatar || e.avatarUrl,
        nameBannerUrl: onlineUser?.nameBannerUrl ?? member?.nameBannerUrl ?? e.nameBannerUrl,
        nameColor: onlineUser ? (onlineUser.nameColor || undefined) : (member?.nameColor || e.nameColor || undefined),
        nameGradient: onlineUser ? (onlineUser.nameGradient || undefined) : (member?.nameGradient || e.nameGradient || undefined),
        statusQuote: resolvedQuote,
        statusColor: onlineUser ? (onlineUser.statusColor || undefined) : (member?.statusColor || e.statusColor || undefined),
        flagNumber: onlineUser?.flagNumber || member?.flagNumber || e.flagNumber,
        role: resolvedRole
      };
    });
  }
  const entries: RecentLoginEntry[] = [];
  const sortedSessions = Array.from(activeSessions.values())
    .filter((s) => s.user && !s.isExplicitlyLoggedOut)
    .sort((a, b) => (b.lastActiveTime || 0) - (a.lastActiveTime || 0));
  for (const session of sortedSessions) {
    const member = getRegisteredMember(session.user.username)?.member;
    const resolvedRole = session.user.role || member?.role || 'member';
    const rawQuote = session.user.statusQuote || member?.statusQuote;
    const resolvedQuote = (rawQuote && rawQuote.trim() && rawQuote.trim() !== 'عضو جديد' && rawQuote.trim() !== '..')
      ? rawQuote.trim()
      : getDefaultStatusByRole(resolvedRole);
    entries.push({
      username: session.user.username,
      displayName: session.user.displayName || member?.displayName || session.user.username,
      avatarUrl: session.user.avatarUrl || member?.avatarUrl,
      avatar: session.user.avatarUrl || member?.avatarUrl,
      nameBannerUrl: session.user.nameBannerUrl || member?.nameBannerUrl,
      nameColor: session.user.nameColor || member?.nameColor || undefined,
      nameGradient: session.user.nameGradient || member?.nameGradient || undefined,
      statusQuote: resolvedQuote,
      statusColor: session.user.statusColor || member?.statusColor || undefined,
      flag: session.user.flag || '🇾🇪',
      flagNumber: session.user.flagNumber || member?.flagNumber,
      room: session.user.room || 'الغرفة العامة',
      role: resolvedRole,
      timestamp: session.user.joinedAt || session.lastActiveTime || Date.now(),
      time: getCurrentTimeString()
    });
    if (entries.length >= 10) break;
  }
  return entries;
}

export function serializeLiveBroadcast(live: RoomLiveBroadcast | undefined) {
  if (!live) return null;
  return {
    broadcasterId: live.broadcasterId,
    broadcasterUsername: live.broadcasterUsername,
    broadcasterDisplayName: live.broadcasterDisplayName || live.broadcasterUsername,
    broadcasterAvatar: live.broadcasterAvatar,
    broadcasterFlag: live.broadcasterFlag,
    room: live.room,
    title: live.title,
    startedAt: live.startedAt,
    viewersCount: live.viewers.length
  };
}

export function bumpWatchTogetherRoomSeq(roomId?: string): number {
  if (!roomId) return 0;
  const next = (watchTogetherRoomSeq.get(roomId) || 0) + 1;
  watchTogetherRoomSeq.set(roomId, next);
  return next;
}

export function cleanupWatchTogetherHost(username?: string, onlyRoom?: string) {
  if (!username) return;
  const io = getServerIo();
  const clearedRooms = clearWatchTogetherHost(username, onlyRoom);
  if (clearedRooms.length > 0) {
    saveWatchTogetherStates();
    for (const rId of clearedRooms) {
      bumpWatchTogetherRoomSeq(rId);
      void sharedClusterStore.syncClusterWatchTogether(rId, null);
      io.to(rId).emit('watchTogetherUpdated', {
        room: rId,
        videoId: '',
        title: '',
        isPlaying: false,
        positionSeconds: 0,
        updatedBy: '',
        hostUsername: '',
        hostDisplayName: '',
        updatedAt: Date.now()
      });
    }
  }
}

export function cleanupUserLiveState(socketId: string, onlyRoom?: string, usernameHint?: string) {
  const io = getServerIo();
  const resolvedUser = socketId ? users.find((u) => u.id === socketId) : undefined;
  const targetUsername = usernameHint || resolvedUser?.username;
  if (targetUsername) {
    cleanupWatchTogetherHost(targetUsername, onlyRoom);
    if (onlyRoom) {
      const prevQueue = getRaiseHandQueue(onlyRoom);
      if (prevQueue.some((e) => e.username.toLowerCase() === targetUsername.toLowerCase() || (socketId && e.userId === socketId))) {
        const nextQueue = removeRaiseHandRequestCompat(onlyRoom, targetUsername);
        io.to(onlyRoom).emit('raiseHandQueueUpdated', { room: onlyRoom, queue: nextQueue });
      }
    } else {
      const clearedRooms = clearUserRaiseHandEverywhere(targetUsername);
      clearedRooms.forEach((r) => io.to(r).emit('raiseHandQueueUpdated', { room: r, queue: getRaiseHandQueue(r) }));
    }
  }
  if (!socketId) return;
  for (const [rId, live] of Array.from(activeLiveBroadcasts.entries())) {
    if (onlyRoom && rId !== onlyRoom) continue;
    if (live.broadcasterId === socketId) {
      activeLiveBroadcasts.delete(rId);
      void sharedClusterStore.deleteClusterLiveBroadcast(rId, live.broadcasterUsername);
      io.to(rId).emit('liveBroadcastEnded', {
        room: rId,
        broadcasterUsername: live.broadcasterUsername
      });
    } else if (live.viewers.includes(socketId)) {
      live.viewers = live.viewers.filter((id) => id !== socketId);
      const prevAudioCount = Array.isArray(live.audioFallbackViewers) ? live.audioFallbackViewers.length : 0;
      const prevVideoCount = Array.isArray(live.videoFallbackViewers) ? live.videoFallbackViewers.length : 0;
      if (Array.isArray(live.audioFallbackViewers)) {
        live.audioFallbackViewers = live.audioFallbackViewers.filter((id) => id !== socketId);
      }
      if (Array.isArray(live.videoFallbackViewers)) {
        live.videoFallbackViewers = live.videoFallbackViewers.filter((id) => id !== socketId);
      }
      void sharedClusterStore.publishClusterLiveViewerEvent('viewerLeave', rId, socketId, live);
      io.to(rId).emit('liveViewerCountUpdated', {
        room: rId,
        count: live.viewers.length
      });
      if (live.broadcasterId) {
        io.to(live.broadcasterId).emit('liveViewerLeft', { viewerId: socketId });
        if (prevAudioCount > 0 && (!live.audioFallbackViewers || live.audioFallbackViewers.length === 0)) {
          io.to(live.broadcasterId).emit('disableLiveAudioFallback');
        }
        if (prevVideoCount !== (live.videoFallbackViewers?.length || 0)) {
          const vCount = live.videoFallbackViewers?.length || 0;
          io.to(live.broadcasterId).emit('liveVideoFallbackDemand', {
            room: rId,
            needed: vCount > 0,
            count: vCount
          });
        }
      }
    }
  }
}

// Re-export/wrap removeRaiseHandRequest import cleanly
import { removeRaiseHandRequest } from '../audio/sfuAdapter.ts';
function removeRaiseHandRequestCompat(room: string, username: string) {
  return removeRaiseHandRequest(room, username);
}

export function getActiveCallForUserOrSocket(socketId?: string, username?: string): ActivePrivateCallSession | undefined {
  const uLower = username?.trim().toLowerCase();
  for (const call of activePrivateCalls.values()) {
    if (socketId && (call.callerSocketId === socketId || call.calleeSocketId === socketId)) {
      return call;
    }
    if (uLower && (call.callerUsername.toLowerCase() === uLower || call.calleeUsername.toLowerCase() === uLower)) {
      return call;
    }
  }
  return undefined;
}

export function clearPrivateCallSession(callId: string, opts: { skipClusterSync?: boolean } = {}) {
  const existing = activePrivateCalls.get(callId);
  if (existing?.ringTimer) {
    clearTimeout(existing.ringTimer);
    existing.ringTimer = undefined;
  }
  if (existing?.disconnectTimer) {
    clearTimeout(existing.disconnectTimer);
    existing.disconnectTimer = undefined;
  }
  activePrivateCalls.delete(callId);
  if (!opts.skipClusterSync && existing) {
    void sharedClusterStore.deleteClusterPrivateCall(callId);
  }
  return existing;
}

export function endActivePrivateCallForUser(socketId?: string, username?: string, reason?: string) {
  const io = getServerIo();
  const existing = getActiveCallForUserOrSocket(socketId, username);
  if (!existing) return;
  clearPrivateCallSession(existing.callId);
  const uLow = username?.trim().toLowerCase();
  const isCaller = Boolean(
    (socketId && existing.callerSocketId === socketId) ||
    (uLow && existing.callerUsername.toLowerCase() === uLow)
  );
  const peerUsername = isCaller ? existing.calleeUsername : existing.callerUsername;
  const peerSocketId = isCaller ? existing.calleeSocketId : existing.callerSocketId;
  const peerUser =
    users.find((u) => u.username.toLowerCase() === peerUsername.toLowerCase()) ||
    (peerSocketId ? users.find((u) => u.id === peerSocketId) : undefined) ||
    sharedClusterStore
      .getRemotePresenceUsers<ConnectedUser>()
      .find(
        (u) =>
          (typeof u.username === 'string' && u.username.toLowerCase() === peerUsername.toLowerCase()) ||
          (peerSocketId && u.id === peerSocketId)
      );
  const destId = peerUser?.id || peerSocketId;
  if (destId && destId !== socketId) {
    io.to(destId).emit('pmCallEnded', {
      callId: existing.callId,
      fromId: socketId || (isCaller ? existing.callerSocketId : existing.calleeSocketId),
      fromUsername: isCaller ? existing.callerUsername : existing.calleeUsername,
      reason: reason || 'انتهت المكالمة الخاصة'
    });
  }
}

export function getPresenceSnapshot(): ConnectedUser[] {
  const byUsername = new Map<string, ConnectedUser>();
  for (const remoteUser of sharedClusterStore.getRemotePresenceUsers<ConnectedUser>()) {
    if (!remoteUser?.username) continue;
    const key = remoteUser.username.trim().toLowerCase();
    const existing = byUsername.get(key);
    if (!existing || (remoteUser.lastActiveTime || 0) >= (existing.lastActiveTime || 0)) {
      byUsername.set(key, remoteUser);
    }
  }
  for (const user of users) {
    const key = user.username.trim().toLowerCase();
    const existing = byUsername.get(key);
    if (!existing || (user.lastActiveTime || 0) >= (existing.lastActiveTime || 0)) {
      byUsername.set(key, user);
    }
  }
  return Array.from(byUsername.values());
}

export function scheduleClusterPresenceSync() {
  if (sharedClusterStore.getStatus().clusterMode !== 'redis') return;
  if (serverState.pendingClusterPresenceSyncTimer) return;
  serverState.pendingClusterPresenceSyncTimer = setTimeout(() => {
    serverState.pendingClusterPresenceSyncTimer = null;
    const localSnapshot = users.map((u) => toPublicConnectedUser(u, { includePii: false }) as unknown as Record<string, unknown>);
    void sharedClusterStore.syncClusterPresence(localSnapshot);
  }, 150);
  serverState.pendingClusterPresenceSyncTimer.unref?.();
}

export function serializeRegisteredMemberSummary(
  username: string,
  m: RegisteredMemberInfo,
  opts: {
    presenceByLower: Map<string, ConnectedUser>;
    viewerLevel: number;
    viewerSocketId?: string;
    recipientLower: string;
    canViewSensitivePii: boolean;
    nowTs: number;
  }
) {
  const lowerName = username.trim().toLowerCase();
  const onlineUser = opts.presenceByLower.get(lowerName);
  const isSelf = Boolean(
    (onlineUser && opts.viewerSocketId && onlineUser.id === opts.viewerSocketId) ||
    (opts.recipientLower && opts.recipientLower === lowerName)
  );
  const isGhostTarget = Boolean(onlineUser?.isGhost);
  const ghostLevel = onlineUser ? getRoleLevel(onlineUser.role) : getRoleLevel(m.role);
  const canSeeGhost = isSelf || opts.viewerLevel >= ghostLevel;
  const isVisibleOnline = Boolean(onlineUser && (!isGhostTarget || canSeeGhost));

  const presenceState: 'online' | 'away' | 'offline' =
    isVisibleOnline && onlineUser!.presenceState !== 'offline' ? (onlineUser!.presenceState || 'online') : 'offline';
  const isActuallyVisible = Boolean(isVisibleOnline && presenceState !== 'offline');
  const includePii = opts.canViewSensitivePii || isSelf;
  const allIps = includePii
    ? Array.from(new Set([
        ...(onlineUser?.ipAddress && onlineUser.ipAddress !== '192.168.1.100' ? [onlineUser.ipAddress] : []),
        ...(m.ipAddress && m.ipAddress !== '192.168.1.100' ? [m.ipAddress] : []),
        ...(Array.isArray(m.ipHistory) ? m.ipHistory.filter((ip) => ip && ip !== '192.168.1.100') : [])
      ]))
    : [];

  const primaryIp = onlineUser?.ipAddress || m.ipAddress || allIps[0] || '';
  const primaryFp = onlineUser?.deviceFingerprint || m.deviceFingerprint || '';
  const mStatus = serverRuntimeHooks.findActiveMuteMatch(username, primaryIp, primaryFp);

  return {
    username,
    displayName: onlineUser?.displayName || m.displayName || username,
    role: m.role,
    flag: m.flag,
    flagNumber: onlineUser?.flagNumber || m.flagNumber || m.flagNumbersByFlag?.[m.flag || '🇾🇪'] || assignOrGetFlagNumber(username, m.flag || '🇾🇪'),
    statusQuote: m.statusQuote || 'عضو في حسان برو',
    statusColor: onlineUser ? (onlineUser.statusColor || undefined) : (m.statusColor || undefined),
    nameColor: onlineUser ? (onlineUser.nameColor || undefined) : (m.nameColor || undefined),
    nameGradient: onlineUser ? (onlineUser.nameGradient || undefined) : (m.nameGradient || undefined),
    avatarUrl: onlineUser?.avatarUrl ?? m.avatarUrl,
    avatarFrame: onlineUser?.avatarFrame ?? m.avatarFrame ?? '',
    memberBg: onlineUser?.memberBg ?? m.memberBg ?? onlineUser?.profileBg ?? m.profileBg ?? '',
    profileBg: onlineUser?.profileBg ?? m.profileBg ?? m.memberBg ?? '',
    memberBgAspect: onlineUser?.memberBgAspect ?? m.memberBgAspect,
    likes: m.likes || 0,
    points: m.points || 0,
    honorBadge: m.honorBadge,
    nameBannerUrl: onlineUser?.nameBannerUrl || m.nameBannerUrl || '',
    giftBadges: onlineUser?.giftBadges || m.giftBadges || [],
    ...(includePii ? {
      ipAddress: primaryIp || 'غير متوفر',
      ipHistory: allIps,
      deviceInfo: onlineUser?.deviceInfo || m.deviceInfo || 'جهاز ذكي',
      deviceFingerprint: primaryFp || 'FP-DEV-DEFAULT'
    } : {
      ipHistory: [] as string[]
    }),
    isTextMuted: Boolean(onlineUser?.isTextMuted || m.isJailed || mStatus.muteText),
    isVoiceMutedByAdmin: Boolean(onlineUser?.isVoiceMutedByAdmin || m.isJailed || mStatus.muteVoice),
    isJailed: Boolean(m.isJailed || jailedUsernames.has(lowerName)),
    isPmDisabled: Boolean(onlineUser?.isPmDisabled ?? m.isPmDisabled),
    royalEntryEnabled: Boolean(onlineUser?.royalEntryEnabled ?? m.royalEntryEnabled),
    isOnline: isActuallyVisible,
    isGhost: isActuallyVisible && isGhostTarget ? true : undefined,
    presenceState,
    currentRoom: isActuallyVisible ? onlineUser!.room : 'خارج الغرف',
    lastSeen: isActuallyVisible ? opts.nowTs : (m.lastSeen || opts.nowTs - 3600000),
    engagement: m.engagement || getDefaultEngagement()
  };
}

export function getAllRegisteredMembersPayload(
  viewerLevel: number = 0,
  viewerSocketId?: string,
  viewerRole?: string,
  precomputedPresenceMap?: Map<string, ConnectedUser>,
  allowPublicGuestView: boolean = false
) {
  if (viewerLevel <= 0 && !viewerSocketId && !allowPublicGuestView) return [];
  const recipientUser = viewerSocketId ? findSocketUser(viewerSocketId) : undefined;
  const effectiveLevel = recipientUser ? getRoleLevel(recipientUser.role) : viewerLevel;
  const effectiveRole = recipientUser?.role || viewerRole || '';
  if (!recipientUser && !allowPublicGuestView && effectiveLevel <= 0) return [];

  const canViewSensitivePii = Boolean(
    recipientUser && (
      isSupremeHassan(recipientUser) ||
      (effectiveRole && (
        hasPermission(effectiveRole, 'canAccessControlPanel') ||
        hasPermission(effectiveRole, 'canRevealNicks')
      ))
    )
  );

  let presenceByLower = precomputedPresenceMap;
  if (!presenceByLower) {
    presenceByLower = new Map<string, ConnectedUser>();
    for (const u of getPresenceSnapshot()) {
      presenceByLower.set(u.username.trim().toLowerCase(), u);
    }
  }

  const recipientLower = recipientUser ? recipientUser.username.trim().toLowerCase() : '';
  const nowTs = Date.now();
  const entries = Object.entries(registeredMembers);
  const result = new Array(entries.length);

  for (let i = 0; i < entries.length; i++) {
    const [username, m] = entries[i];
    result[i] = serializeRegisteredMemberSummary(username, m, {
      presenceByLower,
      viewerLevel: effectiveLevel,
      viewerSocketId,
      recipientLower,
      canViewSensitivePii,
      nowTs
    });
  }
  return result;
}

function executeBroadcastAllRegisteredMembers() {
  if (subscribedRegMembersSockets.size === 0) return;
  const io = getServerIo();

  const allPresence = getPresenceSnapshot();
  const presenceMap = new Map<string, ConnectedUser>();
  for (const u of allPresence) {
    presenceMap.set(u.username.trim().toLowerCase(), u);
  }
  const socketToUser = new Map<string, ConnectedUser>();
  for (const u of users) socketToUser.set(u.id, u);
  for (const [sid, au] of adminPanelUsers.entries()) socketToUser.set(sid, au);

  const sharedPublicMembers = getAllRegisteredMembersPayload(10, undefined, 'member', presenceMap, true);
  const sharedStaffMembers = getAllRegisteredMembersPayload(100, undefined, 'admin', presenceMap);
  const sharedPublicSig = computeVersionHash(sharedPublicMembers);
  const sharedStaffSig = computeVersionHash(sharedStaffMembers);
  const baseVersion = getRegisteredMembersVersionString();

  for (const socketId of Array.from(subscribedRegMembersSockets)) {
    const s = io.sockets.sockets.get(socketId);
    if (!s) {
      subscribedRegMembersSockets.delete(socketId);
      continue;
    }
    const recipient = socketToUser.get(socketId);
    if (!recipient) {
      if (lastRegMembersSigBySocket.get(s) !== sharedPublicSig) {
        lastRegMembersSigBySocket.set(s, sharedPublicSig);
        s.emit('allRegisteredMembers', sharedPublicMembers);
        s.emit('registeredMembersMeta', { version: `${baseVersion}:pub`, count: sharedPublicMembers.length });
      }
      continue;
    }
    const viewerLevel = getRoleLevel(recipient.role);
    const canSeeStaffPii = Boolean(
      isSupremeHassan(recipient) ||
      hasPermission(recipient.role, 'canAccessControlPanel') ||
      hasPermission(recipient.role, 'canRevealNicks')
    );
    const versionTag = `${baseVersion}:${canSeeStaffPii ? 'staff' : 'pub'}`;
    const hasGhostVisible = Boolean(recipient.isGhost && presenceMap.get(recipient.username.trim().toLowerCase())?.id === socketId);
    if (hasGhostVisible) {
      const customPayload = getAllRegisteredMembersPayload(viewerLevel, socketId, recipient.role, presenceMap);
      const customSig = computeVersionHash(customPayload);
      if (lastRegMembersSigBySocket.get(s) !== customSig) {
        lastRegMembersSigBySocket.set(s, customSig);
        s.emit('allRegisteredMembers', customPayload);
        s.emit('registeredMembersMeta', { version: versionTag, count: customPayload.length });
      }
    } else {
      const sig = canSeeStaffPii ? sharedStaffSig : sharedPublicSig;
      if (lastRegMembersSigBySocket.get(s) !== sig) {
        lastRegMembersSigBySocket.set(s, sig);
        const payloadToSend = canSeeStaffPii ? sharedStaffMembers : sharedPublicMembers;
        s.emit('allRegisteredMembers', payloadToSend);
        s.emit('registeredMembersMeta', { version: versionTag, count: payloadToSend.length });
      }
    }
  }
}

export function broadcastAllRegisteredMembers() {
  const delayMs = Math.max(0, Math.min(300, serverState.chatQualitySettings.broadcastThrottleMs || 0));
  if (delayMs === 0) {
    executeBroadcastAllRegisteredMembers();
    return;
  }
  if (serverState.pendingRegMembersTimer) return;
  serverState.pendingRegMembersTimer = setTimeout(() => {
    serverState.pendingRegMembersTimer = null;
    executeBroadcastAllRegisteredMembers();
  }, delayMs);
}

export function emitRegisteredMemberDelta(
  type: 'upsert' | 'delete',
  targetUsername: string,
  opts?: { previousUsername?: string }
) {
  const cleanTarget = String(targetUsername || '').trim();
  if (!cleanTarget) return;
  const io = getServerIo();
  const totalCount = Object.keys(registeredMembers).length;
  const baseVersion = getRegisteredMembersVersionString();

  if (subscribedRegMembersSockets.size === 0) return;

  if (type === 'delete') {
    for (const socketId of Array.from(subscribedRegMembersSockets)) {
      const s = io.sockets.sockets.get(socketId);
      if (!s) {
        subscribedRegMembersSockets.delete(socketId);
        continue;
      }
      lastRegMembersSigBySocket.delete(s);
      s.emit('registeredMemberDelta', {
        type: 'delete',
        username: cleanTarget,
        ...(opts?.previousUsername ? { previousUsername: opts.previousUsername } : {}),
        count: totalCount
      });
    }
    return;
  }

  const regFound = getRegisteredMember(cleanTarget);
  if (!regFound) {
    emitRegisteredMemberDelta('delete', cleanTarget, opts);
    return;
  }

  const targetKey = regFound.key;
  const targetMember = regFound.member;
  const targetLower = targetKey.trim().toLowerCase();
  const presenceMap = new Map<string, ConnectedUser>();
  for (const u of getPresenceSnapshot()) {
    presenceMap.set(u.username.trim().toLowerCase(), u);
  }
  const nowTs = Date.now();
  const socketToUser = new Map<string, ConnectedUser>();
  for (const u of users) socketToUser.set(u.id, u);
  for (const [sid, au] of adminPanelUsers.entries()) socketToUser.set(sid, au);

  const sharedPublicEntry = serializeRegisteredMemberSummary(targetKey, targetMember, {
    presenceByLower: presenceMap,
    viewerLevel: 10,
    recipientLower: '',
    canViewSensitivePii: false,
    nowTs
  });
  const sharedStaffEntry = serializeRegisteredMemberSummary(targetKey, targetMember, {
    presenceByLower: presenceMap,
    viewerLevel: 100,
    recipientLower: '',
    canViewSensitivePii: true,
    nowTs
  });

  for (const socketId of Array.from(subscribedRegMembersSockets)) {
    const s = io.sockets.sockets.get(socketId);
    if (!s) {
      subscribedRegMembersSockets.delete(socketId);
      continue;
    }
    lastRegMembersSigBySocket.delete(s);
    const recipient = socketToUser.get(socketId);
    if (!recipient) {
      s.emit('registeredMemberDelta', {
        type: 'upsert',
        member: sharedPublicEntry,
        ...(opts?.previousUsername ? { previousUsername: opts.previousUsername } : {}),
        count: totalCount
      });
      s.emit('registeredMembersMeta', { version: `${baseVersion}:pub`, count: totalCount });
      continue;
    }
    const canSeeStaffPii = Boolean(
      isSupremeHassan(recipient) ||
      hasPermission(recipient.role, 'canAccessControlPanel') ||
      hasPermission(recipient.role, 'canRevealNicks')
    );
    const viewerLevel = getRoleLevel(recipient.role);
    const recipientLower = recipient.username.trim().toLowerCase();
    const isSelfTarget = recipientLower === targetLower;
    const memberPayload = isSelfTarget
      ? serializeRegisteredMemberSummary(targetKey, targetMember, {
          presenceByLower: presenceMap,
          viewerLevel,
          viewerSocketId: socketId,
          recipientLower,
          canViewSensitivePii: canSeeStaffPii,
          nowTs
        })
      : canSeeStaffPii
        ? sharedStaffEntry
        : sharedPublicEntry;

    s.emit('registeredMemberDelta', {
      type: 'upsert',
      member: memberPayload,
      ...(opts?.previousUsername ? { previousUsername: opts.previousUsername } : {}),
      count: totalCount
    });
    s.emit('registeredMembersMeta', {
      version: `${baseVersion}:${canSeeStaffPii ? 'staff' : 'pub'}`,
      count: totalCount
    });
  }
}

export function sendRoomUsersSnapshot(targetSocket: SocketIOSocket, room: string) {
  if (!targetSocket || !room) return;
  const socketId = targetSocket.id;
  const roomUsersList = users.filter((u) => u.room === room && (u.presenceState !== 'offline' || u.isSuspendedReconnect || u.isBot));
  const recipient = roomUsersList.find((u) => u.id === socketId) || findSocketUser(socketId);
  const viewerLevel = recipient ? getRoleLevel(recipient.role) : 0;
  const viewerIsStaff = Boolean(recipient && isStaffUser(recipient));
  const filtered = roomUsersList
    .filter((u) => {
      if (!u.isGhost) return true;
      if (u.id === socketId) return true;
      return viewerLevel >= getRoleLevel(u.role);
    })
    .map((u) => toPublicConnectedUser(u, { includePii: viewerIsStaff || u.id === socketId }));
  targetSocket.emit('roomUsers', {
    room,
    users: filtered
  });
}

export function emitRoomPresenceDelta(
  room: string,
  type: 'join' | 'leave' | 'update',
  targetUser: ConnectedUser,
  excludeSocketId?: string
) {
  if (!room || room === 'خارج الغرف' || room === WAITING_ROOM_ID || !targetUser || !targetUser.username) return;
  const io = getServerIo();
  const socketsInRoom = io.sockets.adapter.rooms.get(room);
  if (!socketsInRoom) return;
  const targetGhostLevel = getRoleLevel(targetUser.role);
  for (const socketId of socketsInRoom) {
    if (excludeSocketId && socketId === excludeSocketId) continue;
    const s = io.sockets.sockets.get(socketId);
    if (!s) continue;
    const recipient = users.find((u) => u.id === socketId) || findSocketUser(socketId);
    const viewerLevel = recipient ? getRoleLevel(recipient.role) : 0;
    const viewerIsStaff = Boolean(recipient && isStaffUser(recipient));
    if (targetUser.isGhost && targetUser.id !== socketId && viewerLevel < targetGhostLevel) {
      continue;
    }
    s.emit('roomPresenceDelta', {
      room,
      type,
      user: toPublicConnectedUser(targetUser, { includePii: viewerIsStaff || targetUser.id === socketId })
    });
  }
}

function executeBroadcastRoomUsers(room: string) {
  if (!room) return;
  const io = getServerIo();
  const roomUsersList = users.filter((u) => u.room === room && (u.presenceState !== 'offline' || u.isSuspendedReconnect || u.isBot));
  const socketsInRoom = io.sockets.adapter.rooms.get(room);
  if (!socketsInRoom) return;

  const roomUserById = new Map<string, ConnectedUser>();
  for (const u of roomUsersList) {
    roomUserById.set(u.id, u);
  }

  for (const socketId of socketsInRoom) {
    const s = io.sockets.sockets.get(socketId);
    if (!s) continue;
    const recipient = roomUserById.get(socketId) || findSocketUser(socketId);
    const viewerLevel = recipient ? getRoleLevel(recipient.role) : 0;
    const viewerIsStaff = Boolean(recipient && isStaffUser(recipient));
    const filtered = roomUsersList
      .filter((u) => {
        if (!u.isGhost) return true;
        if (u.id === socketId) return true;
        const targetGhostLevel = getRoleLevel(u.role);
        return viewerLevel >= targetGhostLevel;
      })
      .map((u) => toPublicConnectedUser(u, { includePii: viewerIsStaff || u.id === socketId }));
    s.emit('roomUsers', {
      room,
      users: filtered
    });
  }
}

export function broadcastRoomUsers(room: string) {
  if (!room) return;
  const delayMs = Math.max(0, Math.min(300, serverState.chatQualitySettings.broadcastThrottleMs || 0));
  if (delayMs === 0) {
    executeBroadcastRoomUsers(room);
    return;
  }
  if (pendingRoomBroadcastTimers.has(room)) return;
  const timer = setTimeout(() => {
    pendingRoomBroadcastTimers.delete(room);
    executeBroadcastRoomUsers(room);
  }, delayMs);
  pendingRoomBroadcastTimers.set(room, timer);
}

function executeBroadcastAllUsers() {
  const io = getServerIo();
  scheduleClusterPresenceSync();
  const allPresence = getPresenceSnapshot();
  const socketToUser = new Map<string, ConnectedUser>();
  for (const u of users) socketToUser.set(u.id, u);
  for (const [sid, au] of adminPanelUsers.entries()) socketToUser.set(sid, au);

  for (const [socketId, s] of io.sockets.sockets.entries()) {
    const recipient = socketToUser.get(socketId);
    const viewerLevel = recipient ? getRoleLevel(recipient.role) : 0;
    const viewerIsStaff = Boolean(recipient && isStaffUser(recipient));
    const filtered = allPresence
      .filter((u) => {
        if (u.isInWaitingRoom && u.id !== socketId && !viewerIsStaff) return false;
        if (!u.isGhost) return true;
        if (u.id === socketId) return true;
        const targetGhostLevel = getRoleLevel(u.role);
        return viewerLevel >= targetGhostLevel;
      })
      .map((u) => toPublicConnectedUser(u, { includePii: viewerIsStaff || u.id === socketId }));

    const allUsersSig = computeVersionHash(filtered);
    if (lastAllUsersSigBySocket.get(s) !== allUsersSig) {
      lastAllUsersSigBySocket.set(s, allUsersSig);
      s.emit('allUsers', filtered);
    }

    const onlineCount = filtered.filter((u) => u.presenceState !== 'offline').length;
    if (lastOnlineCountBySocket.get(s) !== onlineCount) {
      lastOnlineCountBySocket.set(s, onlineCount);
      s.emit('onlineCountUpdated', onlineCount);
    }
  }
}

export function broadcastAllUsers() {
  const delayMs = Math.max(0, Math.min(300, serverState.chatQualitySettings.broadcastThrottleMs || 0));
  if (delayMs === 0) {
    executeBroadcastAllUsers();
    return;
  }
  if (serverState.pendingAllUsersTimer) return;
  serverState.pendingAllUsersTimer = setTimeout(() => {
    serverState.pendingAllUsersTimer = null;
    executeBroadcastAllUsers();
  }, delayMs);
}

export function emitPresenceDelta(type: 'join' | 'leave' | 'update', targetUser: ConnectedUser) {
  if (!targetUser || !targetUser.username) return;
  const io = getServerIo();
  scheduleClusterPresenceSync();
  const socketToUser = new Map<string, ConnectedUser>();
  for (const u of users) socketToUser.set(u.id, u);
  for (const [sid, au] of adminPanelUsers.entries()) socketToUser.set(sid, au);

  const allPresence = getPresenceSnapshot();
  const targetLevel = getRoleLevel(targetUser.role);
  for (const [socketId, s] of io.sockets.sockets.entries()) {
    const recipient = socketToUser.get(socketId);
    const viewerLevel = recipient ? getRoleLevel(recipient.role) : 0;
    const viewerIsStaff = Boolean(recipient && isStaffUser(recipient));
    if (targetUser.isInWaitingRoom && type !== 'leave' && targetUser.id !== socketId && !viewerIsStaff) {
      continue;
    }
    if (targetUser.isGhost && targetUser.id !== socketId && viewerLevel < targetLevel) {
      continue;
    }
    s.emit('presenceDelta', {
      type,
      user: toPublicConnectedUser(targetUser, { includePii: viewerIsStaff || targetUser.id === socketId })
    });
    const visibleOnlineCount = allPresence.filter((u) => {
      if (u.presenceState === 'offline') return false;
      if (u.isInWaitingRoom && u.id !== socketId && !viewerIsStaff) return false;
      if (!u.isGhost || u.id === socketId) return true;
      return viewerLevel >= getRoleLevel(u.role);
    }).length;
    if (lastOnlineCountBySocket.get(s) !== visibleOnlineCount) {
      lastOnlineCountBySocket.set(s, visibleOnlineCount);
      s.emit('onlineCountUpdated', visibleOnlineCount);
    }
  }
}

export function countActiveRoomOccupants(
  roomDefOrId: Pick<ChatRoom, 'id' | 'name'> | string,
  excludeUsernameLower?: string
): number {
  const idLower = (typeof roomDefOrId === 'string' ? roomDefOrId : roomDefOrId.id).trim().toLowerCase();
  const nameLower = typeof roomDefOrId === 'string' ? '' : roomDefOrId.name.trim().toLowerCase();
  if (!idLower || idLower === 'خارج الغرف') return 0;
  let total = 0;
  for (const u of users) {
    if (u.presenceState === 'offline' && !u.isSuspendedReconnect) continue;
    if (excludeUsernameLower && u.username.trim().toLowerCase() === excludeUsernameLower) continue;
    const uRoom = (u.room || '').trim().toLowerCase();
    if (uRoom === idLower || (nameLower && uRoom === nameLower)) {
      total += 1;
    }
  }
  return total;
}

export function getRoomStatistics() {
  let total = 0;
  const usersByRoom = new Map<string, ConnectedUser[]>();
  for (const u of users) {
    if (u.presenceState === 'offline' && !u.isSuspendedReconnect && !u.isBot) continue;
    total += 1;
    const key = u.room.trim().toLowerCase();
    let list = usersByRoom.get(key);
    if (!list) {
      list = [];
      usersByRoom.set(key, list);
    }
    list.push(u);
  }
  return serverState.chatRooms.map((r) => {
    const roomUsers = usersByRoom.get(r.id.trim().toLowerCase()) || [];
    const count = roomUsers.length;
    const percentage = total > 0 ? Math.round((count / total) * 100) : (total === 0 && r.id === 'الغرفة العامة' ? 100 : 0);
    let voiceCount = 0;
    for (const u of roomUsers) {
      if (u.micSlot !== null) voiceCount += 1;
    }
    return {
      id: r.id,
      roomId: r.id,
      name: r.name,
      roomName: r.name,
      desc: r.desc,
      isPasswordProtected: r.isPasswordProtected,
      voiceLimit: r.voiceLimit,
      ...(r.maxMembers && r.maxMembers > 0 ? { maxMembers: r.maxMembers } : {}),
      count,
      percentage,
      voiceCount,
      users: roomUsers.map((u) => ({
        id: u.id,
        username: u.username,
        role: u.role,
        flag: u.flag,
        avatarUrl: u.avatarUrl,
        isVoice: u.isVoice,
        micSlot: u.micSlot
      }))
    };
  });
}

export function getMicSlotsForRoom(room: string) {
  if (!roomMicSlots[room]) {
    roomMicSlots[room] = [1, 2, 3, 4, 5].map((slotNumber) => ({
      slotNumber,
      user: null
    }));
  }
  return roomMicSlots[room];
}

export function getPublicMicSlotsForRoom(room: string) {
  return getMicSlotsForRoom(room).map((slot) => {
    if (!slot.user) return { slotNumber: slot.slotNumber, user: null };
    const liveUser = users.find(
      (u) => u.id === slot.user!.id || u.username.toLowerCase() === slot.user!.username.toLowerCase()
    );
    return {
      slotNumber: slot.slotNumber,
      user: toPublicConnectedUser(liveUser || slot.user)
    };
  });
}

export function broadcastRoomMicSlots(room: string, opts: { skipClusterSync?: boolean } = {}) {
  if (!room || room === 'خارج الغرف') return;
  const io = getServerIo();
  const publicSlots = getPublicMicSlotsForRoom(room);
  if (!opts.skipClusterSync && sharedClusterStore.getStatus().redisConnected) {
    void sharedClusterStore.syncClusterVoiceSlots(
      room,
      publicSlots.map((slot) => ({
        slotNumber: slot.slotNumber,
        user: slot.user ? (slot.user as unknown as Record<string, unknown>) : null
      }))
    );
  }
  const delayMs = Math.max(0, Math.min(300, serverState.chatQualitySettings.broadcastThrottleMs || 0));
  if (delayMs === 0) {
    io.to(room).emit('micSlotsUpdated', publicSlots);
    return;
  }
  if (pendingMicSlotsBroadcastTimers.has(room)) return;
  const timer = setTimeout(() => {
    pendingMicSlotsBroadcastTimers.delete(room);
    io.to(room).emit('micSlotsUpdated', getPublicMicSlotsForRoom(room));
  }, delayMs);
  pendingMicSlotsBroadcastTimers.set(room, timer);
}

export function clearMicTurnTimer(username: string, roomId?: string) {
  const key = username.trim().toLowerCase();
  const entry = activeMicTurnTimers.get(key);
  if (!entry) return;
  const io = getServerIo();
  clearTimeout(entry.timer);
  if (entry.warnTimer) clearTimeout(entry.warnTimer);
  activeMicTurnTimers.delete(key);
  const targetRoom = roomId || entry.room;
  if (targetRoom && targetRoom !== 'خارج الغرف') {
    io.to(targetRoom).emit('micTurnTimerUpdated', {
      room: targetRoom,
      slotNumber: entry.slotNumber,
      username: entry.username,
      endsAt: null,
      totalSeconds: 0
    });
  }
}

export function releaseUserMic(user: ConnectedUser, roomId?: string): number | null {
  const io = getServerIo();
  const targetRoom = roomId || user.room;
  const hadVoice = user.micSlot !== null || user.isVoice;
  let releasedNumber: number | null = user.micSlot;

  clearMicTurnTimer(user.username, targetRoom);

  if (targetRoom) {
    const slots = getMicSlotsForRoom(targetRoom);
    slots.forEach((s) => {
      if (
        s.user &&
        (s.user.id === user.id ||
          s.user.username.toLowerCase() === user.username.toLowerCase() ||
          (user.micSlot !== null && s.slotNumber === user.micSlot))
      ) {
        if (releasedNumber === null) releasedNumber = s.slotNumber;
        s.user = null;
      }
    });
    if (hadVoice && targetRoom !== 'خارج الغرف') {
      broadcastRoomMicSlots(targetRoom);
      io.to(targetRoom).emit('userLeftVoice', { userId: user.id, username: user.username });
    }
  }

  user.micSlot = null;
  user.isVoice = false;
  user.isSpeaking = false;
  user.isSharingMusic = false;
  user.isMuted = Boolean(user.isTextMuted || user.isVoiceMutedByAdmin);

  for (const sess of activeSessions.values()) {
    if (sess.user && sess.user.username.toLowerCase() === user.username.toLowerCase()) {
      sess.user.micSlot = null;
      sess.user.isVoice = false;
      sess.user.isSpeaking = false;
      sess.user.isSharingMusic = false;
      sess.user.isMuted = user.isMuted;
    }
  }

  if (hadVoice) {
    clearVoiceFallbackForUser(user.id, io);
    broadcastRoomsUpdate();
    emitPresenceDelta('update', user);
  }
  return releasedNumber;
}

export function getActiveVoiceCountForRoom(roomId: string): number {
  const slots = roomMicSlots[roomId];
  if (slots && Array.isArray(slots)) {
    let c = 0;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && slots[i].user) c++;
    }
    return c;
  }
  const lowerRoom = roomId.trim().toLowerCase();
  let count = 0;
  for (const u of users) {
    if (u.presenceState === 'offline' && !u.isSuspendedReconnect && !u.isBot) continue;
    if ((u.room.trim().toLowerCase() === lowerRoom || u.room === roomId) && u.micSlot !== null && u.micSlot !== undefined) {
      count++;
    }
  }
  return count;
}

export function getChatRoomsWithLiveCounts(): ChatRoom[] {
  return serverState.chatRooms.map((r) => {
    const { password: _omittedPassword, ...safeRoom } = r;
    return {
      ...safeRoom,
      activeVoiceCount: getActiveVoiceCountForRoom(r.id)
    };
  });
}

function executeBroadcastRoomsUpdate() {
  const io = getServerIo();
  io.emit('roomsUpdated', getChatRoomsWithLiveCounts());
  io.emit('roomStatsUpdated', getRoomStatistics());
}

export function broadcastRoomsUpdate() {
  const delayMs = Math.max(0, Math.min(300, serverState.chatQualitySettings.broadcastThrottleMs || 0));
  if (delayMs === 0) {
    executeBroadcastRoomsUpdate();
    return;
  }
  if (serverState.pendingRoomsUpdateTimer) return;
  serverState.pendingRoomsUpdateTimer = setTimeout(() => {
    serverState.pendingRoomsUpdateTimer = null;
    executeBroadcastRoomsUpdate();
  }, delayMs);
}

export function clearWaitingRoomTimer(username?: string) {
  if (!username) return;
  const key = username.trim().toLowerCase();
  const existing = waitingRoomAutoApproveTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    waitingRoomAutoApproveTimers.delete(key);
  }
}

export function getWaitingRoomUsersPayload(): WaitingRoomUserItem[] {
  return users
    .filter((u) => Boolean(u.isInWaitingRoom))
    .sort((a, b) => (a.waitingRoomEnteredAt || a.joinedAt || 0) - (b.waitingRoomEnteredAt || b.joinedAt || 0))
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName || u.username,
      role: u.role,
      flag: u.flag || '🇾🇪',
      ipAddress: u.ipAddress,
      deviceInfo: u.deviceInfo,
      deviceFingerprint: u.deviceFingerprint,
      targetRoom: u.waitingRoomTargetRoom || 'الغرفة العامة',
      reason: u.waitingRoomReason || 'قيد المراجعة الإدارية',
      enteredAt: u.waitingRoomEnteredAt || u.joinedAt || Date.now()
    }));
}

export function broadcastWaitingRoomToStaff() {
  emitToAuthorizedStaff('waitingRoomUpdated', getWaitingRoomUsersPayload(), 'canManageWaitingRoom');
}

export function evaluateWaitingRoomEntry(opts: {
  username: string;
  role: string;
  loginType: 'member' | 'register' | 'visitor';
  isUserJailed: boolean;
  isRoomSwitchOnly: boolean;
  clientIp: string;
  incomingFp?: string;
}): { required: boolean; reason: string } {
  if (opts.isUserJailed || opts.isRoomSwitchOnly) {
    return { required: false, reason: '' };
  }
  if (
    isSupremeHassan(opts.role) ||
    opts.role === 'admin' ||
    opts.role === 'super' ||
    getRoleLevel(opts.role) >= 75 ||
    hasPermission(opts.role, 'canManageWaitingRoom') ||
    hasPermission(opts.role, 'canAccessControlPanel')
  ) {
    return { required: false, reason: '' };
  }

  const mode = serverState.serverSecurity.waitingRoomMode || 'off';
  if (mode === 'off') {
    return { required: false, reason: '' };
  }
  if (mode === 'all_new') {
    return { required: true, reason: 'وضع المراجعة المسبقة لجميع الوافدين الجدد' };
  }
  if (mode === 'guests_only') {
    if (opts.loginType === 'visitor' || opts.role === 'guest') {
      return { required: true, reason: 'بانتظار موافقة الإدارة على دخول الزوار' };
    }
    return { required: false, reason: '' };
  }
  if (mode === 'suspicious_only') {
    const reasons: string[] = [];
    if (!opts.incomingFp || opts.incomingFp === 'FP-DEV-STANDARD') {
      reasons.push('جهاز بدون بصمة موثقة');
    }
    const ipCount = ipToAccountsMap.get(opts.clientIp)?.size || 0;
    if (ipCount >= 3) {
      reasons.push(`تعدد الحسابات على نفس الشبكة (${ipCount})`);
    }
    if (opts.incomingFp) {
      const fpCount = fingerprintToAccountsMap.get(opts.incomingFp)?.size || 0;
      if (fpCount >= 3) {
        reasons.push(`تعدد الحسابات على نفس الجهاز (${fpCount})`);
      }
    }
    const lowerName = opts.username.trim().toLowerCase();
    const oneHourAgo = Date.now() - 3600_000;
    if (filterAlerts.some((a) => a.timestamp >= oneHourAgo && a.username.toLowerCase() === lowerName)) {
      reasons.push('مخالفة فلتر حديثة');
    }
    if (reasons.length > 0) {
      return { required: true, reason: `فحص أمني: ${reasons.join(' • ')}` };
    }
  }
  return { required: false, reason: '' };
}

export function approveUserFromWaitingRoom(targetUsername: string, approvedBy: string, overrideRoom?: string): boolean {
  const io = getServerIo();
  const cleanName = (targetUsername || '').trim().toLowerCase();
  if (!cleanName) return false;
  const target = users.find((u) => u.username.toLowerCase() === cleanName && u.isInWaitingRoom);
  if (!target) return false;

  clearWaitingRoomTimer(target.username);
  const desiredRoom = overrideRoom || target.waitingRoomTargetRoom || 'الغرفة العامة';
  let resolvedRoom = resolveCanonicalRoomId(desiredRoom) || 'الغرفة العامة';
  const canBypassCap =
    isSupremeHassan(target) ||
    target.role === 'admin' ||
    getRoleLevel(target.role) >= getRoleLevel('admin') ||
    (resolvedRoom === 'سجن حسان برو' && Boolean(target.isJailed));

  let capacityNotice: string | null = null;
  if (!canBypassCap) {
    const capDef = findRoomDefinition(resolvedRoom);
    const capMax = Number(capDef?.maxMembers || 0);
    if (capDef && capMax > 0) {
      const occ = countActiveRoomOccupants(capDef, cleanName);
      if (occ >= capMax) {
        const generalDef = findRoomDefinition('الغرفة العامة');
        const generalMax = Number(generalDef?.maxMembers || 0);
        const generalHasSpace =
          capDef.id !== 'الغرفة العامة' &&
          (!generalDef || generalMax <= 0 || countActiveRoomOccupants(generalDef, cleanName) < generalMax);
        if (generalHasSpace) {
          resolvedRoom = 'الغرفة العامة';
          capacityNotice = `⚠️ غرفة [${capDef.name}] ممتلئة حالياً (${occ}/${capMax} عضو)، تم نقلك تلقائياً إلى الغرفة العامة.`;
        } else {
          resolvedRoom = 'خارج الغرف';
          capacityNotice = `⚠️ غرفة [${capDef.name}] ممتلئة حالياً (${occ}/${capMax} عضو)، تم إدخالك إلى الردهة (خارج الغرف) لاختيار غرفة متاحة.`;
        }
      }
    }
  }

  target.isInWaitingRoom = false;
  target.waitingRoomTargetRoom = undefined;
  target.waitingRoomReason = undefined;
  target.waitingRoomEnteredAt = undefined;
  target.room = resolvedRoom;
  target.lastActiveTime = Date.now();

  for (const sess of activeSessions.values()) {
    if (sess.user && sess.user.username.toLowerCase() === cleanName) {
      sess.user.isInWaitingRoom = false;
      sess.user.waitingRoomTargetRoom = undefined;
      sess.user.waitingRoomReason = undefined;
      sess.user.waitingRoomEnteredAt = undefined;
      sess.user.room = resolvedRoom;
      sess.lastActiveTime = Date.now();
    }
  }
  persistActiveSessions();

  const isInRealRoom = Boolean(resolvedRoom && resolvedRoom !== 'خارج الغرف');
  const targetSocket = io.sockets.sockets.get(target.id);
  if (targetSocket) {
    targetSocket.leave(WAITING_ROOM_ID);
    if (isInRealRoom) {
      targetSocket.join(resolvedRoom);
    }
    targetSocket.emit('roomJoined', { user: toPublicConnectedUser(target, { includePii: true }) });
    targetSocket.emit('waitingRoomApproved', { room: resolvedRoom, approvedBy });
    if (capacityNotice) {
      targetSocket.emit('systemAlert', capacityNotice);
    }
    if (isInRealRoom) {
      serverRuntimeHooks.emitRoomContextSync(targetSocket, resolvedRoom);
      serverRuntimeHooks.emitRecentRoomHistoryToSocket(targetSocket, resolvedRoom, target);
    } else {
      targetSocket.emit('roomUsers', { room: 'خارج الغرف', users: [] });
      targetSocket.emit('currentLiveBroadcast', null);
      targetSocket.emit('roomHistoryMeta', { room: 'خارج الغرف', hasMore: false });
      targetSocket.emit('chatHistory', []);
    }
  }

  if (isInRealRoom) {
    users
      .filter((u) => u.room === resolvedRoom && u.isVoice && u.id !== target.id)
      .forEach((speaker) => {
        io.to(speaker.id).emit('voiceNewListener', {
          id: target.id,
          username: target.username
        });
      });
  }

  if (!target.isGhost && isInRealRoom) {
    recordRecentLogin({
      username: target.username,
      displayName: target.displayName || target.username,
      avatarUrl: target.avatarUrl,
      nameBannerUrl: target.nameBannerUrl,
      statusQuote: target.statusQuote,
      statusColor: target.statusColor,
      flag: target.flag,
      flagNumber: target.flagNumber,
      room: resolvedRoom,
      role: target.role,
      timestamp: Date.now(),
      time: getCurrentTimeString()
    });
    const entryMessage: StoredMessage = {
      id: `enter-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      room: resolvedRoom,
      username: target.username,
      avatarUrl: target.avatarUrl,
      nameBannerUrl: target.nameBannerUrl,
      flag: target.flag,
      badge: `${resolvedRoom} Room | دخل الى`,
      badgeColor: 'text-amber-400',
      text: `دخل ${target.username} إلى ${resolvedRoom} أهلاً وسهلاً 🦅`,
      time: getCurrentTimeString(),
      timestamp: Date.now()
    };
    chatHistory.push(entryMessage);
    serverRuntimeHooks.pruneRoomChatHistory(resolvedRoom);
    serverRuntimeHooks.saveHistory();
    io.to(resolvedRoom).emit('message', entryMessage);
    if (target.royalEntryEnabled) {
      io.to(resolvedRoom).emit('vipEntranceEffect', {
        username: target.username,
        displayName: target.displayName || target.username,
        role: target.role,
        avatarUrl: target.avatarUrl,
        nameGradient: target.nameGradient
      });
    }
  }

  if (targetSocket) {
    if (isInRealRoom) {
      const currentRoomObj = serverState.chatRooms.find((r) => r.id === resolvedRoom);
      const roomTitle = currentRoomObj?.name || `${resolvedRoom} Room`;
      const curRoomSettings = getRoomSettings(resolvedRoom);
      if (curRoomSettings?.welcomeEnabled !== false && curRoomSettings?.welcomeMessage && curRoomSettings.welcomeMessage.trim()) {
        targetSocket.emit('message', {
          id: `welcome-room-${Date.now()}`,
          room: resolvedRoom,
          username: roomTitle,
          badge: 'ترحـيـب الغرفة',
          badgeColor: 'text-amber-500',
          text: curRoomSettings.welcomeMessage.trim(),
          time: getCurrentTimeString(),
          timestamp: Date.now()
        });
      }
    }
    if (serverState.generalWelcomeSettings.enabled && serverState.generalWelcomeSettings.message && serverState.generalWelcomeSettings.message.trim()) {
      targetSocket.emit('message', {
        id: `welcome-gen-${Date.now()}`,
        room: resolvedRoom,
        username: serverState.generalWelcomeSettings.title || 'إدارة حسان برو',
        badge: 'ترحـيـب عام',
        badgeColor: 'text-red-600',
        text: serverState.generalWelcomeSettings.message.trim(),
        time: getCurrentTimeString(),
        timestamp: Date.now() + 1
      });
    }
  }

  if (isInRealRoom) {
    if (targetSocket) {
      sendRoomUsersSnapshot(targetSocket, resolvedRoom);
    }
    emitRoomPresenceDelta(resolvedRoom, 'join', target, target.id);
  }
  emitPresenceDelta('update', target);
  broadcastRoomsUpdate();
  broadcastWaitingRoomToStaff();
  serverRuntimeHooks.logMonitorEvent(
    'security',
    `تمت الموافقة على دخول [${target.username}] من غرفة الانتظار إلى [${resolvedRoom}] بواسطة [${approvedBy}]`,
    approvedBy,
    target.username
  );
  if (isInRealRoom) {
    serverRuntimeHooks.onBotUserJoinedRoom(target, resolvedRoom);
  }
  return true;
}

export function scheduleWaitingRoomAutoApprove(username: string) {
  clearWaitingRoomTimer(username);
  const autoSecs = Math.max(0, Math.min(3600, Math.floor(Number(serverState.serverSecurity.waitingRoomAutoApproveSeconds || 0))));
  if (autoSecs <= 0) return;
  const key = username.trim().toLowerCase();
  const timer = setTimeout(() => {
    waitingRoomAutoApproveTimers.delete(key);
    approveUserFromWaitingRoom(username, 'الموافقة التلقائية ⏱️');
  }, autoSecs * 1000);
  waitingRoomAutoApproveTimers.set(key, timer);
}

export function clearPendingPresenceTimersForUser(username?: string) {
  const uLower = (username || '').trim().toLowerCase();
  if (!uLower) return;
  if (pendingAwayTimers.has(uLower)) {
    clearTimeout(pendingAwayTimers.get(uLower)!);
    pendingAwayTimers.delete(uLower);
  }
  if (pendingMicGraceTimers.has(uLower)) {
    clearTimeout(pendingMicGraceTimers.get(uLower)!);
    pendingMicGraceTimers.delete(uLower);
  }
  if (pendingClosingTimers.has(uLower)) {
    clearTimeout(pendingClosingTimers.get(uLower)!);
    pendingClosingTimers.delete(uLower);
  }
}

export function finalizeDisconnectedUserOffline(
  targetOrUsername: ConnectedUser | string,
  expectedSocketId?: string,
  reason: 'offline_grace_expired' | 'browser_close' | 'sweep' = 'offline_grace_expired',
  forceDisconnectStaleSocket = false
): boolean {
  const io = getServerIo();
  const targetLower = (
    typeof targetOrUsername === 'string' ? targetOrUsername : targetOrUsername?.username || ''
  )
    .trim()
    .toLowerCase();
  const idx = users.findIndex((u) =>
    typeof targetOrUsername === 'string'
      ? u.username.toLowerCase() === targetLower
      : u.id === targetOrUsername.id || (targetLower && u.username.toLowerCase() === targetLower)
  );
  if (idx === -1) return false;
  const target = users[idx];
  if (target.isBot) return false;
  if (expectedSocketId && target.id !== expectedSocketId) return false;

  const existingSock = io.sockets.sockets.get(target.id) as AnnotatedSocket | undefined;
  if (existingSock?.connected) {
    if (!forceDisconnectStaleSocket) {
      return false;
    }
    existingSock.__explicitTermination = true;
    try {
      existingSock.disconnect(true);
    } catch {}
  }

  const uLower = target.username.toLowerCase();
  clearPendingPresenceTimersForUser(uLower);
  clearWaitingRoomTimer(uLower);

  endActivePrivateCallForUser(target.id, target.username, 'انقطع اتصال الطرف الآخر');
  clearVoiceFallbackForUser(target.id, io);
  cleanupUserLiveState(target.id, undefined, target.username);
  const clearedRooms = clearUserRaiseHandEverywhere(target.username);
  clearedRooms.forEach((r) => io.to(r).emit('raiseHandQueueUpdated', { room: r, queue: getRaiseHandQueue(r) }));

  if (target.micSlot !== null || target.isVoice) {
    releaseUserMic(target, target.room);
  }

  const wasWaiting = Boolean(target.isInWaitingRoom);
  target.presenceState = 'offline';
  target.isSuspendedReconnect = false;
  target.micSlot = null;
  target.isVoice = false;
  target.isSpeaking = false;
  target.isSharingMusic = false;
  users.splice(idx, 1);

  const regEntry = getRegisteredMember(target.username)?.member;
  if (regEntry) {
    regEntry.lastSeen = Date.now();
  }

  const hasActiveAdminPanelClient = Array.from(adminPanelUsers.entries()).some(
    ([aid, au]) =>
      au.username.toLowerCase() === uLower && Boolean(io.sockets.sockets.get(aid)?.connected)
  );
  let sessionInvalidated = false;
  const tokensToRevoke: string[] = [];
  const shouldAutoLogoutExpiredSession =
    (reason === 'offline_grace_expired' || reason === 'sweep') && !hasActiveAdminPanelClient;
  for (const [token, sess] of Array.from(activeSessions.entries())) {
    if (sess.user && sess.user.username.toLowerCase() === uLower && sess.currentSocketId === target.id) {
      sess.user.presenceState = 'offline';
      sess.user.isSuspendedReconnect = false;
      sess.user.micSlot = null;
      sess.user.isVoice = false;
      sess.user.isSpeaking = false;
      sess.user.isSharingMusic = false;
      if (shouldAutoLogoutExpiredSession) {
        sess.isExplicitlyLoggedOut = true;
        activeSessions.delete(token);
        tokensToRevoke.push(token);
        sessionInvalidated = true;
      }
    }
  }
  if (sessionInvalidated) {
    for (const tok of tokensToRevoke) {
      revokeUserSessionTokens({
        sessionToken: tok,
        username: target.username,
        bumpVersion: true
      });
    }
    const mappedToken = usernameToSessionMap.get(uLower);
    if (mappedToken && !activeSessions.has(mappedToken)) {
      usernameToSessionMap.delete(uLower);
    }
    persistActiveSessions();
    saveSessionRevocations();
    serverRuntimeHooks.logMonitorEvent('leave', `تم تسجيل خروج ${target.username} تلقائياً لانتهاء مهلة انقطاع الاتصال`, target.username);
  }

  if (reason === 'browser_close') {
    serverRuntimeHooks.logMonitorEvent('leave', `غادر ${target.username} الدردشة بإغلاق المتصفح`, target.username);
  }

  const leaveMessage = buildDisconnectLeaveRoomMessage({
    user: target,
    reason,
    time: getCurrentTimeString(),
    waitingRoomId: WAITING_ROOM_ID,
    wasWaiting,
    isGhost: Boolean(target.isGhost)
  });
  if (leaveMessage) {
    chatHistory.push(leaveMessage);
    serverRuntimeHooks.publishRoomChatUpsert(leaveMessage);
    serverRuntimeHooks.pruneRoomChatHistory(leaveMessage.room);
    serverRuntimeHooks.saveHistory();
    io.to(leaveMessage.room).emit('message', leaveMessage);
  }

  io.emit('userPresenceUpdated', { userId: target.id, username: target.username, state: 'offline', suspended: false });
  if (target.room && target.room !== 'خارج الغرف' && target.room !== WAITING_ROOM_ID) {
    emitRoomPresenceDelta(target.room, 'leave', target, target.id);
  }
  if (wasWaiting) {
    broadcastWaitingRoomToStaff();
  }
  emitPresenceDelta('leave', target);
  broadcastRoomsUpdate();
  io.emit('roomStatsUpdated', getRoomStatistics());
  emitRegisteredMemberDelta('upsert', target.username);
  broadcastRecentLoginsToLobby();
  broadcastActiveSessionsUpdate(target.username);
  return true;
}

export function scheduleOfflineGraceTimer(uName: string, socketId: string) {
  const io = getServerIo();
  const uLower = uName.trim().toLowerCase();
  if (!uLower) return;
  if (pendingAwayTimers.has(uLower)) {
    clearTimeout(pendingAwayTimers.get(uLower)!);
    pendingAwayTimers.delete(uLower);
  }
  const offlineGraceMs = Math.max(10, Number(serverState.serverSecurity.offlineGraceSeconds ?? 60)) * 1000;
  const awayTimer = setTimeout(() => {
    pendingAwayTimers.delete(uLower);
    const currentU = users.find((u) => u.username.toLowerCase() === uLower);
    if (currentU && currentU.id === socketId && !io.sockets.sockets.get(currentU.id)?.connected) {
      finalizeDisconnectedUserOffline(currentU, socketId, 'offline_grace_expired');
    }
  }, offlineGraceMs);
  if (typeof awayTimer.unref === 'function') awayTimer.unref();
  pendingAwayTimers.set(uLower, awayTimer);
}

// Wire presence runtime hooks
serverRuntimeHooks.endActivePrivateCallForUser = endActivePrivateCallForUser;
serverRuntimeHooks.cleanupUserLiveState = cleanupUserLiveState;
serverRuntimeHooks.releaseUserMic = releaseUserMic;
serverRuntimeHooks.clearWaitingRoomTimer = clearWaitingRoomTimer;
serverRuntimeHooks.emitRoomPresenceDelta = emitRoomPresenceDelta;
serverRuntimeHooks.broadcastWaitingRoomToStaff = broadcastWaitingRoomToStaff;
serverRuntimeHooks.emitPresenceDelta = emitPresenceDelta;
serverRuntimeHooks.broadcastRoomsUpdate = broadcastRoomsUpdate;
serverRuntimeHooks.getRoomStatistics = getRoomStatistics;
serverRuntimeHooks.broadcastRoomUsers = broadcastRoomUsers;
serverRuntimeHooks.emitRegisteredMemberDelta = emitRegisteredMemberDelta;
serverRuntimeHooks.getRecentLogins = getRecentLogins;
