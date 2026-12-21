import type { Socket } from 'socket.io-client';
import { createSocketEventRegistry } from './socketEventRegistry';
import confetti from '../../utils/confetti';
import { sounds } from '../../utils/soundEffects';
import { DEFAULT_AVATAR_SVG } from '../../utils/avatarConstants';
import { saveDeltaCachePatch } from '../../utils/clientDeltaCache';
import { applyLiveDocumentAppIcon } from '../../utils/appIconSync';
import { APP_SESSION_KEYS, removeMigratedStorage } from '../../utils/storageKeys';
import { setPresenceAwayDelayMs } from '../../utils/connectionKeepAlive';
import { setServerChatQualitySettings } from '../../utils/networkQualityEngine';
import { sendBrowserNotification } from '../../utils/browserNotifications';
import type { ChatShortcut } from '../../utils/chatShortcuts';
import type { EmblemsConfig } from '../../utils/emblemsSystem';
import type { MembershipDesignCatalog } from '../../constants/membershipDesigns';
import type { RevealedNicksInfo } from '../../components/AudioAlertsAndRevealModals';
import type { RegisterChatSocketEventsParams } from '../registerChatSocketEvents';
import type {
  BannedRecord,
  ChatQualitySettings,
  FilterAlertItem,
  LikesThresholdSettings,
  MessageRetentionLimits,
  MonitorEvent,
  MutedRecord,
  RecentLoginEntry,
  RoleDefinition,
  RolePermissions,
  ServerSecuritySettings,
  StaffMemo,
  WaitingRoomUserItem
} from '../../types/chat';

export interface ModerationAndConfigSocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
}

