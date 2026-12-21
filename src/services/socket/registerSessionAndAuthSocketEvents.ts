import type { Socket } from 'socket.io-client';
import confetti from '../../utils/confetti';
import { sounds } from '../../utils/soundEffects';
import { DEFAULT_AVATAR_SVG } from '../../utils/avatarConstants';
import { setServerChatQualitySettings, reportSocketRttLatency } from '../../utils/networkQualityEngine';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';
import { getCachedVersions, readDeltaCache, saveDeltaCachePatch } from '../../utils/clientDeltaCache';
import { ensureFontLoaded } from '../../utils/fontLoader';
import { applyLiveDocumentAppIcon } from '../../utils/appIconSync';
import { getResolvedBootAppearance } from '../../utils/initialBoot';
import { getApiBaseUrl, waitForAuthCookieExchange } from '../../utils/apiBase';
import { loadUserPrefs, saveUserPrefs } from '../../utils/userPrefsStorage';
import {
  APP_LOCAL_KEYS,
  APP_SESSION_KEYS,
  removeMigratedStorage,
  writeMigratedStorage,
  clearAccountScopedLocalStorage
} from '../../utils/storageKeys';
import {
  compactStarredMessagesForStorage,
  compactStringListForStorage,
  IGNORED_USERS_LOCAL_CAP,
  IGNORED_USERS_LOCAL_MAX_BYTES
} from '../../utils/compactLocalStorage';
import { DEFAULT_UI_SCALE_PERCENT, clampUiScalePercent } from '../../utils/uiScale';
import {
  requestScreenWakeLock,
  startSilentAudioKeepAlive,
  stopSilentAudioKeepAlive,
  isKeepAliveManuallyPaused,
  updateMediaSessionMetadata,
  notifySocketActivity,
  startHeartbeatWorker,
  stopHeartbeatWorker,
  setPresenceAwayDelayMs,
  isPersistOnlineInBackground,
  getCurrentDesiredPresenceState
} from '../../utils/connectionKeepAlive';
import {
  syncServiceWorkerSession,
  updateServiceWorkerPresence,
  handoffToServiceWorkerBackground
} from '../../utils/serviceWorkerKeepAlive';
import { mediaSessionManager } from '../../utils/mediaSessionManager';
import {
  clearPendingAdminReturnRoom,
  peekPendingAdminReturnRoom
} from '../../utils/adminNavigation';
import { generateDeviceFingerprint } from '../../utils/countryDetect';
import { DEFAULT_FALCON_CHAT_BANNER, DEFAULT_FALCON_AVATAR_ICON } from '../../utils/emblemsSystem';
import { registerThemeStyle } from '../../constants/themeStyles';
import type {
  MessageRetentionLimits,
  RecentLoginEntry,
  StarredMessageItem,
  User
} from '../../types/chat';
import type {
  InitialRosterSocketPayload,
  RegisterChatSocketEventsParams
} from '../registerChatSocketEvents';
import { createSocketEventRegistry } from './socketEventRegistry';

export interface SessionAndAuthSocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
  attachEngineActivityListeners: () => void;
  cleanupClientLiveSession: (clearRoomBroadcast?: boolean) => void;
  getLastRoomSyncEmitAt: () => number;
  setLastRoomSyncEmitAt: (ts: number) => void;
}

