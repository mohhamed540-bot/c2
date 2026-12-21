import type { Socket } from 'socket.io-client';
import confetti from '../../utils/confetti';
import { sounds } from '../../utils/soundEffects';
import { saveDeltaCachePatch } from '../../utils/clientDeltaCache';
import { APP_SESSION_KEYS, writeMigratedStorage } from '../../utils/storageKeys';
import { notifyPrivateMessage, notifyMention, sendBrowserNotification } from '../../utils/browserNotifications';
import { mediaSessionManager } from '../../utils/mediaSessionManager';
import type {
  ChatRoom,
  Message,
  MicSlot,
  MonitorEvent,
  PrivateMessage,
  StoryItem,
  User
} from '../../types/chat';
import type { RegisterChatSocketEventsParams } from '../registerChatSocketEvents';
import {
  appendRoomMessageBounded,
  editRoomMessageInPlace,
  deleteRoomMessageInPlace,
  appendPrivateMessageBounded,
  editPrivateMessageInPlace,
  deletePrivateMessageInPlace
} from '../../utils/messageArrayUpdates';
import { createSocketEventRegistry } from './socketEventRegistry';

export interface MessagesAndPmSocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
}

export function registerMessagesAndPmSocketEvents(
  ctx: MessagesAndPmSocketBridgeContext
): () => void {
  const { socket: s, params } = ctx;
  const reg = createSocketEventRegistry(s);
  let lastStaticRoomsSig = '';

  const {
    depsRef,
    currentUserRef,
    messageRetentionLimitsRef,
    activeDrawerRef,
    allConnectedUsersRef,
    liveGiftOverlayEnabledRef,
    batterySaverRef,
    liveGiftOverlayTimerRef,
    ignoredUsersSetRef,
    isNearBottomRef,
    allNotificationsDisabledRef,
    messagesRef,
    audioManagerRef,
    selectedPmUserRef,
    pmMutedUsersRef,
    hideTypingAndReadRef,
    rosterUsersRef,
    liveMediaStreamRef,
    isSpeakerMutedRef,
    activeCallRef,
    incomingCallRef,
    roomMessagesCacheRef,
    roomHistoryMetaHasMoreRef,
    isPendingRestoreHistoryRef,
    lastRoomSyncAtRef,
    forceRoomScrollBottomRef,
    clientStoriesVersionRef,
    latestServerStoriesVersionRef,
    storiesFetchedOnceRef,
    setStoriesList,
    setRosterUsers,
    setRoomsList,
    setMonitoredWordsList,
    setMessages,
    setPrivateMessages,
    setMonitorLogs,
    setSelectedPmUser,
    setCurrentUser,
    setPinnedChatMessage,
    setPinnedMessagesMulti,
    setHasMoreOlderRoomMsgs,
    setHasMoreOlderPm,
    setTypingUsers,
    setPmTypingUsers,
    setEditingPmId,
    setPmReplyingTo,
    setCriticalBroadcast,
    setUnreadPerUser,
    unreadPerUserRef,
    setLiveGiftOverlay,
    setUnreadMentionIds,
    setUnreadRoomMsgCount,
    setFirstUnreadRoomMsgId,
    setMicSlots,
    setMicActionSlot,
    setNotificationCount,
    setActiveDrawer,
    setMicVolume,
    setEditingMsgId,
    setReplyingTo,
    setActiveMsgMenuId,
    setActiveThreadRoot
  } = params;

  reg.on('storiesUpdated', (stories: StoryItem[]) => {
    const next = stories || [];
    setStoriesList(next);
    if (storiesFetchedOnceRef) storiesFetchedOnceRef.current = true;
    if (clientStoriesVersionRef && latestServerStoriesVersionRef?.current) {
      clientStoriesVersionRef.current = latestServerStoriesVersionRef.current;
    }
    saveDeltaCachePatch({
      data: { stories: next }
    });
  });

  reg.on('storiesNotModified', (payload?: { version?: string }) => {
    if (storiesFetchedOnceRef) storiesFetchedOnceRef.current = true;
    if (payload?.version) {
      if (clientStoriesVersionRef) clientStoriesVersionRef.current = payload.version;
      if (latestServerStoriesVersionRef) latestServerStoriesVersionRef.current = payload.version;
      saveDeltaCachePatch({ versions: { stories: payload.version } });
    }
  });

  reg.on(
    'syncedRoomMessages',
    ({
      roomId,
      messages: newMsgs,
      updatedMessages,
      deletedIds,
      serverSyncAt
    }: {
      roomId: string;
      messages?: Message[];
      updatedMessages?: Message[];
      deletedIds?: string[];
      serverSyncAt?: number;
    }) => {
      if (
        roomId &&
        currentUserRef.current?.room &&
        roomId.trim().toLowerCase() !== currentUserRef.current.room.trim().toLowerCase()
      ) {
        return;
      }
      const hasNew = Array.isArray(newMsgs) && newMsgs.length > 0;
      const hasUpdates = Array.isArray(updatedMessages) && updatedMessages.length > 0;
      const hasDeletes = Array.isArray(deletedIds) && deletedIds.length > 0;
      if (typeof serverSyncAt === 'number' && serverSyncAt > 0) {
        lastRoomSyncAtRef.current = serverSyncAt;
      } else {
        lastRoomSyncAtRef.current = Date.now();
      }
      if (!hasNew && !hasUpdates && !hasDeletes) return;

      const limit = Math.max(1, messageRetentionLimitsRef.current?.roomMaxMessages || 200);
      const role = currentUserRef.current?.role;
      const isAdminViewer =
        role === 'hassan' || depsRef.current.hasUserPermission(currentUserRef.current, 'canDeleteMessage');
      const deleteSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);
      const updatesById = new Map<string, Message>();
      (updatedMessages || []).forEach((u) => {
        if (u?.id) updatesById.set(u.id, { ...u, deliveryState: 'sent' as const });
      });

      setMessages((prev) => {
        const safe = Array.isArray(prev) ? prev : [];
        let changed = false;
        const nextList: Message[] = [];
        const seenIds = new Set<string>();
        const seenTempIds = new Set<string>();

        for (const m of safe) {
          if (!m) continue;
          if (deleteSet.has(m.id)) {
            if (isAdminViewer && m.isDeleted) {
              nextList.push(m);
            } else {
              changed = true;
              continue;
            }
          } else if (updatesById.has(m.id)) {
            changed = true;
            nextList.push(updatesById.get(m.id)!);
          } else {
            nextList.push(m);
          }
          if (m.id) seenIds.add(m.id);
          if (m.clientTempId) seenTempIds.add(m.clientTempId);
        }

        for (const inc of newMsgs || []) {
          if (!inc) continue;
          if (inc.id && seenIds.has(inc.id)) continue;
          if (inc.clientTempId && seenTempIds.has(inc.clientTempId)) continue;
          changed = true;
          nextList.push({ ...inc, deliveryState: 'sent' as const });
          if (inc.id) seenIds.add(inc.id);
          if (inc.clientTempId) seenTempIds.add(inc.clientTempId);
        }

        if (!changed) return prev;
        nextList.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        return depsRef.current.pruneMessagesByRoomLimit(nextList, limit);
      });
    }
  );

  reg.on(
    'chatMessageDeleted',
    ({ messageId, showNotice, deletedBy, deletedByRole }: { messageId: string; showNotice?: boolean; deletedBy?: string; deletedByRole?: string }) => {
      if (!messageId) return;
      const role = currentUserRef.current?.role;
      const isAdminUser =
        role === 'hassan' ||
        depsRef.current.hasUserPermission(currentUserRef.current, 'canDeleteMessage');
      setMessages((prev) =>
        deleteRoomMessageInPlace(prev, {
          messageId,
          showNotice: Boolean(showNotice),
          isAdminViewer: Boolean(isAdminUser),
          deletedBy,
          deletedByRole
        })
      );
      setEditingMsgId?.((cur) => (cur === messageId ? null : cur));
      setActiveMsgMenuId?.((cur) => (cur === messageId ? null : cur));
      setReplyingTo?.((cur) => (cur?.id === messageId ? null : cur));
      setActiveThreadRoot?.((cur) => (cur?.id === messageId ? null : cur));
      setPinnedChatMessage((cur) => (cur && cur.id === messageId ? null : cur));
      setPinnedMessagesMulti((prev) =>
        prev.some((p) => p.id === messageId) ? prev.filter((p) => p.id !== messageId) : prev
      );
    }
  );

  reg.on('chatMessageEdited', ({ messageId, newText }: { messageId: string; newText: string }) => {
    if (!messageId) return;
    setMessages((prev) => editRoomMessageInPlace(prev, messageId, newText));
    setActiveThreadRoot?.((cur) => (cur && cur.id === messageId ? { ...cur, text: newText, isEdited: true } : cur));
    setPinnedChatMessage((cur) => (cur && cur.id === messageId ? { ...cur, text: newText } : cur));
    setPinnedMessagesMulti((prev) =>
      prev.some((p) => p.id === messageId)
        ? prev.map((p) => (p.id === messageId ? { ...p, text: newText } : p))
        : prev
    );
  });

  reg.on('privateMessageDeleted', ({ messageId }: { messageId: string }) => {
    if (!messageId) return;
    setPrivateMessages((prev) => {
      const { next, changed } = deletePrivateMessageInPlace(prev, messageId);
      if (!changed) return prev;
      const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
      depsRef.current.persistPrivateMessagesSession(next, limit);
      return next;
    });
    setEditingPmId((cur) => (cur === messageId ? null : cur));
    setPmReplyingTo((cur) => (cur && cur.id === messageId ? null : cur));
  });

  reg.on('privateMessageEdited', ({ messageId, newText }: { messageId: string; newText: string }) => {
    if (!messageId) return;
    setPrivateMessages((prev) => {
      const { next, changed } = editPrivateMessageInPlace(prev, messageId, newText);
      if (!changed) return prev;
      const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
      depsRef.current.persistPrivateMessagesSession(next, limit);
      return next;
    });
  });

  reg.on(
    'privateMessagesRead',
    ({ byUsername, partnerUsername, readAt }: { byUsername: string; partnerUsername?: string; readAt: number }) => {
      setPrivateMessages((prev) => {
        const safe = Array.isArray(prev) ? prev : [];
        const byLower = (byUsername || '').trim().toLowerCase();
        const partnerLower = (partnerUsername || '').trim().toLowerCase();
        const myLower = (currentUserRef.current?.username || '').trim().toLowerCase();
        if (!myLower) return safe;
        let changed = false;
        const now = readAt || Date.now();
        const updated = safe.map((pm) => {
          if (!pm || pm.status === 'read') return pm;
          const fromL = (pm.fromUsername || '').trim().toLowerCase();
          const toL = (pm.toUsername || '').trim().toLowerCase();

          const partnerReadMyMsg =
            byLower !== myLower && fromL === myLower && toL === byLower && (!partnerLower || partnerLower === myLower);
          const iReadPartnerMsg =
            byLower === myLower && toL === myLower && (partnerLower ? fromL === partnerLower : false);

          if (partnerReadMyMsg || iReadPartnerMsg) {
            changed = true;
            return { ...pm, status: 'read' as const, readAt: now };
          }
          return pm;
        });
        return changed ? updated : safe;
      });
    }
  );

  reg.on('remoteVoiceChunk', (data: { userId: string; username: string; micSlot: number; chunk: string }) => {
    if (isSpeakerMutedRef.current) return;
    if (audioManagerRef.current?.hasConnectedPeer(data.userId)) {
      return;
    }
    audioManagerRef.current?.playFallbackChunk(data.userId, data.chunk);
  });

  reg.on('monitorEvent', (event: MonitorEvent) => {
    const safeEvent: MonitorEvent = { ...event, timestamp: event.timestamp || Date.now() };
    setMonitorLogs((prev) => [safeEvent, ...prev.slice(0, 999)]);
  });

  reg.on(
    'criticalGlobalBroadcast',
    (data: { id: string; title: string; text: string; sender: string; senderRole: string; time: string }) => {
      setCriticalBroadcast(data);
      sounds.playGeneralAlertPing();
      confetti({ particleCount: 60, spread: 80, origin: { y: 0.3 } });
    }
  );

  reg.on('roomHistoryMeta', (meta: { room?: string; hasMore?: boolean; isRestore?: boolean }) => {
    if (!meta || typeof meta !== 'object') return;
    const metaRoomLower = (meta.room || currentUserRef.current?.room || '').trim().toLowerCase();
    const curRoomLower = (currentUserRef.current?.room || '').trim().toLowerCase();
    if (metaRoomLower) {
      roomHistoryMetaHasMoreRef.current.set(metaRoomLower, Boolean(meta.hasMore));
    }
    if (typeof meta.isRestore === 'boolean') {
      isPendingRestoreHistoryRef.current = meta.isRestore && messagesRef.current.length > 0;
    }
    if (!metaRoomLower || !curRoomLower || metaRoomLower === curRoomLower) {
      if (!isPendingRestoreHistoryRef.current) {
        setHasMoreOlderRoomMsgs(Boolean(meta.hasMore));
      }
    }
  });

  reg.on('chatHistory', (historyPayload: Message[] | { room?: string; messages?: Message[]; hasMore?: boolean }) => {
    depsRef.current.dismissRoomSkeleton();
    const rawList = Array.isArray(historyPayload)
      ? historyPayload
      : Array.isArray(historyPayload?.messages)
      ? historyPayload.messages
      : [];
    const targetRoom = !Array.isArray(historyPayload) && historyPayload?.room ? historyPayload.room : currentUserRef.current?.room || '';
    const roomLower = targetRoom.trim().toLowerCase();
    const limit = Math.max(1, messageRetentionLimitsRef.current?.roomMaxMessages || 200);
    const list = rawList.slice(-limit).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    const metaHasMore = !Array.isArray(historyPayload) && typeof historyPayload?.hasMore === 'boolean'
      ? historyPayload.hasMore
      : roomLower && roomHistoryMetaHasMoreRef.current.has(roomLower)
      ? Boolean(roomHistoryMetaHasMoreRef.current.get(roomLower))
      : list.length >= 35;
    const isRestoreMerge = isPendingRestoreHistoryRef.current;
    isPendingRestoreHistoryRef.current = false;
    lastRoomSyncAtRef.current = Date.now();

    if (isRestoreMerge) {
      setMessages((prev) => {
        const safe = Array.isArray(prev) ? prev : [];
        const mergedMap = new Map<string, Message>();
        safe.forEach((m) => {
          if (m?.id) mergedMap.set(m.id, m);
        });
        list.forEach((m) => {
          if (m?.id) mergedMap.set(m.id, { ...m, deliveryState: 'sent' as const });
        });
        const merged = Array.from(mergedMap.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        const finalMerged = depsRef.current.pruneMessagesByRoomLimit(merged, limit);
        if (roomLower) {
          roomMessagesCacheRef.current.set(roomLower, {
            messages: finalMerged,
            hasMore: metaHasMore,
            cachedAt: Date.now()
          });
        }
        return finalMerged;
      });
      return;
    }

    forceRoomScrollBottomRef.current = true;
    const finalList = list.map((m) => ({ ...m, deliveryState: 'sent' as const }));
    setMessages(finalList);
    setHasMoreOlderRoomMsgs(metaHasMore);
    if (roomLower) {
      roomMessagesCacheRef.current.set(roomLower, {
        messages: finalList,
        hasMore: metaHasMore,
        cachedAt: Date.now()
      });
    }
  });

  reg.on('message', (msg: Message) => {
    if (!msg) return;
    depsRef.current.dismissRoomSkeleton();
    setTypingUsers((prev) => {
      if (prev.length === 0) return prev;
      const msgUserLower = msg.username.toLowerCase();
      const filtered = prev.filter((u) => u.username.toLowerCase() !== msgUserLower);
      return filtered.length === prev.length ? prev : filtered;
    });
    setMessages((prev) => {
      const limit = Math.max(1, messageRetentionLimitsRef.current?.roomMaxMessages || 200);
      return appendRoomMessageBounded(
        prev,
        { ...msg, deliveryState: 'sent' as const },
        limit,
        depsRef.current.pruneMessagesByRoomLimit
      );
    });
    if (msg.isGiftAnnouncement && msg.giftInfo && liveGiftOverlayEnabledRef.current && !batterySaverRef.current) {
      const giftId = msg.id || `gift-${Date.now()}`;
      setLiveGiftOverlay({
        id: giftId,
        fromUsername: msg.giftInfo.fromUsername,
        toUsername: msg.giftInfo.toUsername,
        giftTitle: msg.giftInfo.giftTitle,
        giftUrl: msg.giftInfo.giftUrl,
        giftMessage: msg.giftInfo.giftMessage
      });
      if (liveGiftOverlayTimerRef.current) clearTimeout(liveGiftOverlayTimerRef.current);
      liveGiftOverlayTimerRef.current = setTimeout(() => {
        liveGiftOverlayTimerRef.current = null;
        setLiveGiftOverlay((curr) => (curr?.id === giftId ? null : curr));
      }, 4800);
    }
    const currentU = currentUserRef.current;
    if (currentU && msg.username !== currentU.username) {
      if (ignoredUsersSetRef.current.has(msg.username.toLowerCase().trim())) {
        return;
      }
      if (!isNearBottomRef.current && msg.id) {
        setUnreadRoomMsgCount((c) => c + 1);
        setFirstUnreadRoomMsgId((prev) => prev || msg.id);
      }

      if (msg.badge && msg.badge.includes('دخل الى')) {
        sounds.playMemberJoin();
      } else {
        const isMentioned = Boolean(
          msg.text &&
            (msg.text.includes(`@${currentU.username}`) ||
              msg.text.toLowerCase().includes(`@${currentU.username.toLowerCase()}`) ||
              new RegExp(`@\\s*${currentU.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s,.:;!?،؟]|$)`, 'i').test(
                msg.text
              ))
        );

        if (isMentioned) {
          if (msg.id) {
            setUnreadMentionIds((prev) => (prev.includes(msg.id) ? prev : [...prev, msg.id]));
          }
          sounds.playMentionPing();
          if (!allNotificationsDisabledRef.current) {
            depsRef.current.showToast(`قام @${msg.username} بالإشارة إليك في الدردشة! 🔔`, 'info');
            if (typeof document !== 'undefined' && document.hidden) {
              notifyMention(msg.username, msg.text, currentU.room || 'الغرفة العامة', {
                avatarUrl: msg.avatarUrl
              }).catch(() => {});
            }
          }
        } else if (
          msg.badge &&
          (msg.badge.includes('إشعار عام') ||
            msg.badge.includes('إدارة') ||
            msg.badge.includes('إعلان') ||
            msg.badge.includes('تنبيه'))
        ) {
          sounds.playGeneralAlertPing();
          if (typeof document !== 'undefined' && document.hidden && !allNotificationsDisabledRef.current) {
            sendBrowserNotification({
              title: `📢 إشعار عام من ${msg.username}`,
              body: msg.text || 'إشعار جديد في الغرفة',
              icon: msg.avatarUrl,
              tag: `alert-${msg.id}`,
              renotify: true
            }).catch(() => {});
          }
        } else {
          sounds.playMessagePing();
          if (typeof document !== 'undefined' && document.hidden && !allNotificationsDisabledRef.current) {
            sendBrowserNotification({
              title: `💬 ${msg.username} (${msg.room || currentU.room})`,
              body: msg.text || (msg.voiceNote ? '🎙️ رسالة صوتية' : '📎 مرفق وسائط'),
              icon: msg.avatarUrl,
              tag: `room-msg-${msg.room || 'general'}`,
              renotify: false
            }).catch(() => {});
          }
        }
      }
    }
  });

  reg.on('generalAlert', ({ from, text }: { from: string; text: string }) => {
    sounds.playGeneralAlertPing();
    depsRef.current.showToast(`📢 إشعار عام من [${from}]: ${text}`, 'info');
  });

  reg.on('micSlotsUpdated', (slots: MicSlot[]) => {
    setMicSlots(slots);
    setMicActionSlot((prev) => {
      if (!prev) return null;
      const matched = slots.find((item) => item.slotNumber === prev.slotNumber);
      return matched && matched.user ? { slotNumber: matched.slotNumber, slotUser: matched.user } : null;
    });
    if (currentUserRef.current) {
      const myLowerName = currentUserRef.current.username.toLowerCase();
      const mySlot = slots.find(
        (slotItem) =>
          slotItem.user && (slotItem.user.id === s.id || slotItem.user.username.toLowerCase() === myLowerName)
      );
      const newSlotNum = mySlot ? mySlot.slotNumber : null;
      const mgr = audioManagerRef.current;
      if (newSlotNum === null && mgr?.isInVoice && !mgr.isTakeMicInFlight() && currentUserRef.current.micSlot !== null) {
        mgr.leaveVoice();
        setMicVolume(0);
        mediaSessionManager.deactivateMedia('active-room-mic');
        if (!activeCallRef.current && !incomingCallRef.current && !liveMediaStreamRef.current) {
          mediaSessionManager.exitCallMode();
        }
      }
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              micSlot: newSlotNum,
              isVoice: newSlotNum !== null,
              isMuted: mySlot?.user ? Boolean(mySlot.user.isMuted) : Boolean(prev.isTextMuted || prev.isVoiceMutedByAdmin),
              isSpeaking: mySlot?.user ? Boolean(mySlot.user.isSpeaking) : false
            }
          : null
      );
    }
  });

  reg.on('roomUsers', ({ users: updatedUsers }: { users: User[] }) => {
    setRosterUsers(updatedUsers);
    if (currentUserRef.current) {
      const me = updatedUsers.find((u) => u.id === s.id);
      if (me) setCurrentUser(me);
    }
  });

  reg.on(
    'roomPresenceDelta',
    ({ room, type, user }: { room?: string; type: 'join' | 'leave' | 'update'; user: User }) => {
      if (!user) return;
      const activeRoom = currentUserRef.current?.room;
      if (room && activeRoom && room.trim().toLowerCase() !== activeRoom.trim().toLowerCase()) {
        return;
      }
      const targetId = user.id;
      const targetLower = (user.username || '').trim().toLowerCase();
      const isOfflineRemoval = !user.isSuspendedReconnect && (type === 'leave' || (user.presenceState === 'offline' && !user.isBot));
      setRosterUsers((prev) => {
        const safePrev = Array.isArray(prev) ? prev : [];
        if (isOfflineRemoval) {
          return safePrev.filter((u) => u.id !== targetId && (u.username || '').trim().toLowerCase() !== targetLower);
        }
        const idx = safePrev.findIndex((u) => u.id === targetId || (u.username || '').trim().toLowerCase() === targetLower);
        if (idx !== -1) {
          const next = [...safePrev];
          next[idx] = user;
          return next;
        }
        return [user, ...safePrev];
      });
      if (currentUserRef.current && user.id === s.id && !isOfflineRemoval) {
        setCurrentUser(user);
      }
    }
  );

  reg.on('roomsUpdated', (rooms: ChatRoom[]) => {
    setRoomsList(rooms);
    if (!Array.isArray(rooms)) return;
    const staticSig = JSON.stringify(
      rooms.map((r) => ({
        id: r.id,
        name: r.name,
        desc: r.desc,
        bannerUrl: r.bannerUrl,
        isPasswordProtected: r.isPasswordProtected,
        voiceLimit: r.voiceLimit,
        micMaxDurationSeconds: r.micMaxDurationSeconds,
        maxMembers: r.maxMembers
      }))
    );
    if (staticSig !== lastStaticRoomsSig) {
      lastStaticRoomsSig = staticSig;
      saveDeltaCachePatch({ data: { rooms } });
    }
  });

  reg.on('offlinePrivateMessages', (messages: PrivateMessage[]) => {
    if (!Array.isArray(messages) || messages.length === 0) return;
    setPrivateMessages((prev) => {
      const safe = Array.isArray(prev) ? prev : [];
      const existingIds = new Set(safe.map((m) => m?.id));
      const newOnes = messages.filter((m) => m && !existingIds.has(m.id));
      const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
      const updated = [...safe, ...newOnes];
      return updated.length > limit ? updated.slice(-limit) : updated;
    });
    sounds.playPrivateMessagePing();
    try {
      navigator.vibrate?.([30, 60, 30]);
    } catch {}
    depsRef.current.showToast(`📬 لديك ${messages.length} رسالة خاصة جديدة في صندوق الوارد!`, 'info');
  });

  reg.on(
    'privateChatHistory',
    ({ messages: historyMsgs, hasMore }: { partnerUsername: string; messages: PrivateMessage[]; hasMore?: boolean }) => {
      if (typeof hasMore === 'boolean') {
        setHasMoreOlderPm(hasMore);
      } else if (!Array.isArray(historyMsgs) || historyMsgs.length === 0) {
        setHasMoreOlderPm(false);
      }
      if (!Array.isArray(historyMsgs) || historyMsgs.length === 0) return;
      setPrivateMessages((prev) => {
        const safe = Array.isArray(prev) ? prev : [];
        const byKey = new Map<string, PrivateMessage>();
        const tempIdToId = new Map<string, string>();
        for (const m of safe) {
          if (!m) continue;
          const key = m.id || m.clientTempId;
          if (!key) continue;
          byKey.set(key, m);
          if (m.clientTempId && m.id) {
            tempIdToId.set(m.clientTempId, m.id);
          }
        }
        let changed = false;
        for (const inc of historyMsgs) {
          if (!inc) continue;
          const normalized: PrivateMessage = { ...inc, deliveryState: 'sent' as const };
          if (inc.clientTempId && byKey.has(inc.clientTempId) && inc.id && inc.clientTempId !== inc.id) {
            byKey.delete(inc.clientTempId);
            changed = true;
          }
          const lookupKey = inc.id || (inc.clientTempId ? tempIdToId.get(inc.clientTempId) || inc.clientTempId : '');
          if (!lookupKey) continue;
          const existing = byKey.get(lookupKey);
          if (!existing) {
            byKey.set(lookupKey, normalized);
            changed = true;
          } else {
            const hasDiff =
              existing.text !== normalized.text ||
              existing.status !== normalized.status ||
              existing.readAt !== normalized.readAt ||
              Boolean(existing.isEdited) !== Boolean(normalized.isEdited) ||
              Boolean(existing.isDeletedForEveryone) !== Boolean(normalized.isDeletedForEveryone) ||
              existing.deliveryState !== 'sent';
            if (hasDiff) {
              byKey.set(lookupKey, normalized);
              changed = true;
            }
          }
        }
        if (!changed) return prev;
        const merged = Array.from(byKey.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
        const finalMsgs = merged.length > limit ? merged.slice(-limit) : merged;
        if (messageRetentionLimitsRef.current?.ephemeralPrivateMode === false) {
          depsRef.current.persistPrivateMessagesSession(finalMsgs, limit);
        }
        return finalMsgs;
      });
    }
  );

  reg.on('newPrivateMessage', (pm: PrivateMessage) => {
    if (!pm) return;
    const senderPmKey = (pm.fromUsername || '').trim().toLowerCase();
    if (senderPmKey) {
      setPmTypingUsers((prev) => {
        if (!prev[senderPmKey]) return prev;
        const next = { ...prev };
        delete next[senderPmKey];
        return next;
      });
    }

    const currentU = currentUserRef.current;
    const myUsername = (currentU?.username || '').trim().toLowerCase();
    const isFromMe = (myUsername && pm.fromUsername.trim().toLowerCase() === myUsername) || pm.fromId === s.id;
    const otherUsername = pm.fromUsername;
    const isDocumentVisible = typeof document !== 'undefined' && document.visibilityState === 'visible';
    const isCurrentlyViewingThisChat =
      !isFromMe &&
      isDocumentVisible &&
      activeDrawerRef.current === 'pm' &&
      Boolean(selectedPmUserRef.current) &&
      selectedPmUserRef.current!.username.trim().toLowerCase() === otherUsername.trim().toLowerCase();

    const pmToStore: PrivateMessage = isCurrentlyViewingThisChat
      ? { ...pm, status: 'read' as const, readAt: Date.now(), deliveryState: 'sent' as const }
      : { ...pm, deliveryState: 'sent' as const };

    setPrivateMessages((prev) => {
      const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
      return appendPrivateMessageBounded(prev, pmToStore, limit).next;
    });

    if (!isFromMe) {
      if (ignoredUsersSetRef.current.has(pm.fromUsername.toLowerCase().trim())) {
        return;
      }
      const isPartnerMuted = pmMutedUsersRef.current.some(
        (m) => m.toLowerCase().trim() === pm.fromUsername.toLowerCase().trim()
      );

      if (!isPartnerMuted) {
        sounds.playPrivateMessagePing();
        try {
          navigator.vibrate?.([20, 50, 20]);
        } catch {}
      }

      if (isCurrentlyViewingThisChat) {
        if (!hideTypingAndReadRef.current) {
          s.emit('markPrivateMessagesRead', {
            partnerUsername: pm.fromUsername,
            partnerId: pm.fromId
          });
        }
      } else {
        const nextUnread = {
          ...unreadPerUserRef.current,
          [otherUsername]: (unreadPerUserRef.current[otherUsername] || 0) + 1
        };
        unreadPerUserRef.current = nextUnread;
        setUnreadPerUser(nextUnread);
        writeMigratedStorage('session', APP_SESSION_KEYS.UNREAD_PM, JSON.stringify(nextUnread));
        setNotificationCount((c) => c + 1);

        if (!isPartnerMuted && !allNotificationsDisabledRef.current && typeof document !== 'undefined' && document.hidden) {
          notifyPrivateMessage(pm.fromUsername, pm.text, {
            avatarUrl: pm.fromAvatar,
            onOpenPm: () => {
              const partner: User =
                rosterUsersRef.current.find((u) => u.username.toLowerCase() === pm.fromUsername.toLowerCase()) ||
                allConnectedUsersRef.current.find((u) => u.username.toLowerCase() === pm.fromUsername.toLowerCase()) || {
                  id: pm.fromId || `user-${pm.fromUsername}`,
                  username: pm.fromUsername,
                  room: 'الغرفة العامة',
                  avatarSeed: pm.fromUsername,
                  statusQuote: '',
                  flag: '🇸🇦',
                  role: 'member',
                  likes: 0,
                  points: 0,
                  isVoice: false,
                  micSlot: null,
                  isMuted: false,
                  isTextMuted: false,
                  isSpeaking: false,
                  joinedAt: Date.now()
                };
              setSelectedPmUser(partner);
              setActiveDrawer('pm');
            }
          }).catch(() => {});
        }
        if (!isPartnerMuted) {
          depsRef.current.showToast(`رسالة خاصة جديدة من ${pm.fromUsername} 🔒`, 'info');
        }
      }
    }
  });

  reg.on('monitoredWordsUpdated', (words: string[]) => {
    setMonitoredWordsList(words);
  });

  return () => {
    reg.cleanup();
  };
}
