import type { Socket } from 'socket.io-client';
import confetti from '../../utils/confetti';
import { sounds } from '../../utils/soundEffects';
import type { RegisterChatSocketEventsParams, RoomSettingsSyncPayload } from '../registerChatSocketEvents';
import type {
  Message,
  PinnedRoomMessageItem,
  PrivateMessage,
  RaiseHandEntry,
  RoomPoll,
  RoomStatData,
  StoryViewerEntry,
  WallPost,
  WatchTogetherState
} from '../../types/chat';
import type { StoryHighlightItem } from '../../components/InstagramStoryViewer';
import {
  mergeWallPostsPageBounded,
  prependPrivateHistoryPageBounded,
  prependRoomHistoryPageBounded,
  reactRoomMessageInPlace
} from '../../utils/messageArrayUpdates';
import { createSocketEventRegistry } from './socketEventRegistry';

export interface RoomAndHistorySocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
}

export function registerRoomAndHistorySocketEvents(ctx: RoomAndHistorySocketBridgeContext): () => void {
  const { socket: s, params } = ctx;
  const reg = createSocketEventRegistry(s);
  const {
    depsRef,
    currentUserRef,
    messageRetentionLimitsRef,
    lastWatchVideoKeyRef,
    setRoomStatsData,
    setRoomSettings,
    setPinnedTopic,
    setPinnedChatMessage,
    setPinnedMessagesMulti,
    setLoadingOlderRoomMsgs,
    setHasMoreOlderRoomMsgs,
    setMessages,
    setRoomPolls,
    setRaiseHandQueue,
    setWatchTogetherState,
    setWatchTogetherFolded,
    setShowWatchTogetherModal,
    setLoadingOlderPm,
    setHasMoreOlderPm,
    setPrivateMessages,
    setStoriesList,
    setProfileHighlightsMap,
    setMyArchivedStories,
    setBookmarkedWallIds,
    setLoadingMoreWallPosts,
    setHasMoreWallPosts,
    setWallPosts,
    setTypingUsers,
    setPmTypingUsers,
    setCurrentUser
  } = params;

  reg.on('roomStats', (stats: RoomStatData[]) => {
    setRoomStatsData(stats);
  });

  reg.on('roomStatsUpdated', (stats: RoomStatData[]) => {
    setRoomStatsData(stats);
  });

  reg.on('roomSettingsUpdated', (payload: RoomSettingsSyncPayload) => {
    if (payload?.room && currentUserRef.current?.room && payload.room !== currentUserRef.current.room) {
      return;
    }
    const nextSettings = payload?.settings || payload;
    if (nextSettings && typeof nextSettings === 'object') {
      setRoomSettings((prev) => ({
        ...prev,
        ...(typeof nextSettings.isChatLocked === 'boolean' ? { isChatLocked: nextSettings.isChatLocked } : {}),
        ...(typeof nextSettings.slowModeSeconds === 'number' ? { slowModeSeconds: nextSettings.slowModeSeconds } : {}),
        ...(typeof nextSettings.isVoiceLocked === 'boolean' ? { isVoiceLocked: nextSettings.isVoiceLocked } : {}),
        ...(typeof nextSettings.showDeletedNotice === 'boolean' ? { showDeletedNotice: nextSettings.showDeletedNotice } : {}),
        ...(typeof nextSettings.pinnedTopic === 'string' ? { pinnedTopic: nextSettings.pinnedTopic } : {}),
        ...(typeof nextSettings.welcomeMessage === 'string' ? { welcomeMessage: nextSettings.welcomeMessage } : {}),
        ...(typeof nextSettings.welcomeEnabled === 'boolean' ? { welcomeEnabled: nextSettings.welcomeEnabled } : {})
      }));
      if (typeof nextSettings.pinnedTopic === 'string') {
        setPinnedTopic(nextSettings.pinnedTopic);
      }
    }
  });

  reg.on('roomPinnedMessageUpdated', (pinned: { id: string; username: string; text: string } | null) => {
    setPinnedChatMessage(pinned);
  });

  reg.on('roomPinnedMessagesUpdated', (pins: PinnedRoomMessageItem[]) => {
    setPinnedMessagesMulti(Array.isArray(pins) ? pins : []);
  });

  reg.on('roomHistoryPageResult', (data: { room?: string; messages?: Message[]; hasMore?: boolean }) => {
    setLoadingOlderRoomMsgs(false);
    if (data?.room && currentUserRef.current?.room && data.room !== currentUserRef.current.room) {
      return;
    }
    setHasMoreOlderRoomMsgs(Boolean(data?.hasMore));
    if (Array.isArray(data?.messages) && data.messages.length > 0) {
      const limit = Math.max(1, messageRetentionLimitsRef.current?.roomMaxMessages || 200);
      setMessages((prev) =>
        prependRoomHistoryPageBounded(prev, data.messages!, limit, data.room || currentUserRef.current?.room)
      );
    }
  });

  reg.on('roomPollsUpdated', (data: { room?: string; polls?: RoomPoll[] }) => {
    if (data?.room && currentUserRef.current?.room && data.room !== currentUserRef.current.room) {
      return;
    }
    setRoomPolls(Array.isArray(data?.polls) ? data.polls : []);
  });

  reg.on('raiseHandQueueUpdated', (data: { room?: string; queue?: RaiseHandEntry[] }) => {
    if (data?.room && currentUserRef.current?.room && data.room !== currentUserRef.current.room) {
      return;
    }
    setRaiseHandQueue(Array.isArray(data?.queue) ? data.queue : []);
  });

  reg.on('raiseHandApproved', (data: { room?: string; by?: string }) => {
    sounds.playCrownFanfare();
    depsRef.current.showToast(
      `وافق ${data?.by || 'المشرف'} على منحك المايك في ${data?.room || 'الغرفة'}! يمكنك الصعود الآن 🎙️`,
      'success'
    );
  });

  reg.on('watchTogetherUpdated', (state: WatchTogetherState | null) => {
    if (state?.room && currentUserRef.current?.room && state.room !== currentUserRef.current.room) {
      return;
    }
    const next = state && state.videoId ? state : null;
    setWatchTogetherState(next);
    if (next?.videoId) {
      const key = `${next.room || ''}:${next.videoId}`;
      const hostLower = (next.hostUsername || next.updatedBy || '').trim().toLowerCase();
      const myLower = (currentUserRef.current?.username || '').trim().toLowerCase();
      const isMeHost = Boolean(hostLower && myLower && hostLower === myLower);
      if (lastWatchVideoKeyRef.current !== key) {
        const hadPrev = Boolean(lastWatchVideoKeyRef.current);
        lastWatchVideoKeyRef.current = key;
        if (!hadPrev) {
          // Host sees the player window; all other room members hear audio in folded bar and can tap to watch!
          setWatchTogetherFolded(!isMeHost);
        }
        setShowWatchTogetherModal(true);
      }
    } else {
      const hadActive = Boolean(lastWatchVideoKeyRef.current);
      lastWatchVideoKeyRef.current = '';
      if (hadActive) {
        setWatchTogetherFolded(false);
        setShowWatchTogetherModal(false);
      }
    }
  });

  reg.on('privateChatPageResult', (data: { partnerUsername?: string; messages?: PrivateMessage[]; hasMore?: boolean }) => {
    setLoadingOlderPm(false);
    setHasMoreOlderPm(Boolean(data?.hasMore));
    if (Array.isArray(data?.messages) && data.messages.length > 0) {
      const limit = Math.max(1, messageRetentionLimitsRef.current?.privateMaxMessages || 100);
      setPrivateMessages((prev) => prependPrivateHistoryPageBounded(prev, data.messages!, limit));
    }
  });

  reg.on('storyViewersUpdated', (data: { storyId?: string; viewers?: StoryViewerEntry[] }) => {
    if (!data?.storyId || !Array.isArray(data.viewers)) return;
    setStoriesList((prev) => prev.map((st) => (st.id === data.storyId ? { ...st, viewers: data.viewers } : st)));
  });

  reg.on('storyHighlightsUpdated', (data: { username?: string; highlights?: StoryHighlightItem[] }) => {
    if (!data?.username) return;
    setProfileHighlightsMap((prev) => ({
      ...prev,
      [data.username!.trim().toLowerCase()]: Array.isArray(data.highlights) ? data.highlights : []
    }));
  });

  reg.on(
    'archivedStoriesUpdated',
    (data: {
      archivedStories?: Array<{
        id: string;
        title: string;
        mediaUrl: string;
        mediaType: 'image' | 'video';
        createdAt: number;
        archivedAt: number;
      }>;
    }) => {
      setMyArchivedStories(Array.isArray(data?.archivedStories) ? data.archivedStories : []);
    }
  );

  reg.on('wallBookmarksUpdated', (data: { bookmarkedIds?: string[] }) => {
    if (Array.isArray(data?.bookmarkedIds)) {
      setBookmarkedWallIds(data.bookmarkedIds);
    }
  });

  reg.on('wallPostsPageResult', (data: { posts?: WallPost[]; hasMore?: boolean; bookmarkedIds?: string[] }) => {
    setLoadingMoreWallPosts(false);
    setHasMoreWallPosts(Boolean(data?.hasMore));
    if (Array.isArray(data?.bookmarkedIds)) {
      setBookmarkedWallIds(data.bookmarkedIds);
    }
    if (Array.isArray(data?.posts)) {
      const wallLimit = Math.max(1, messageRetentionLimitsRef.current?.wallMaxPosts || 100);
      setWallPosts((prev) => {
        const { next, changed } = mergeWallPostsPageBounded(prev, data.posts!, wallLimit);
        return changed ? next : prev;
      });
    }
  });

  reg.on(
    'userTyping',
    (data: {
      userId: string;
      username: string;
      displayName?: string;
      avatarUrl?: string;
      flag?: string;
      role?: string;
      nameColor?: string;
      nameGradient?: string;
      room: string;
      isTyping: boolean;
    }) => {
      if (!data || !data.username) return;
      const curU = currentUserRef.current;
      if (curU && (data.userId === curU.id || data.username.toLowerCase() === curU.username.toLowerCase())) {
        return;
      }
      if (curU && curU.room && data.room && data.room !== curU.room) {
        return;
      }

      setTypingUsers((prev) => {
        if (!data.isTyping) {
          if (prev.length === 0) return prev;
          const withoutUser = prev.filter(
            (u) => u.userId !== data.userId && u.username.toLowerCase() !== data.username.toLowerCase()
          );
          return withoutUser.length === prev.length ? prev : withoutUser;
        }
        const withoutUser = prev.filter(
          (u) => u.userId !== data.userId && u.username.toLowerCase() !== data.username.toLowerCase()
        );
        return [
          ...withoutUser,
          {
            userId: data.userId,
            username: data.username,
            displayName: data.displayName || data.username,
            avatarUrl: data.avatarUrl,
            flag: data.flag,
            role: data.role,
            nameColor: data.nameColor,
            nameGradient: data.nameGradient,
            room: data.room,
            lastTypedAt: Date.now()
          }
        ];
      });
    }
  );

  reg.on(
    'userPmTyping',
    (data: {
      fromUserId: string;
      fromUsername: string;
      avatarUrl?: string;
      nameBannerUrl?: string;
      isTyping: boolean;
    }) => {
      if (!data || !data.fromUsername) return;
      const key = data.fromUsername.trim().toLowerCase();
      setPmTypingUsers((prev) => {
        if (!data.isTyping) {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return {
          ...prev,
          [key]: {
            username: data.fromUsername,
            avatarUrl: data.avatarUrl,
            nameBannerUrl: data.nameBannerUrl,
            lastTypedAt: Date.now()
          }
        };
      });
    }
  );

  reg.on(
    'chatMessageReactionUpdated',
    ({
      messageId,
      reactions,
      reactionUsers
    }: {
      messageId: string;
      reactions: Record<string, number>;
      reactionUsers?: Record<string, string[]>;
    }) => {
      setMessages((prev) => reactRoomMessageInPlace(prev, messageId, reactions, reactionUsers));
    }
  );

  reg.on('userPointsUpdated', ({ points, reason, added }: { points: number; reason: string; added: number }) => {
    setCurrentUser((prev) => (prev ? { ...prev, points } : null));
    if (typeof added === 'number' && added < 0) {
      depsRef.current.showToast(`${added} نقطة: ${reason}`, 'info');
    } else {
      depsRef.current.showToast(`+${added} نقطة: ${reason} ⭐`, 'success');
      confetti({ particleCount: 35, spread: 50 });
    }
  });

  return () => {
    reg.cleanup();
  };
}