export function registerModerationAndConfigSocketEvents(
  ctx: ModerationAndConfigSocketBridgeContext
): () => void {
  const { socket: s, params } = ctx;
  const reg = createSocketEventRegistry(s);
  const falconIcon = DEFAULT_AVATAR_SVG;
  let adminSirenTimer: number | null = null;

  const {
    depsRef,
    currentUserRef,
    messageRetentionLimitsRef,
    roomMessagesCacheRef,
    roomHistoryMetaHasMoreRef,
    floatingLikeTimerRef,
    allNotificationsDisabledRef,
    offlineGraceSecondsRef,
    reconnectBannerDelaySecondsRef,
    clientMembershipCatalogVersionRef,
    latestServerMembershipCatalogVersionRef,
    membershipCatalogFetchedOnceRef,
    setRolesConfig,
    setRecentLogins,
    setMessageRetentionLimits,
    setHasMoreOlderRoomMsgs,
    setHasMoreOlderPm,
    setMessages,
    setPrivateMessages,
    setWallPosts,
    setBannedList,
    setMutedList,
    setStaffMemos,
    setServerSecurity,
    setFilterAlertsCount,
    setRegisteredMembersCount,
    setFilterAlertsList,
    setMonitoredWordsList,
    setRolePermissions,
    setMonitorLogs,
    setWaitingRoomUsers,
    setEmblemsConfig,
    setFalconChatBanner,
    setFalconAvatarIcon,
    setMembershipDesignCatalog,
    setLikesSettings,
    setRosterUsers,
    setAllConnectedUsers,
    setAllRegisteredMembers,
    setCurrentUser,
    setProfileTargetUser,
    setFloatingLikeAlert,
    setGiftReceivedAlert,
    setShortcuts,
    setRevealedNicksData,
    setShowRevealedNicksModal,
    setChatQualitySettings,
    setActiveAdminSiren,
    setReceivedOfficialWarning,
    setPendingWarningsQueue
  } = params;

  reg.on('rolesConfigUpdated', (configs: RoleDefinition[]) => {
    if (Array.isArray(configs)) {
      setRolesConfig(configs);
      saveDeltaCachePatch({
        data: { rolesConfig: configs },
        versions: { roles: undefined }
      });
    }
  });

  reg.on('recentLoginsUpdated', (list: RecentLoginEntry[]) => {
    if (Array.isArray(list)) {
      const mapped: RecentLoginEntry[] = list.map((e) => ({
        username: e.username,
        displayName: e.displayName || e.username,
        avatar: e.avatar || e.avatarUrl || falconIcon,
        avatarUrl: e.avatarUrl || e.avatar || falconIcon,
        nameBannerUrl: e.nameBannerUrl,
        statusQuote: e.statusQuote,
        statusColor: e.statusColor,
        nameColor: e.nameColor,
        nameGradient: e.nameGradient,
        flag: e.flag || '🇾🇪',
        flagNumber: typeof e.flagNumber === 'number' ? e.flagNumber : undefined,
        room: e.room || 'الغرفة العامة',
        role: e.role || 'member',
        loginTime: e.loginTime || e.time || 'الآن',
        timestamp: e.timestamp || Date.now()
      }));
      setRecentLogins(mapped);
    }
  });

  reg.on('messageRetentionLimitsUpdated', (limits: MessageRetentionLimits & { version?: string }) => {
    if (limits) {
      const normalizedLimits: MessageRetentionLimits & { version?: string } = {
        ...limits,
        ephemeralRoomsMode: limits.ephemeralRoomsMode !== false,
        ephemeralPrivateMode: limits.ephemeralPrivateMode !== false
      };
      setMessageRetentionLimits(normalizedLimits);
      messageRetentionLimitsRef.current = normalizedLimits;
      saveDeltaCachePatch({
        data: { messageRetentionLimits: normalizedLimits },
        ...(normalizedLimits.version ? { versions: { retentionLimits: normalizedLimits.version } } : {})
      });
      if (normalizedLimits.ephemeralRoomsMode !== false) {
        roomMessagesCacheRef.current.clear();
        roomHistoryMetaHasMoreRef.current.clear();
        setHasMoreOlderRoomMsgs(false);
      }
      if (normalizedLimits.ephemeralPrivateMode !== false) {
        removeMigratedStorage('session', APP_SESSION_KEYS.PRIVATE_MESSAGES);
        setHasMoreOlderPm(false);
      }
      if (typeof normalizedLimits.roomMaxMessages === 'number' && normalizedLimits.roomMaxMessages > 0) {
        setMessages((prev) => depsRef.current.pruneMessagesByRoomLimit(prev, normalizedLimits.roomMaxMessages));
      }
      if (typeof normalizedLimits.privateMaxMessages === 'number' && normalizedLimits.privateMaxMessages > 0) {
        const pmCap = Math.max(1, normalizedLimits.privateMaxMessages);
        setPrivateMessages((prev) => {
          const next = prev.length > pmCap ? prev.slice(-pmCap) : prev;
          if (normalizedLimits.ephemeralPrivateMode === false) {
            depsRef.current.persistPrivateMessagesSession(next, pmCap);
          }
          return next;
        });
      }
      if (typeof normalizedLimits.wallMaxPosts === 'number' && normalizedLimits.wallMaxPosts > 0) {
        const wallCap = Math.max(1, normalizedLimits.wallMaxPosts);
        setWallPosts((prev) => {
          const next = prev.length > wallCap ? prev.slice(0, wallCap) : prev;
          saveDeltaCachePatch({ data: { wallPosts: next } });
          return next;
        });
      }
    }
  });

  reg.on(
    'adminInitialData',
    (data: {
      bannedList?: BannedRecord[];
      mutedList?: MutedRecord[];
      serverSecurity?: ServerSecuritySettings;
      staffMemos?: StaffMemo[];
      filterAlerts?: FilterAlertItem[];
      filterAlertsCount?: number;
      registeredMembersCount?: number;
      monitoredWords?: string[];
      rolePermissions?: Record<string, RolePermissions>;
      rolesConfig?: RoleDefinition[];
      monitorLogs?: MonitorEvent[];
      messageRetentionLimits?: MessageRetentionLimits;
    }) => {
      if (Array.isArray(data.bannedList)) setBannedList(data.bannedList);
      if (Array.isArray(data.mutedList)) setMutedList(data.mutedList);
      if (Array.isArray(data.staffMemos)) setStaffMemos(data.staffMemos);
      if (data.serverSecurity) setServerSecurity((prev) => ({ ...prev, ...data.serverSecurity }));
      if (typeof data.filterAlertsCount === 'number') setFilterAlertsCount(data.filterAlertsCount);
      if (typeof data.registeredMembersCount === 'number') setRegisteredMembersCount(data.registeredMembersCount);
      if (data.filterAlerts) {
        setFilterAlertsList(data.filterAlerts);
        setFilterAlertsCount(data.filterAlerts.length);
      }
      if (data.monitoredWords) setMonitoredWordsList(data.monitoredWords);
      if (data.rolePermissions) setRolePermissions(data.rolePermissions);
      if (Array.isArray(data.rolesConfig)) setRolesConfig(data.rolesConfig);
      if (data.monitorLogs) setMonitorLogs(data.monitorLogs);
      if (data.messageRetentionLimits) {
        const lim: MessageRetentionLimits = {
          ...data.messageRetentionLimits,
          ephemeralRoomsMode: data.messageRetentionLimits.ephemeralRoomsMode !== false,
          ephemeralPrivateMode: data.messageRetentionLimits.ephemeralPrivateMode !== false
        };
        setMessageRetentionLimits(lim);
        messageRetentionLimitsRef.current = lim;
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
    }
  );

  reg.on('bannedListUpdated', (list: BannedRecord[]) => {
    if (Array.isArray(list)) setBannedList(list);
  });

  reg.on('mutedListUpdated', (list: MutedRecord[]) => {
    if (Array.isArray(list)) setMutedList(list);
  });

  reg.on('staffMemosUpdated', (memos: StaffMemo[]) => {
    if (Array.isArray(memos)) setStaffMemos(memos);
  });

  reg.on('waitingRoomUpdated', (list: WaitingRoomUserItem[]) => {
    if (Array.isArray(list)) setWaitingRoomUsers(list);
  });

  reg.on('emblemsUpdated', (config: EmblemsConfig) => {
    if (config) {
      setEmblemsConfig(config);
      saveDeltaCachePatch({
        data: { emblemsConfig: config }
      });
      if (config.falconChatBanner) {
        setFalconChatBanner(config.falconChatBanner);
      }
      if (config.falconAvatarIcon) {
        setFalconAvatarIcon(config.falconAvatarIcon);
      }
      if (config.appIconUrl !== undefined) {
        applyLiveDocumentAppIcon(config.appIconUrl);
      }
    }
  });

  reg.on('membershipDesignCatalogUpdated', (catalogData: MembershipDesignCatalog) => {
    if (catalogData && typeof catalogData === 'object') {
      setMembershipDesignCatalog(catalogData);
      if (membershipCatalogFetchedOnceRef) membershipCatalogFetchedOnceRef.current = true;
      if (clientMembershipCatalogVersionRef && latestServerMembershipCatalogVersionRef?.current) {
        clientMembershipCatalogVersionRef.current = latestServerMembershipCatalogVersionRef.current;
      }
      saveDeltaCachePatch({
        data: { membershipDesignCatalog: catalogData }
      });
    }
  });

  reg.on('membershipDesignCatalogNotModified', (payload?: { version?: string }) => {
    if (membershipCatalogFetchedOnceRef) membershipCatalogFetchedOnceRef.current = true;
    if (payload?.version) {
      if (clientMembershipCatalogVersionRef) clientMembershipCatalogVersionRef.current = payload.version;
      if (latestServerMembershipCatalogVersionRef) latestServerMembershipCatalogVersionRef.current = payload.version;
    }
  });

  reg.on('likesSettingsUpdated', (updatedLikes: LikesThresholdSettings) => {
    if (updatedLikes) {
      setLikesSettings(updatedLikes);
      saveDeltaCachePatch({
        data: { likesSettings: updatedLikes },
        versions: { appearance: undefined }
      });
    }
  });

  reg.on('userLikesUpdated', ({ username, likes }: { username: string; likes: number }) => {
    const targetLower = String(username || '').trim().toLowerCase();
    if (!targetLower) return;
    const isTarget = (name?: string) => String(name || '').trim().toLowerCase() === targetLower;
    setRosterUsers((prev) =>
      prev.some((u) => isTarget(u.username)) ? prev.map((u) => (isTarget(u.username) ? { ...u, likes } : u)) : prev
    );
    setAllConnectedUsers((prev) =>
      prev.some((u) => isTarget(u.username)) ? prev.map((u) => (isTarget(u.username) ? { ...u, likes } : u)) : prev
    );
    setAllRegisteredMembers((prev) =>
      prev.some((m) => isTarget(m.username)) ? prev.map((m) => (isTarget(m.username) ? { ...m, likes } : m)) : prev
    );
    setCurrentUser((prev) => (prev && isTarget(prev.username) ? { ...prev, likes } : prev));
    setProfileTargetUser((prev) => (prev && isTarget(prev.username) ? { ...prev, likes } : prev));
  });

  reg.on(
    'receivedProfileLike',
    (data: { fromUsername: string; fromAvatar?: string; flag?: string; likes: number; timestamp?: number }) => {
      setFloatingLikeAlert(data);
      sounds.playCrownFanfare();
      confetti({ particleCount: 50, spread: 70 });
      if (floatingLikeTimerRef.current) clearTimeout(floatingLikeTimerRef.current);
      floatingLikeTimerRef.current = setTimeout(() => {
        floatingLikeTimerRef.current = null;
        setFloatingLikeAlert((curr) => (curr?.fromUsername === data.fromUsername ? null : curr));
      }, 7000);
    }
  );

  reg.on(
    'giftReceivedAlert',
    (data: {
      fromUsername: string;
      fromAvatar?: string;
      giftTitle: string;
      giftUrl: string;
      giftMessage?: string;
    }) => {
      setGiftReceivedAlert(data);
      sounds.playCrownFanfare();
      try {
        confetti({
          particleCount: 90,
          spread: 85,
          origin: { y: 0.55 }
        });
      } catch {}
      depsRef.current.showToast(`🎁✨ حصلت على هدية فاخرة من [${data.fromUsername}]: ${data.giftTitle}`, 'success');

      if (document.hidden && !allNotificationsDisabledRef.current) {
        sendBrowserNotification({
          title: `🎁 هدية جديدة من ${data.fromUsername}!`,
          body: `أهداك [${data.giftTitle}]: ${data.giftMessage || 'مع أطيب التحيات وخالص التقدير 🌹'}`,
          icon: data.giftUrl,
          tag: `gift-${data.fromUsername}-${Date.now()}`,
          renotify: true
        }).catch(() => {});
      }
    }
  );

  reg.on('shortcutsUpdated', (list: ChatShortcut[]) => {
    const next = list || [];
    setShortcuts(next);
    saveDeltaCachePatch({
      data: { shortcuts: next },
      versions: { shortcuts: undefined }
    });
  });

  reg.on('revealedNicksResult', (data: RevealedNicksInfo | null) => {
    setRevealedNicksData(data);
    setShowRevealedNicksModal(true);
  });

  reg.on('filterAlertsCountUpdated', (payload: { count?: number }) => {
    if (typeof payload?.count === 'number') {
      setFilterAlertsCount(payload.count);
    }
  });

  reg.on('filterAlertsList', (list: FilterAlertItem[]) => {
    if (Array.isArray(list)) {
      setFilterAlertsList(list);
      setFilterAlertsCount(list.length);
    }
  });

  reg.on('newFilterAlert', (alert: FilterAlertItem) => {
    if (!alert) return;
    setFilterAlertsList((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)].slice(0, 150));
    setFilterAlertsCount((c) => c + 1);
    const currentU = currentUserRef.current;
    if (
      currentU &&
      (currentU.role === 'hassan' || depsRef.current.hasUserPermission(currentU, 'canFilter'))
    ) {
      sounds.playGeneralAlertPing();
      const matched = Array.isArray(alert.matchedWords) ? alert.matchedWords.join(', ') : alert.matchedWords || '';
      depsRef.current.showToast(
        `🚨 تنبيه فلتر: كتب [${alert.username}] كلمة محظورة${matched ? `: "${matched}"` : ''}`,
        'error'
      );
    }
  });

  reg.on('serverSecurityUpdated', (sec: ServerSecuritySettings) => {
    setServerSecurity(sec);
    saveDeltaCachePatch({ data: { serverSecurity: sec } });
    if (typeof sec?.awayDelaySeconds === 'number') {
      setPresenceAwayDelayMs(sec.awayDelaySeconds * 1000);
    }
    if (typeof sec?.offlineGraceSeconds === 'number') {
      offlineGraceSecondsRef.current = sec.offlineGraceSeconds;
    }
    if (typeof sec?.reconnectBannerDelaySeconds === 'number') {
      reconnectBannerDelaySecondsRef.current = sec.reconnectBannerDelaySeconds;
    }
  });

  reg.on('chatQualityUpdated', (quality: ChatQualitySettings) => {
    if (quality && typeof quality === 'object') {
      const normalizedQuality = setServerChatQualitySettings(quality);
      setChatQualitySettings(normalizedQuality);
      saveDeltaCachePatch({ data: { chatQualitySettings: normalizedQuality } });
    }
  });

  reg.on('adminSirenAlert', (data: { from: string; message: string; timestamp: number }) => {
    setActiveAdminSiren(data);
    sounds.playGeneralAlertPing();
    if (adminSirenTimer !== null) {
      window.clearTimeout(adminSirenTimer);
    }
    adminSirenTimer = window.setTimeout(() => {
      adminSirenTimer = null;
      setActiveAdminSiren((prev) => (prev?.timestamp === data.timestamp ? null : prev));
    }, 10000);
  });

  reg.on('officialWarning', (data: { id?: string; from: string; text: string; createdAt?: number }) => {
    setReceivedOfficialWarning((prev) => {
      if (!prev) return data;
      setPendingWarningsQueue((q) => {
        if (data.id && (prev.id === data.id || q.some((w) => w.id === data.id))) return q;
        return [...q, data];
      });
      return prev;
    });
    sounds.playGeneralAlertPing();
  });

  reg.on(
    'warningReplyReceived',
    (data: { from: string; avatarUrl?: string; flag?: string; replyText: string; time: string }) => {
      sounds.playGeneralAlertPing();
      depsRef.current.showToast(`📩 وصلك رد من العضو [${data.from}] بخصوص التنبيه: "${data.replyText}"`, 'info');
    }
  );

  return () => {
    reg.cleanup();
    if (adminSirenTimer !== null) {
      window.clearTimeout(adminSirenTimer);
      adminSirenTimer = null;
    }
  };
}