export function registerSessionAndAuthSocketEvents(
  ctx: SessionAndAuthSocketBridgeContext
): () => void {
  const {
    socket: s,
    params,
    attachEngineActivityListeners,
    cleanupClientLiveSession,
    setLastRoomSyncEmitAt
  } = ctx;
  const reg = createSocketEventRegistry(s);
  const falconIcon = DEFAULT_AVATAR_SVG;

  const {
    depsRef,
    reconnectBannerDelaySecondsRef,
    reconnectBannerTimerRef,
    offlineGraceSecondsRef,
    isForcedLoggedOutRef,
    currentUserRef,
    isRestoringAdminReturnRef,
    isIncognitoClientRef,
    pendingMessagesQueueRef,
    hasConnectedOnceRef,
    messageRetentionLimitsRef,
    activeDrawerRef,
    lastSeenWallTimeRef,
    clientWallVersionRef,
    clientStoriesVersionRef,
    latestServerStoriesVersionRef,
    storiesFetchedOnceRef,
    clientMembershipCatalogVersionRef,
    latestServerMembershipCatalogVersionRef,
    membershipCatalogFetchedOnceRef,
    allConnectedUsersRef,
    fetchedPmHistoryPartnersRef,
    roomEntryTimestampRef,
    floatingVideoStateRef,
    pendingCallActionRef,
    messagesRef,
    audioManagerRef,
    selectedPmUserRef,
    pmMutedUsersRef,
    liveMediaStreamRef,
    earlyCallSignalsRef,
    roomMessagesCacheRef,
    roomHistoryMetaHasMoreRef,
    isPendingRestoreHistoryRef,
    lastRoomSyncAtRef,
    forceRoomScrollBottomRef,
    setAppearanceReady,
    setIsConnected,
    setConnectionState,
    setLoginError,
    setPingLatency,
    setIsSubmitting,
    setStoriesList,
    setOnlineCount,
    setRosterUsers,
    setNeedsAdminSetup,
    setRegisteredMembersCount,
    setAllConnectedUsers,
    setRoomsList,
    setRoomStatsData,
    setServerSecurity,
    setFilterAlertsList,
    setFilterAlertsCount,
    setMonitoredWordsList,
    setShortcuts,
    setLikesSettings,
    setRolePermissions,
    setGeneralWelcome,
    setEmblemsConfig,
    setFalconChatBanner,
    setFalconAvatarIcon,
    setMembershipDesignCatalog,
    setWallPosts,
    setUnreadWallCount,
    setCustomThemes,
    setActiveTheme,
    setFontFamily,
    setChatFontWeight,
    setMemberBannerScale,
    setMemberAvatarScale,
    setActiveWallpaper,
    setBubbleStyle,
    setRecentLogins,
    setRolesConfig,
    setMessageRetentionLimits,
    setMessages,
    setPrivateMessages,
    setChatQualitySettings,
    setPinnedTopic,
    setSettingName,
    setSettingQuote,
    setSettingNameColor,
    setSettingTextColor,
    setSettingStatusColor,
    setCurrentUser,
    setPinnedChatMessage,
    setPinnedMessagesMulti,
    setHasMoreOlderRoomMsgs,
    setHasMoreOlderPm,
    setBookmarkedWallIds,
    setTypingUsers,
    setPmTypingUsers,
    setVoiceAutoplayBlocked,
    setWaitingRoomInfo,
    setSettingAvatar,
    setNameGradient,
    setChatFontSize,
    setUiScalePercent,
    setPmPrivacyMode,
    setIsPmDisabled,
    setHideTypingAndRead,
    setBatterySaver,
    setEntranceEffectEnabled,
    setLiveGiftOverlayEnabled,
    setUnreadPerUser,
    setIsRestoringAdminReturn,
    setIgnoredUsers,
    setStarredMessages,
    setPmPinnedUsers,
    setPmMutedUsers,
    setPmArchivedUsers,
    setUserFriends,
    setDailyStreakCount,
    setDailyRewardClaimedToday,
    setActiveCall,
    setIncomingCall
  } = params;

  const appearanceFallbackTimer = window.setTimeout(() => setAppearanceReady(true), 3500);
  let pendingAdminRestoreAbort: { cancelled: boolean } | null = null;
  let offlineGraceLogoutTimer: number | null = null;
  const clearOfflineGraceLogoutTimer = () => {
    if (offlineGraceLogoutTimer !== null) {
      window.clearTimeout(offlineGraceLogoutTimer);
      offlineGraceLogoutTimer = null;
    }
  };

  const scheduleReconnectingBanner = () => {
    if (reconnectBannerTimerRef.current) return;
    const delayMs = Math.max(1, reconnectBannerDelaySecondsRef.current || 10) * 1000;
    reconnectBannerTimerRef.current = window.setTimeout(() => {
      reconnectBannerTimerRef.current = null;
      if (!s.connected && currentUserRef.current && !isForcedLoggedOutRef.current) {
        setConnectionState('reconnecting');
      }
    }, delayMs);
  };

  reg.on('connect', () => {
    notifySocketActivity();
    attachEngineActivityListeners();
    clearOfflineGraceLogoutTimer();
    updateServiceWorkerPresence({
      socketConnected: true,
      presenceState: getCurrentDesiredPresenceState(),
      appVisible: typeof document === 'undefined' || !document.hidden
    });
    if (reconnectBannerTimerRef.current) {
      window.clearTimeout(reconnectBannerTimerRef.current);
      reconnectBannerTimerRef.current = null;
    }
    setIsConnected(true);
    setConnectionState('connected');
    setLoginError(null);

    if (isForcedLoggedOutRef.current) {
      return;
    }

    if (currentUserRef.current) {
      const emitCurrentRestore = () => {
        if (!s.connected || !currentUserRef.current || isForcedLoggedOutRef.current) return;
        s.emit('restoreSession', {
          username: currentUserRef.current.username,
          room: currentUserRef.current?.room || 'الغرفة العامة',
          deviceFingerprint: generateDeviceFingerprint().fingerprintId,
          isIncognito: isIncognitoClientRef.current,
          presenceState: getCurrentDesiredPresenceState(),
          cachedVersions: getCachedVersions()
        });
      };
      void waitForAuthCookieExchange().finally(emitCurrentRestore);
    } else {
      try {
        const pendingAdminRoom =
          peekPendingAdminReturnRoom() ||
          (isRestoringAdminReturnRef.current ? loadUserPrefs().lastRoom || 'الغرفة العامة' : null);
        const savedPrefs = loadUserPrefs();
        const savedMemberRoom =
          !pendingAdminRoom && savedPrefs.username ? savedPrefs.lastRoom || 'الغرفة العامة' : null;
        const targetRestoreRoom = pendingAdminRoom || savedMemberRoom;
        if (targetRestoreRoom) {
          if (pendingAdminRestoreAbort) {
            pendingAdminRestoreAbort.cancelled = true;
          }
          const attemptToken = { cancelled: false };
          pendingAdminRestoreAbort = attemptToken;
          fetch(`${getApiBaseUrl()}/api/auth/session?probe=1`, { credentials: 'include', cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((authData) => {
              if (attemptToken.cancelled) return;
              if (!authData?.authenticated) {
                if (pendingAdminRoom) {
                  clearPendingAdminReturnRoom();
                  setIsRestoringAdminReturn(false);
                }
                return;
              }
              if (currentUserRef.current || isForcedLoggedOutRef.current) {
                clearPendingAdminReturnRoom();
                setIsRestoringAdminReturn(false);
                return;
              }
              const payload = {
                username: authData.username || savedPrefs.username,
                room: targetRestoreRoom,
                deviceFingerprint: generateDeviceFingerprint().fingerprintId,
                isIncognito: isIncognitoClientRef.current,
                presenceState: 'online' as const,
                cachedVersions: getCachedVersions()
              };
              if (s.connected) {
                s.emit('restoreSession', payload);
              }
            })
            .catch(() => {
              if (!attemptToken.cancelled && pendingAdminRoom) {
                setIsRestoringAdminReturn(false);
              }
            });
        } else {
          setIsRestoringAdminReturn(false);
        }
      } catch {
        setIsRestoringAdminReturn(false);
      }
    }

    if (!currentUserRef.current && pendingMessagesQueueRef.current.length > 0) {
      depsRef.current.flushPendingMessagesQueue(s);
    }

    hasConnectedOnceRef.current = true;
    s.emit('keepAlivePing', { timestamp: Date.now() });
  });

  reg.on('keepAlivePong', (data: { timestamp: number; clientTimestamp?: number }) => {
    notifySocketActivity();
    if (data?.clientTimestamp) {
      const latency = Math.max(1, Date.now() - data.clientTimestamp);
      setPingLatency(latency);
      reportSocketRttLatency(latency);
    }
  });

  reg.on('connect_error', () => {
    setIsConnected(false);
    setIsSubmitting(false);
    if (currentUserRef.current && !isForcedLoggedOutRef.current) {
      scheduleReconnectingBanner();
    } else {
      setConnectionState('disconnected');
    }
  });

  reg.on('disconnect', (reason: string) => {
    setIsConnected(false);
    setTypingUsers([]);
    setPmTypingUsers({});
    updateServiceWorkerPresence({ socketConnected: false });
    if (currentUserRef.current && !isForcedLoggedOutRef.current) {
      if (typeof document !== 'undefined' && document.hidden && isPersistOnlineInBackground()) {
        handoffToServiceWorkerBackground('background', false);
      }
      currentUserRef.current = {
        ...currentUserRef.current,
        presenceState: 'offline',
        isSuspendedReconnect: true
      };
      setCurrentUser((prev) =>
        prev ? { ...prev, presenceState: 'offline', isSuspendedReconnect: true } : prev
      );
      if (offlineGraceLogoutTimer === null) {
        const graceMs = (Math.max(10, offlineGraceSecondsRef.current || 60) + 2) * 1000;
        offlineGraceLogoutTimer = window.setTimeout(() => {
          offlineGraceLogoutTimer = null;
          if (!s.connected && currentUserRef.current && !isForcedLoggedOutRef.current) {
            audioManagerRef.current?.dropMicSlot();
            audioManagerRef.current?.resetForRoomSwitch();
            mediaSessionManager.deactivateMedia('active-room-mic');
            mediaSessionManager.exitCallMode();
            stopSilentAudioKeepAlive('session-end');
            stopHeartbeatWorker();
            depsRef.current.clearLocalSessionState(true);
            setRosterUsers([]);
            currentUserRef.current = null;
            setCurrentUser(null);
            setConnectionState('disconnected');
            const timeoutMsg = 'انتهت مهلة إعادة الاتصال بعد انقطاع الإنترنت، تم تسجيل خروجك تلقائياً.';
            setLoginError(timeoutMsg);
            depsRef.current.showToast(timeoutMsg, 'error');
          }
        }, graceMs);
      }
      scheduleReconnectingBanner();
    } else {
      clearOfflineGraceLogoutTimer();
      setConnectionState('disconnected');
    }
    if (reason === 'io server disconnect' && !isForcedLoggedOutRef.current) {
      s.connect();
    }
  });

  reg.on('initialRoster', (data: InitialRosterSocketPayload) => {
    setOnlineCount(
      typeof data.onlineCount === 'number'
        ? data.onlineCount
        : (data.users || []).filter((u) => u.presenceState !== 'offline').length
    );
    setRosterUsers(data.users || []);
    if (typeof data.needsAdminSetup === 'boolean') {
      setNeedsAdminSetup(data.needsAdminSetup);
    }
    if (typeof data.registeredMembersCount === 'number') {
      setRegisteredMembersCount(data.registeredMembersCount);
    }
    if (Array.isArray(data.users)) {
      allConnectedUsersRef.current = data.users;
      setAllConnectedUsers(data.users);
    }
    if (Array.isArray(data.rooms)) {
      setRoomsList(data.rooms);
    }
    if (data.roomStats) {
      setRoomStatsData(data.roomStats);
    }
    if (data.serverSecurity) {
      const incomingSecurity = data.serverSecurity;
      setServerSecurity((prev) => ({ ...prev, ...incomingSecurity }));
      if (typeof incomingSecurity.awayDelaySeconds === 'number') {
        setPresenceAwayDelayMs(incomingSecurity.awayDelaySeconds * 1000);
      }
      if (typeof incomingSecurity.offlineGraceSeconds === 'number') {
        offlineGraceSecondsRef.current = incomingSecurity.offlineGraceSeconds;
      }
      if (typeof incomingSecurity.reconnectBannerDelaySeconds === 'number') {
        reconnectBannerDelaySecondsRef.current = incomingSecurity.reconnectBannerDelaySeconds;
      }
    }
    if (data.filterAlerts) {
      setFilterAlertsList(data.filterAlerts);
      setFilterAlertsCount(data.filterAlerts.length);
    }
    if (data.monitoredWords) {
      setMonitoredWordsList(data.monitoredWords);
    }
    if (data.shortcuts) {
      setShortcuts(data.shortcuts);
    }
    if (data.likesSettings) {
      setLikesSettings(data.likesSettings);
    }
    if (data.rolePermissions) {
      setRolePermissions(data.rolePermissions);
    }
    if (data.generalWelcome) {
      setGeneralWelcome(data.generalWelcome);
    }
    if (!currentUserRef.current && (data.marqueeTicker || (data.serverSecurity && data.serverSecurity.marqueeTicker))) {
      depsRef.current.triggerAnnouncementDisplay(8000);
    }
    if (data.emblemsConfig) {
      const serverEmblems = data.emblemsConfig;
      setEmblemsConfig(serverEmblems);
      if (serverEmblems.falconChatBanner) {
        setFalconChatBanner(serverEmblems.falconChatBanner);
      }
      if (serverEmblems.falconAvatarIcon) {
        setFalconAvatarIcon(serverEmblems.falconAvatarIcon);
      }
      if (serverEmblems.appIconUrl !== undefined) {
        applyLiveDocumentAppIcon(serverEmblems.appIconUrl);
      }
    }
    if (data.membershipDesignCatalog) {
      setMembershipDesignCatalog(data.membershipDesignCatalog);
      if (membershipCatalogFetchedOnceRef) membershipCatalogFetchedOnceRef.current = true;
    }
    if (data.stories) {
      setStoriesList(data.stories);
      if (storiesFetchedOnceRef) storiesFetchedOnceRef.current = true;
    }
    if (data.wallPosts && Array.isArray(data.wallPosts)) {
      const wallCap = Math.max(
        1,
        Number(data.messageRetentionLimits?.wallMaxPosts || messageRetentionLimitsRef.current?.wallMaxPosts) || 100
      );
      setWallPosts(data.wallPosts.slice(0, wallCap));
    } else if (data.wallMeta && typeof data.wallMeta === 'object') {
      const wm = data.wallMeta;
      if (activeDrawerRef.current !== 'wall' && Array.isArray(wm.unreadHintTimestamps)) {
        const unread = wm.unreadHintTimestamps.filter((ts) => ts > lastSeenWallTimeRef.current).length;
        setUnreadWallCount(unread);
      }
    }
    if (data.globalAppearance) {
      const ga = data.globalAppearance;
      const curUsr = currentUserRef.current;
      if (ga.theme && ga.activeThemeStyle) {
        registerThemeStyle(ga.theme, ga.activeThemeStyle);
      }
      if (Array.isArray(ga.customThemes)) {
        setCustomThemes(ga.customThemes);
      }
      if (ga.theme && !curUsr?.theme) {
        setActiveTheme(ga.theme);
      }
      if (ga.fontFamily && !curUsr?.fontFamily) {
        ensureFontLoaded(ga.fontFamily);
        setFontFamily(ga.fontFamily);
      }
      if (ga.fontWeight && !curUsr?.fontWeight) {
        setChatFontWeight(ga.fontWeight);
      }
      if (ga.wallpaper && !curUsr?.wallpaper) {
        setActiveWallpaper(ga.wallpaper);
      }
      if (ga.bubbleStyle && !curUsr?.bubbleStyle) {
        setBubbleStyle(ga.bubbleStyle);
      }
      if (ga.bannerUrl !== undefined) {
        setFalconChatBanner(ga.bannerUrl || data.emblemsConfig?.falconChatBanner || DEFAULT_FALCON_CHAT_BANNER);
      }
      if (ga.logoUrl !== undefined) {
        setFalconAvatarIcon(ga.logoUrl || data.emblemsConfig?.falconAvatarIcon || DEFAULT_FALCON_AVATAR_ICON);
      }
      if (typeof ga.memberBannerScale === 'number' && Number.isFinite(ga.memberBannerScale)) {
        const clampedBanner = Math.min(240, Math.max(60, Math.round(ga.memberBannerScale)));
        setMemberBannerScale(clampedBanner);
      }
      if (typeof ga.memberAvatarScale === 'number' && Number.isFinite(ga.memberAvatarScale)) {
        const clampedAvatar = Math.min(240, Math.max(60, Math.round(ga.memberAvatarScale)));
        setMemberAvatarScale(clampedAvatar);
      }
    }
    if (data.recentLogins && Array.isArray(data.recentLogins)) {
      const list: RecentLoginEntry[] = data.recentLogins.map((e) => ({
        username: e.username,
        displayName: e.displayName || e.username,
        avatar: e.avatar || e.avatarUrl || falconIcon,
        avatarUrl: e.avatarUrl || e.avatar || falconIcon,
        nameBannerUrl: e.nameBannerUrl,
        nameColor: e.nameColor,
        nameGradient: e.nameGradient,
        statusQuote: e.statusQuote,
        statusColor: e.statusColor,
        flag: e.flag || '🇾🇪',
        flagNumber: typeof e.flagNumber === 'number' ? e.flagNumber : undefined,
        room: e.room || 'الغرفة العامة',
        role: e.role || 'member',
        loginTime: e.loginTime || e.time || 'الآن',
        timestamp: e.timestamp || Date.now()
      }));
      setRecentLogins(list);
    }
    if (data.rolesConfig && Array.isArray(data.rolesConfig)) {
      setRolesConfig(data.rolesConfig);
    }
    if (data.rolePermissions) {
      setRolePermissions(data.rolePermissions);
    }
    if (data.messageRetentionLimits) {
      const lim: MessageRetentionLimits = {
        ...data.messageRetentionLimits,
        ephemeralRoomsMode: data.messageRetentionLimits.ephemeralRoomsMode !== false,
        ephemeralPrivateMode: data.messageRetentionLimits.ephemeralPrivateMode !== false
      };
      setMessageRetentionLimits(lim);
      messageRetentionLimitsRef.current = lim;
      if (lim.ephemeralRoomsMode !== false) {
        roomMessagesCacheRef.current.clear();
        roomHistoryMetaHasMoreRef.current.clear();
        setHasMoreOlderRoomMsgs(false);
      }
      if (lim.ephemeralPrivateMode !== false) {
        removeMigratedStorage('session', APP_SESSION_KEYS.PRIVATE_MESSAGES);
        setHasMoreOlderPm(false);
      }
      if (typeof lim.roomMaxMessages === 'number' && lim.roomMaxMessages > 0) {
        setMessages((prev) => depsRef.current.pruneMessagesByRoomLimit(prev, lim.roomMaxMessages));
      }
      if (typeof lim.privateMaxMessages === 'number' && lim.privateMaxMessages > 0) {
        const pmCap = Math.max(1, lim.privateMaxMessages);
        setPrivateMessages((prev) => (prev.length > pmCap ? prev.slice(-pmCap) : prev));
      }
      if (typeof lim.wallMaxPosts === 'number' && lim.wallMaxPosts > 0) {
        const wallCap = Math.max(1, lim.wallMaxPosts);
        setWallPosts((prev) => (prev.length > wallCap ? prev.slice(0, wallCap) : prev));
      }
    }
    if (data.chatQualitySettings) {
      const normalizedQuality = setServerChatQualitySettings(data.chatQualitySettings);
      setChatQualitySettings(normalizedQuality);
    }
    const srvVer = data.versions;
    if (srvVer && typeof srvVer === 'object') {
      const hasWallPayload = Array.isArray(data.wallPosts);
      if (hasWallPayload && srvVer.wall) {
        clientWallVersionRef.current = srvVer.wall;
      }
      if (srvVer.stories && latestServerStoriesVersionRef) {
        latestServerStoriesVersionRef.current = srvVer.stories;
        if (data.stories && clientStoriesVersionRef) {
          clientStoriesVersionRef.current = srvVer.stories;
        } else if (
          activeDrawerRef.current === 'wall' &&
          clientStoriesVersionRef?.current !== srvVer.stories
        ) {
          s.emit('getStories', {
            cachedVersion: storiesFetchedOnceRef?.current ? clientStoriesVersionRef?.current : undefined
          });
        }
      }
      if (srvVer.membershipCatalog && latestServerMembershipCatalogVersionRef) {
        latestServerMembershipCatalogVersionRef.current = srvVer.membershipCatalog;
        if (data.membershipDesignCatalog && clientMembershipCatalogVersionRef) {
          clientMembershipCatalogVersionRef.current = srvVer.membershipCatalog;
        }
      }
      const {
        wall: _deferredWallVer,
        stories: _deferredStoriesVer,
        membershipCatalog: _deferredCatalogVer,
        registeredMembers: _deferredRegVer,
        roomStats: _volatileRoomStatsVer,
        recentLogins: _volatileRecentLoginsVer,
        ...syncableVersions
      } = srvVer;
      const persistedVersions = hasWallPayload && srvVer.wall
        ? { ...syncableVersions, wall: srvVer.wall }
        : syncableVersions;
      saveDeltaCachePatch({
        versions: persistedVersions,
        data: {
          ...(data.shortcuts ? { shortcuts: data.shortcuts } : {}),
          ...(data.emblemsConfig ? { emblemsConfig: data.emblemsConfig } : {}),
          ...(data.rolesConfig ? { rolesConfig: data.rolesConfig } : {}),
          ...(data.rolePermissions ? { rolePermissions: data.rolePermissions } : {}),
          ...(data.globalAppearance ? { globalAppearance: data.globalAppearance } : {}),
          ...(data.generalWelcome ? { generalWelcome: data.generalWelcome } : {}),
          ...(data.likesSettings ? { likesSettings: data.likesSettings } : {}),
          ...(data.stories ? { stories: data.stories } : {}),
          ...(hasWallPayload ? { wallPosts: data.wallPosts } : {}),
          ...(Array.isArray(data.rooms) ? { rooms: data.rooms } : {}),
          ...(data.serverSecurity ? { serverSecurity: data.serverSecurity } : {}),
          ...(data.messageRetentionLimits ? { messageRetentionLimits: data.messageRetentionLimits } : {}),
          ...(data.chatQualitySettings ? { chatQualitySettings: data.chatQualitySettings } : {})
        }
      });
    }
    setAppearanceReady(true);
  });

  reg.on('roomJoined', ({ user }: { user: User }) => {
    const prevRoom = currentUserRef.current?.room;
    const prevRoomLower = (prevRoom || '').trim().toLowerCase();
    const nextRoomLower = (user.room || '').trim().toLowerCase();
    const isEphemeralRooms = messageRetentionLimitsRef.current?.ephemeralRoomsMode !== false;
    if (
      !isEphemeralRooms &&
      prevRoomLower &&
      prevRoomLower !== 'خارج الغرف' &&
      prevRoomLower !== nextRoomLower &&
      messagesRef.current.length > 0
    ) {
      roomMessagesCacheRef.current.set(prevRoomLower, {
        messages: messagesRef.current,
        hasMore: Boolean(roomHistoryMetaHasMoreRef.current.get(prevRoomLower)),
        cachedAt: Date.now()
      });
      if (roomMessagesCacheRef.current.size > 15) {
        const oldestKey = roomMessagesCacheRef.current.keys().next().value;
        if (oldestKey) roomMessagesCacheRef.current.delete(oldestKey);
      }
    }
    setCurrentUser(user);
    currentUserRef.current = user;
    if (typeof user.uiScalePercent === 'number') {
      setUiScalePercent(clampUiScalePercent(user.uiScalePercent));
    }
    roomEntryTimestampRef.current = Date.now();
    lastRoomSyncAtRef.current = Date.now();
    forceRoomScrollBottomRef.current = true;
    saveUserPrefs({ lastRoom: user.room || 'الغرفة العامة' });
    audioManagerRef.current?.resetForRoomSwitch();
    audioManagerRef.current?.setAdminMuted(Boolean(user.isVoiceMutedByAdmin));
    mediaSessionManager.deactivateMedia('active-room-mic');
    if (prevRoom && prevRoom !== user.room) {
      cleanupClientLiveSession(true);
      setPinnedChatMessage(null);
      setPinnedMessagesMulti([]);
      setPinnedTopic('');
      setTypingUsers([]);
    }
    if (!liveMediaStreamRef.current) {
      mediaSessionManager.exitCallMode();
    }
    setVoiceAutoplayBlocked(false);
    if (!user.isInWaitingRoom) {
      setWaitingRoomInfo(null);
    }
    if (isEphemeralRooms) {
      roomMessagesCacheRef.current.clear();
      roomHistoryMetaHasMoreRef.current.clear();
      depsRef.current.dismissRoomSkeleton();
      setMessages([]);
      setHasMoreOlderRoomMsgs(false);
    } else {
      const cachedRoom = nextRoomLower ? roomMessagesCacheRef.current.get(nextRoomLower) : undefined;
      if (cachedRoom && cachedRoom.messages.length > 0 && !user.isInWaitingRoom) {
        depsRef.current.dismissRoomSkeleton();
        setMessages(cachedRoom.messages);
        setHasMoreOlderRoomMsgs(cachedRoom.hasMore);
      } else {
        depsRef.current.triggerRoomSkeleton();
        setMessages([]);
        setHasMoreOlderRoomMsgs(false);
      }
    }
  });

  reg.on(
    'waitingRoomEntered',
    (payload: { targetRoom: string; reason: string; welcomeMessage?: string; enteredAt: number }) => {
      if (payload) {
        setWaitingRoomInfo(payload);
      }
      setCurrentUser((prev) =>
        prev ? { ...prev, isInWaitingRoom: true, waitingRoomTargetRoom: payload?.targetRoom } : prev
      );
    }
  );

  reg.on('waitingRoomApproved', (payload: { room: string; approvedBy?: string }) => {
    setWaitingRoomInfo(null);
    setCurrentUser((prev) => (prev ? { ...prev, isInWaitingRoom: false, room: payload?.room || prev.room } : prev));
    sounds.playGeneralAlertPing();
    depsRef.current.showToast(
      `✅ تمت الموافقة على دخولك إلى [${payload?.room || 'الغرفة العامة'}]${payload?.approvedBy ? ` بواسطة ${payload.approvedBy}` : ''}`,
      'success'
    );
    confetti({ particleCount: 45, spread: 65, origin: { y: 0.7 } });
  });

  reg.on('profileUpdated', ({ user }: { user: User }) => {
    setCurrentUser(user);
    currentUserRef.current = user;
    setSettingName(user.displayName || user.username);
    setSettingQuote(user.statusQuote);
    setSettingAvatar(user.avatarUrl || '');
    setSettingNameColor(user.nameColor || '');
    setSettingTextColor(user.textColor || '');
    setSettingStatusColor(user.statusColor || '');
    setNameGradient(user.nameGradient || '');
    saveUserPrefs({
      ...(user.role !== 'guest' ? { username: user.username } : {}),
      displayName: user.displayName || user.username,
      avatarUrl: optimizeCloudinaryImageUrl(user.avatarUrl, { isAvatar: true }) || user.avatarUrl,
      nameColor: user.nameColor || undefined,
      textColor: user.textColor || undefined,
      statusColor: user.statusColor || undefined,
      nameGradient: user.nameGradient || ''
    });
    syncServiceWorkerSession({
      username: user.username,
      room: user.room || 'الغرفة العامة',
      keepOnline: depsRef.current.keepAlivePlayerEnabled,
      socketConnected: Boolean(s.connected)
    }).catch(() => {});
  });

  reg.on('loginSuccess', ({ user, cookieGrant }: { user: User; cookieGrant?: string }) => {
    if (pendingAdminRestoreAbort) {
      pendingAdminRestoreAbort.cancelled = true;
      pendingAdminRestoreAbort = null;
    }
    setIsRestoringAdminReturn(false);
    if (cookieGrant) {
      depsRef.current.exchangeCookieGrant(cookieGrant).catch(() => {});
    }
    roomEntryTimestampRef.current = Date.now();
    setCurrentUser(user);
    currentUserRef.current = user;
    setSettingName(user.displayName || user.username);
    setSettingQuote(user.statusQuote);
    setSettingAvatar(user.avatarUrl || '');

    const persistentNameColor = user.nameColor || '';
    const persistentTextColor = user.textColor || '';
    const persistentStatusColor = user.statusColor || '';
    const persistentNameGradient = user.nameGradient || '';
    const fallbackGlobalAppearance = readDeltaCache().data.globalAppearance || getResolvedBootAppearance();
    const resolvedTheme = user.theme || fallbackGlobalAppearance?.theme || 'pearl-gray-calm';
    const resolvedFontFamily = user.fontFamily || fallbackGlobalAppearance?.fontFamily || 'Cairo';
    const resolvedFontWeight = user.fontWeight || fallbackGlobalAppearance?.fontWeight || 'default';
    const resolvedWallpaper = user.wallpaper !== undefined ? (user.wallpaper || 'default') : (fallbackGlobalAppearance?.wallpaper || 'default');
    const resolvedBubbleStyle = user.bubbleStyle || fallbackGlobalAppearance?.bubbleStyle || 'modern';
    const resolvedFontSize = user.fontSize || 'base';
    setSettingNameColor(persistentNameColor);
    setSettingTextColor(persistentTextColor);
    setSettingStatusColor(persistentStatusColor);
    setNameGradient(persistentNameGradient);
    setActiveTheme(resolvedTheme);
    ensureFontLoaded(resolvedFontFamily);
    setFontFamily(resolvedFontFamily);
    setChatFontWeight(resolvedFontWeight);
    setActiveWallpaper(resolvedWallpaper);
    setBubbleStyle(resolvedBubbleStyle);
    const fontNumMap: Record<string, number> = { sm: 12, base: 14, lg: 16, xl: 18 };
    setChatFontSize(resolvedFontSize);
    const loginUiScale =
      typeof user.uiScalePercent === 'number'
        ? clampUiScalePercent(user.uiScalePercent)
        : DEFAULT_UI_SCALE_PERCENT;
    setUiScalePercent(loginUiScale);
    setPmPrivacyMode(user.pmPrivacyMode || (user.isPmDisabled ? 'none' : 'all'));
    setIsPmDisabled(Boolean(user.isPmDisabled || user.pmPrivacyMode === 'none'));
    setHideTypingAndRead(Boolean(user.hideTypingAndRead));
    setBatterySaver(Boolean(user.batterySaver));
    setEntranceEffectEnabled(user.entranceEffectEnabled !== false);
    setLiveGiftOverlayEnabled(user.liveGiftOverlayEnabled !== false);
    setBookmarkedWallIds(Array.isArray(user.bookmarkedWallPosts) ? user.bookmarkedWallPosts : []);
    const prevStoredUsername = (loadUserPrefs().username || '').trim().toLowerCase();
    const isGuestRole = user.role === 'guest' || user.role === 'visitor';
    const nextUsernameLower = String(user.username || '').trim().toLowerCase();
    const isAccountSwitch = Boolean(prevStoredUsername && nextUsernameLower && prevStoredUsername !== nextUsernameLower);
    if (isGuestRole || isAccountSwitch) {
      setIgnoredUsers([]);
      setStarredMessages([]);
      setPmPinnedUsers([]);
      setPmMutedUsers([]);
      setPmArchivedUsers([]);
      setUserFriends([]);
      setDailyStreakCount(0);
      setDailyRewardClaimedToday(false);
      clearAccountScopedLocalStorage();
    }

    setIsSubmitting(false);
    setLoginError(null);
    setMessages([]);
    setHasMoreOlderRoomMsgs(false);
    setPrivateMessages([]);
    roomMessagesCacheRef.current.clear();
    roomHistoryMetaHasMoreRef.current.clear();
    lastRoomSyncAtRef.current = 0;
    isPendingRestoreHistoryRef.current = false;
    fetchedPmHistoryPartnersRef.current.clear();
    setUnreadPerUser({});
    removeMigratedStorage('session', APP_SESSION_KEYS.UNREAD_PM);
    if (messageRetentionLimitsRef.current?.ephemeralRoomsMode !== false) {
      depsRef.current.dismissRoomSkeleton();
    } else {
      depsRef.current.triggerRoomSkeleton();
    }
    saveUserPrefs({
      username: user.role !== 'guest' ? user.username : undefined,
      displayName: user.displayName || user.username,
      avatarUrl: optimizeCloudinaryImageUrl(user.avatarUrl, { isAvatar: true }) || user.avatarUrl,
      lastRoom: user.room || 'الغرفة العامة',
      nameColor: persistentNameColor || undefined,
      textColor: persistentTextColor || undefined,
      statusColor: persistentStatusColor || undefined,
      nameGradient: persistentNameGradient,
      uiScalePercent: loginUiScale,
      chatFontSize: fontNumMap[resolvedFontSize] || 14,
      theme: user.theme || undefined,
      fontFamily: user.fontFamily || undefined,
      chatFontWeight: user.fontWeight || undefined,
      wallpaper: user.wallpaper || undefined,
      bubbleStyle: user.bubbleStyle || undefined,
      ...(typeof user.entranceEffectEnabled === 'boolean'
        ? { entranceEffectEnabled: user.entranceEffectEnabled }
        : {}),
      ...(typeof user.liveGiftOverlayEnabled === 'boolean'
        ? { liveGiftOverlayEnabled: user.liveGiftOverlayEnabled }
        : {})
    });
    syncServiceWorkerSession({
      username: user.username,
      room: user.room || 'الغرفة العامة',
      keepOnline: depsRef.current.keepAlivePlayerEnabled,
      socketConnected: Boolean(s.connected)
    }).catch(() => {});
    clearPendingAdminReturnRoom();
    requestScreenWakeLock();
    if (depsRef.current.keepAlivePlayerEnabled) {
      startSilentAudioKeepAlive(depsRef.current.buildKeepAliveMediaInfo(user.username, user.room || 'الغرفة العامة'));
    }
    startHeartbeatWorker(s);
    depsRef.current.triggerAnnouncementDisplay(8000);
    if (user.isInWaitingRoom) {
      depsRef.current.showToast('⏳ تم تحويلك إلى غرفة الانتظار بانتظار موافقة الإدارة.', 'info');
    } else {
      depsRef.current.showToast(`أهلاً بك يا ${user.displayName || user.username} في شات حسان برو! 🦅`, 'success');
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.8 } });
    }
  });

  reg.on('sessionRestored', ({ user, cookieGrant }: { user: User; cookieGrant?: string }) => {
    if (pendingAdminRestoreAbort) {
      pendingAdminRestoreAbort.cancelled = true;
      pendingAdminRestoreAbort = null;
    }
    clearPendingAdminReturnRoom();
    setIsRestoringAdminReturn(false);
    if (cookieGrant) {
      depsRef.current.exchangeCookieGrant(cookieGrant).catch(() => {});
    }
    setCurrentUser(user);
    currentUserRef.current = user;
    setSettingName(user.displayName || user.username);
    setSettingQuote(user.statusQuote);
    setSettingAvatar(user.avatarUrl || '');
    if (messagesRef.current.length === 0) {
      isPendingRestoreHistoryRef.current = false;
      forceRoomScrollBottomRef.current = true;
      if (messageRetentionLimitsRef.current?.ephemeralRoomsMode !== false) {
        depsRef.current.dismissRoomSkeleton();
      } else {
        depsRef.current.triggerRoomSkeleton();
      }
    } else {
      isPendingRestoreHistoryRef.current = true;
    }
    fetchedPmHistoryPartnersRef.current.clear();
    if (
      messageRetentionLimitsRef.current?.ephemeralPrivateMode === false &&
      activeDrawerRef.current === 'pm' &&
      selectedPmUserRef.current?.username
    ) {
      const partnerName = selectedPmUserRef.current.username;
      fetchedPmHistoryPartnersRef.current.add(partnerName.trim().toLowerCase());
      s.emit('getPrivateChatHistory', { partnerUsername: partnerName });
    } else if (messageRetentionLimitsRef.current?.ephemeralPrivateMode !== false) {
      setHasMoreOlderPm(false);
    }

    const persistentNameColor = user.nameColor || '';
    const persistentTextColor = user.textColor || '';
    const persistentStatusColor = user.statusColor || '';
    const persistentNameGradient = user.nameGradient || '';
    const fallbackGlobalAppearance = readDeltaCache().data.globalAppearance || getResolvedBootAppearance();
    const resolvedTheme = user.theme || fallbackGlobalAppearance?.theme || 'pearl-gray-calm';
    const resolvedFontFamily = user.fontFamily || fallbackGlobalAppearance?.fontFamily || 'Cairo';
    const resolvedFontWeight = user.fontWeight || fallbackGlobalAppearance?.fontWeight || 'default';
    const resolvedWallpaper = user.wallpaper !== undefined ? (user.wallpaper || 'default') : (fallbackGlobalAppearance?.wallpaper || 'default');
    const resolvedBubbleStyle = user.bubbleStyle || fallbackGlobalAppearance?.bubbleStyle || 'modern';
    const resolvedFontSize = user.fontSize || 'base';
    setSettingNameColor(persistentNameColor);
    setSettingTextColor(persistentTextColor);
    setSettingStatusColor(persistentStatusColor);
    setNameGradient(persistentNameGradient);
    setActiveTheme(resolvedTheme);
    ensureFontLoaded(resolvedFontFamily);
    setFontFamily(resolvedFontFamily);
    setChatFontWeight(resolvedFontWeight);
    setActiveWallpaper(resolvedWallpaper);
    setBubbleStyle(resolvedBubbleStyle);
    const fontNumMap: Record<string, number> = { sm: 12, base: 14, lg: 16, xl: 18 };
    setChatFontSize(resolvedFontSize);
    const restoredUiScale =
      typeof user.uiScalePercent === 'number'
        ? clampUiScalePercent(user.uiScalePercent)
        : DEFAULT_UI_SCALE_PERCENT;
    setUiScalePercent(restoredUiScale);
    setPmPrivacyMode(user.pmPrivacyMode || (user.isPmDisabled ? 'none' : 'all'));
    setIsPmDisabled(Boolean(user.isPmDisabled || user.pmPrivacyMode === 'none'));
    setHideTypingAndRead(Boolean(user.hideTypingAndRead));
    setBatterySaver(Boolean(user.batterySaver));
    setEntranceEffectEnabled(user.entranceEffectEnabled !== false);
    setLiveGiftOverlayEnabled(user.liveGiftOverlayEnabled !== false);
    setBookmarkedWallIds(Array.isArray(user.bookmarkedWallPosts) ? user.bookmarkedWallPosts : []);
    if (user.role === 'guest' || user.role === 'visitor') {
      setIgnoredUsers([]);
      setStarredMessages([]);
      setPmPinnedUsers([]);
      setPmMutedUsers([]);
      setPmArchivedUsers([]);
      setUserFriends([]);
      setDailyStreakCount(0);
      setDailyRewardClaimedToday(false);
      clearAccountScopedLocalStorage();
    }

    setIsSubmitting(false);
    setLoginError(null);
    saveUserPrefs({
      username: user.role !== 'guest' ? user.username : undefined,
      displayName: user.displayName || user.username,
      avatarUrl: optimizeCloudinaryImageUrl(user.avatarUrl, { isAvatar: true }) || user.avatarUrl,
      lastRoom: user.room || 'الغرفة العامة',
      nameColor: persistentNameColor || undefined,
      textColor: persistentTextColor || undefined,
      statusColor: persistentStatusColor || undefined,
      nameGradient: persistentNameGradient,
      uiScalePercent: restoredUiScale,
      chatFontSize: fontNumMap[resolvedFontSize] || 14,
      theme: user.theme || undefined,
      fontFamily: user.fontFamily || undefined,
      chatFontWeight: user.fontWeight || undefined,
      wallpaper: user.wallpaper || undefined,
      bubbleStyle: user.bubbleStyle || undefined,
      ...(typeof user.entranceEffectEnabled === 'boolean'
        ? { entranceEffectEnabled: user.entranceEffectEnabled }
        : {}),
      ...(typeof user.liveGiftOverlayEnabled === 'boolean'
        ? { liveGiftOverlayEnabled: user.liveGiftOverlayEnabled }
        : {})
    });
    clearOfflineGraceLogoutTimer();
    const desiredPresence = getCurrentDesiredPresenceState();
    syncServiceWorkerSession({
      username: user.username,
      room: user.room || 'الغرفة العامة',
      keepOnline: depsRef.current.keepAlivePlayerEnabled,
      socketConnected: Boolean(s.connected),
      presenceState: desiredPresence,
      appVisible: typeof document === 'undefined' || !document.hidden
    }).catch(() => {});
    requestScreenWakeLock();
    if (depsRef.current.keepAlivePlayerEnabled) {
      const info = depsRef.current.buildKeepAliveMediaInfo(user.username, user.room || 'الغرفة العامة');
      const activeKind = mediaSessionManager.getActiveMediaKind();
      const higherMediaActive =
        Boolean(floatingVideoStateRef.current) ||
        mediaSessionManager.isCallModeActive() ||
        (Boolean(activeKind) && activeKind !== 'keepalive');
      if (isKeepAliveManuallyPaused() || higherMediaActive) {
        updateMediaSessionMetadata(info);
      } else {
        startSilentAudioKeepAlive(info);
      }
    }
    startHeartbeatWorker(s);
    depsRef.current.flushPendingMessagesQueue(s);
    if (pendingCallActionRef.current) {
      const callAct = pendingCallActionRef.current;
      pendingCallActionRef.current = null;
      s.emit('pmCallAnswer', {
        callId: callAct.callId,
        toId: callAct.toId,
        toUsername: callAct.toUsername,
        accepted: callAct.type === 'answer'
      });
    }

    const lastMsg = messagesRef.current[messagesRef.current.length - 1];
    const sinceTs = lastMsg?.timestamp || roomEntryTimestampRef.current;
    if (sinceTs) {
      setLastRoomSyncEmitAt(Date.now());
      s.emit('syncRoomMessages', {
        roomId: user.room || 'الغرفة العامة',
        lastTimestamp: sinceTs,
        lastSyncAt: lastRoomSyncAtRef.current || sinceTs
      });
    }
    audioManagerRef.current?.setAdminMuted(Boolean(user.isVoiceMutedByAdmin));
    if (user.micSlot !== null && !audioManagerRef.current?.isInVoice) {
      s.emit('dropMic');
      setCurrentUser((prev) => (prev ? { ...prev, micSlot: null, isVoice: false, isSpeaking: false } : null));
    }
  });

  reg.on('sessionRestoreFailed', (data?: { reason?: string }) => {
    clearOfflineGraceLogoutTimer();
    clearPendingAdminReturnRoom();
    setIsRestoringAdminReturn(false);
    const exitingLower = currentUserRef.current?.username?.trim().toLowerCase() || '';
    audioManagerRef.current?.dropMicSlot();
    audioManagerRef.current?.resetForRoomSwitch();
    cleanupClientLiveSession(true);
    mediaSessionManager.deactivateMedia('active-room-mic');
    mediaSessionManager.exitCallMode();
    setActiveCall(null);
    setIncomingCall(null);
    earlyCallSignalsRef.current = [];
    roomMessagesCacheRef.current.clear();
    roomHistoryMetaHasMoreRef.current.clear();
    lastRoomSyncAtRef.current = 0;
    isPendingRestoreHistoryRef.current = false;
    depsRef.current.clearLocalSessionState(false);
    stopSilentAudioKeepAlive('session-end');
    stopHeartbeatWorker();
    setRosterUsers([]);
    if (exitingLower) {
      const nextConnected = allConnectedUsersRef.current.filter(
        (u) => u.username.trim().toLowerCase() !== exitingLower
      );
      allConnectedUsersRef.current = nextConnected;
      setAllConnectedUsers(nextConnected);
      setOnlineCount(nextConnected.filter((u) => u.presenceState !== 'offline').length);
    }
    if (currentUserRef.current) {
      currentUserRef.current = null;
      setCurrentUser(null);
      const reasonMsg = data?.reason || 'انتهت صلاحية الجلسة أو تم تسجيل الدخول من جهاز آخر.';
      setLoginError(reasonMsg);
      depsRef.current.showToast(reasonMsg, 'error');
      if (s.connected) s.emit('getRecentLogins');
    }
  });

  reg.on('loggedOutSuccess', () => {
    if (pendingAdminRestoreAbort) {
      pendingAdminRestoreAbort.cancelled = true;
      pendingAdminRestoreAbort = null;
    }
    clearOfflineGraceLogoutTimer();
    clearPendingAdminReturnRoom();
    setIsRestoringAdminReturn(false);
    const exitingLower = currentUserRef.current?.username?.trim().toLowerCase() || '';
    setIsSubmitting(false);
    stopSilentAudioKeepAlive('session-end');
    stopHeartbeatWorker();
    roomMessagesCacheRef.current.clear();
    roomHistoryMetaHasMoreRef.current.clear();
    lastRoomSyncAtRef.current = 0;
    isPendingRestoreHistoryRef.current = false;
    setRosterUsers([]);
    if (exitingLower) {
      const nextConnected = allConnectedUsersRef.current.filter(
        (u) => u.username.trim().toLowerCase() !== exitingLower
      );
      allConnectedUsersRef.current = nextConnected;
      setAllConnectedUsers(nextConnected);
      setOnlineCount(nextConnected.filter((u) => u.presenceState !== 'offline').length);
    }
    if (currentUserRef.current) {
      currentUserRef.current = null;
      setCurrentUser(null);
    }
    depsRef.current.clearLocalSessionState(true);
    if (s.connected) s.emit('getRecentLogins');
  });

  reg.on('adminBootstrapStatus', (d: { needsAdminSetup?: boolean }) => {
    if (typeof d?.needsAdminSetup === 'boolean') {
      setNeedsAdminSetup(d.needsAdminSetup);
    }
  });

  reg.on('sessionTokenRefreshed', ({ cookieGrant }: { cookieGrant?: string }) => {
    if (cookieGrant) {
      depsRef.current.exchangeCookieGrant(cookieGrant).catch(() => {});
    }
    const u = currentUserRef.current;
    if (u) {
      syncServiceWorkerSession({
        username: u.username,
        room: u.room || 'الغرفة العامة',
        keepOnline: depsRef.current.keepAlivePlayerEnabled,
        socketConnected: Boolean(s.connected),
        presenceState: getCurrentDesiredPresenceState(),
        appVisible: typeof document === 'undefined' || !document.hidden
      }).catch(() => {});
    }
  });

  reg.on('loginError', (msg: string) => {
    if (!currentUserRef.current) {
      stopSilentAudioKeepAlive('session-end');
    }
    sounds.playError();
    setLoginError(msg);
    setIsSubmitting(false);
    depsRef.current.showToast(msg, 'error');
  });

  reg.on(
    'userMemberDataSync',
    ({
      ignoredUsers: serverIgnored,
      starredMessages: serverStarred,
      friends: serverFriends,
      pmPinnedUsers: serverPmPinned,
      pmMutedUsers: serverPmMuted,
      pmArchivedUsers: serverPmArchived,
      dailyStreak: serverDailyStreak,
      lastDailyRewardDate: serverLastDailyRewardDate
    }: {
      ignoredUsers?: string[];
      starredMessages?: StarredMessageItem[];
      friends?: string[];
      pmPinnedUsers?: string[];
      pmMutedUsers?: string[];
      pmArchivedUsers?: string[];
      dailyStreak?: number;
      lastDailyRewardDate?: string;
    }) => {
      if (Array.isArray(serverIgnored)) {
        setIgnoredUsers(serverIgnored);
        const compactedIgnored = compactStringListForStorage(
          serverIgnored,
          IGNORED_USERS_LOCAL_CAP,
          IGNORED_USERS_LOCAL_MAX_BYTES
        );
        if (compactedIgnored.length === 0) {
          removeMigratedStorage('local', APP_LOCAL_KEYS.IGNORED_USERS);
        } else {
          writeMigratedStorage('local', APP_LOCAL_KEYS.IGNORED_USERS, JSON.stringify(compactedIgnored));
        }
      }
      if (Array.isArray(serverStarred)) {
        setStarredMessages(serverStarred);
        const compactedStarred = compactStarredMessagesForStorage(serverStarred);
        if (compactedStarred.length === 0) {
          removeMigratedStorage('local', APP_LOCAL_KEYS.STARRED_MESSAGES);
        } else {
          writeMigratedStorage('local', APP_LOCAL_KEYS.STARRED_MESSAGES, JSON.stringify(compactedStarred));
        }
      }
      if (Array.isArray(serverFriends)) {
        setUserFriends(serverFriends);
      }
      if (Array.isArray(serverPmPinned)) {
        setPmPinnedUsers(serverPmPinned);
        try {
          const compactedPinned = compactStringListForStorage(serverPmPinned);
          if (compactedPinned.length === 0) localStorage.removeItem('ch_pm_pinned');
          else localStorage.setItem('ch_pm_pinned', JSON.stringify(compactedPinned));
        } catch {}
      }
      if (Array.isArray(serverPmMuted)) {
        setPmMutedUsers(serverPmMuted);
        pmMutedUsersRef.current = serverPmMuted;
        try {
          const compactedMuted = compactStringListForStorage(serverPmMuted);
          if (compactedMuted.length === 0) localStorage.removeItem('ch_pm_muted');
          else localStorage.setItem('ch_pm_muted', JSON.stringify(compactedMuted));
        } catch {}
      }
      if (Array.isArray(serverPmArchived)) {
        setPmArchivedUsers(serverPmArchived);
        try {
          const compactedArchived = compactStringListForStorage(serverPmArchived);
          if (compactedArchived.length === 0) localStorage.removeItem('ch_pm_archived');
          else localStorage.setItem('ch_pm_archived', JSON.stringify(compactedArchived));
        } catch {}
      }
      if (typeof serverDailyStreak === 'number') {
        setDailyStreakCount(serverDailyStreak);
      }
      if (typeof serverLastDailyRewardDate === 'string') {
        const todayKey = new Date().toISOString().slice(0, 10);
        setDailyRewardClaimedToday(serverLastDailyRewardDate === todayKey);
      }
    }
  );

  reg.on('dailyRewardResult', (res: { ok?: boolean; claimedToday?: boolean; streak?: number }) => {
    if (!res) return;
    if (typeof res.streak === 'number') {
      setDailyStreakCount(res.streak);
    }
    if (res.claimedToday || res.ok) {
      setDailyRewardClaimedToday(true);
    }
  });

  return () => {
    window.clearTimeout(appearanceFallbackTimer);
    clearOfflineGraceLogoutTimer();
    if (pendingAdminRestoreAbort) {
      pendingAdminRestoreAbort.cancelled = true;
      pendingAdminRestoreAbort = null;
    }
    reg.cleanup();
  };
}
