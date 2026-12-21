import type { Socket } from 'socket.io-client';
import { DEFAULT_AVATAR_SVG } from '../../utils/avatarConstants';
import { resolveMemberBgUrl } from '../../constants/membershipDesigns';
import { seedBgAspect } from '../../utils/bgDimensionsCache';
import { setServerChatQualitySettings } from '../../utils/networkQualityEngine';
import { saveDeltaCachePatch } from '../../utils/clientDeltaCache';
import { ensureFontLoaded } from '../../utils/fontLoader';
import { applyLiveDocumentAppIcon } from '../../utils/appIconSync';
import { APP_SESSION_KEYS, removeMigratedStorage } from '../../utils/storageKeys';
import { setPresenceAwayDelayMs } from '../../utils/connectionKeepAlive';
import {
  DEFAULT_APP_ICON,
  DEFAULT_FALCON_AVATAR_ICON,
  DEFAULT_FALCON_CHAT_BANNER,
  type EmblemsConfig
} from '../../utils/emblemsSystem';
import { registerThemeStyle } from '../../constants/themeStyles';
import type {
  MessageRetentionLimits,
  RecentLoginEntry,
  RolePermissions
} from '../../types/chat';
import type {
  ChatConfigSyncPayload,
  GlobalAppearanceSyncPayload,
  RegisterChatSocketEventsParams
} from '../registerChatSocketEvents';
import { createSocketEventRegistry } from './socketEventRegistry';

export interface ConfigSyncSocketBridgeContext {
  socket: Socket;
  params: RegisterChatSocketEventsParams;
}

export function registerConfigSyncSocketEvents(ctx: ConfigSyncSocketBridgeContext): () => void {
  const { socket: s, params } = ctx;
  const reg = createSocketEventRegistry(s);
  const falconIcon = DEFAULT_AVATAR_SVG;
  const {
    depsRef,
    currentUserRef,
    messageRetentionLimitsRef,
    roomMessagesCacheRef,
    roomHistoryMetaHasMoreRef,
    offlineGraceSecondsRef,
    reconnectBannerDelaySecondsRef,
    latestServerStoriesVersionRef,
    clientMembershipCatalogVersionRef,
    latestServerMembershipCatalogVersionRef,
    membershipCatalogFetchedOnceRef,
    setRoomsList,
    setRoomSettings,
    setPinnedTopic,
    setEmblemsConfig,
    setFalconChatBanner,
    setFalconAvatarIcon,
    setCustomThemes,
    setActiveTheme,
    setFontFamily,
    setChatFontWeight,
    setActiveWallpaper,
    setBubbleStyle,
    setMemberBannerScale,
    setMemberAvatarScale,
    setMembershipDesignCatalog,
    setRolesConfig,
    setRolePermissions,
    setGeneralWelcome,
    setShortcuts,
    setLikesSettings,
    setMessageRetentionLimits,
    setHasMoreOlderRoomMsgs,
    setHasMoreOlderPm,
    setMessages,
    setPrivateMessages,
    setWallPosts,
    setServerSecurity,
    setChatQualitySettings,
    setRecentLogins,
    setAppearanceReady,
    setRosterUsers,
    setAllConnectedUsers,
    setAllRegisteredMembers,
    setCurrentUser,
    setProfileTargetUser,
    setSelectedPmUser,
    setSettingName,
    setSettingQuote,
    setSettingNameColor,
    setSettingTextColor,
    setSettingStatusColor,
    setNameGradient,
    setStoriesList,
    setProfileVisitorsList
  } = params;

  reg.on('chatConfigSync', (data: ChatConfigSyncPayload) => {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.rooms)) setRoomsList(data.rooms);
    if (data.roomSettings) {
      const rs = data.roomSettings;
      setRoomSettings((prev) => ({
        ...prev,
        ...(typeof rs.isChatLocked === 'boolean' ? { isChatLocked: rs.isChatLocked } : {}),
        ...(typeof rs.slowModeSeconds === 'number' ? { slowModeSeconds: rs.slowModeSeconds } : {}),
        ...(typeof rs.isVoiceLocked === 'boolean' ? { isVoiceLocked: rs.isVoiceLocked } : {}),
        ...(typeof rs.showDeletedNotice === 'boolean' ? { showDeletedNotice: rs.showDeletedNotice } : {}),
        ...(typeof rs.pinnedTopic === 'string' ? { pinnedTopic: rs.pinnedTopic } : {}),
        ...(typeof rs.welcomeMessage === 'string' ? { welcomeMessage: rs.welcomeMessage } : {}),
        ...(typeof rs.welcomeEnabled === 'boolean' ? { welcomeEnabled: rs.welcomeEnabled } : {})
      }));
      setPinnedTopic(typeof rs.pinnedTopic === 'string' ? rs.pinnedTopic : '');
    }
    if (data.emblemsConfig) {
      setEmblemsConfig(data.emblemsConfig);
      if (data.emblemsConfig.falconChatBanner && !data.globalAppearance?.bannerUrl) {
        setFalconChatBanner(data.emblemsConfig.falconChatBanner);
      }
      if (data.emblemsConfig.falconAvatarIcon && !data.globalAppearance?.logoUrl) {
        setFalconAvatarIcon(data.emblemsConfig.falconAvatarIcon);
      }
      if (data.emblemsConfig.appIconUrl !== undefined) {
        applyLiveDocumentAppIcon(data.emblemsConfig.appIconUrl);
      }
    }
    if (data.globalAppearance) {
      const ga = data.globalAppearance;
      const curUsr = currentUserRef.current;
      if (ga.theme && ga.activeThemeStyle) {
        registerThemeStyle(ga.theme, ga.activeThemeStyle);
      }
      if (Array.isArray(ga.customThemes)) setCustomThemes(ga.customThemes);
      if (ga.theme && !curUsr?.theme) setActiveTheme(ga.theme);
      if (ga.fontFamily && !curUsr?.fontFamily) {
        ensureFontLoaded(ga.fontFamily);
        setFontFamily(ga.fontFamily);
      }
      if (ga.fontWeight && !curUsr?.fontWeight) setChatFontWeight(ga.fontWeight);
      if (ga.wallpaper && !curUsr?.wallpaper) setActiveWallpaper(ga.wallpaper);
      if (ga.bubbleStyle && !curUsr?.bubbleStyle) setBubbleStyle(ga.bubbleStyle);
      if (ga.bannerUrl !== undefined) {
        setFalconChatBanner(ga.bannerUrl || data.emblemsConfig?.falconChatBanner || DEFAULT_FALCON_CHAT_BANNER);
      }
      if (ga.logoUrl !== undefined) {
        setFalconAvatarIcon(ga.logoUrl || data.emblemsConfig?.falconAvatarIcon || DEFAULT_FALCON_AVATAR_ICON);
      }
      if ((ga as { appIconUrl?: string }).appIconUrl !== undefined) {
        applyLiveDocumentAppIcon((ga as { appIconUrl?: string }).appIconUrl);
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
    if (data.membershipDesignCatalog) {
      setMembershipDesignCatalog(data.membershipDesignCatalog);
      if (membershipCatalogFetchedOnceRef) membershipCatalogFetchedOnceRef.current = true;
    }
    if (Array.isArray(data.rolesConfig)) setRolesConfig(data.rolesConfig);
    if (data.rolePermissions) setRolePermissions(data.rolePermissions);
    if (data.generalWelcome) setGeneralWelcome(data.generalWelcome);
    if (Array.isArray(data.shortcuts)) setShortcuts(data.shortcuts);
    if (data.likesSettings) setLikesSettings((prev) => ({ ...prev, ...data.likesSettings }));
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
    if (data.serverSecurity) {
      const incomingSec = data.serverSecurity;
      setServerSecurity((prev) => ({ ...prev, ...incomingSec }));
      if (typeof incomingSec.awayDelaySeconds === 'number') {
        setPresenceAwayDelayMs(incomingSec.awayDelaySeconds * 1000);
      }
      if (typeof incomingSec.offlineGraceSeconds === 'number') {
        offlineGraceSecondsRef.current = incomingSec.offlineGraceSeconds;
      }
      if (typeof incomingSec.reconnectBannerDelaySeconds === 'number') {
        reconnectBannerDelaySecondsRef.current = incomingSec.reconnectBannerDelaySeconds;
      }
    }
    if (data.chatQualitySettings) {
      const normalizedQuality = setServerChatQualitySettings(data.chatQualitySettings);
      setChatQualitySettings(normalizedQuality);
    }
    if (Array.isArray(data.recentLogins)) {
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
    if (data.versions && typeof data.versions === 'object') {
      if (data.versions.stories && latestServerStoriesVersionRef) {
        latestServerStoriesVersionRef.current = data.versions.stories;
      }
      if (data.versions.membershipCatalog && latestServerMembershipCatalogVersionRef) {
        latestServerMembershipCatalogVersionRef.current = data.versions.membershipCatalog;
        if (data.membershipDesignCatalog && clientMembershipCatalogVersionRef) {
          clientMembershipCatalogVersionRef.current = data.versions.membershipCatalog;
        }
      }
      const {
        wall: _omitWallVer,
        stories: _omitStoriesVer,
        membershipCatalog: _omitCatalogVer,
        registeredMembers: _omitRegVer,
        roomStats: _omitRoomStatsVer,
        recentLogins: _omitRecentVer,
        ...syncableVersions
      } = data.versions;
      saveDeltaCachePatch({
        versions: syncableVersions,
        data: {
          ...(Array.isArray(data.shortcuts) ? { shortcuts: data.shortcuts } : {}),
          ...(data.emblemsConfig ? { emblemsConfig: data.emblemsConfig } : {}),
          ...(Array.isArray(data.rolesConfig) ? { rolesConfig: data.rolesConfig } : {}),
          ...(data.rolePermissions ? { rolePermissions: data.rolePermissions } : {}),
          ...(data.globalAppearance ? { globalAppearance: data.globalAppearance } : {}),
          ...(data.generalWelcome ? { generalWelcome: data.generalWelcome } : {}),
          ...(data.likesSettings ? { likesSettings: data.likesSettings } : {}),
          ...(Array.isArray(data.rooms) ? { rooms: data.rooms } : {}),
          ...(data.serverSecurity ? { serverSecurity: data.serverSecurity } : {}),
          ...(data.messageRetentionLimits ? { messageRetentionLimits: data.messageRetentionLimits } : {}),
          ...(data.chatQualitySettings ? { chatQualitySettings: data.chatQualitySettings } : {})
        }
      });
    }
    setAppearanceReady(true);
  });

  reg.on(
    'falconAssetsUpdated',
    ({
      falconChatBanner: newBanner,
      falconAvatarIcon: newAvatar,
      appIconUrl: newAppIcon,
      appIconVersion: newAppIconVersion
    }: {
      falconChatBanner?: string;
      falconAvatarIcon?: string;
      appIconUrl?: string;
      appIconVersion?: string;
    }) => {
      const resolvedBanner = newBanner !== undefined ? newBanner || DEFAULT_FALCON_CHAT_BANNER : undefined;
      const resolvedAvatar = newAvatar !== undefined ? newAvatar || DEFAULT_FALCON_AVATAR_ICON : undefined;
      const resolvedAppIcon = newAppIcon !== undefined ? newAppIcon || DEFAULT_APP_ICON : undefined;
      if (resolvedBanner !== undefined) {
        setFalconChatBanner(resolvedBanner);
      }
      if (resolvedAvatar !== undefined) {
        setFalconAvatarIcon(resolvedAvatar);
      }
      if (resolvedAppIcon !== undefined) {
        applyLiveDocumentAppIcon(resolvedAppIcon, newAppIconVersion);
      }
      setEmblemsConfig((prev) => {
        const next: EmblemsConfig = {
          ...prev,
          ...(resolvedBanner !== undefined ? { falconChatBanner: resolvedBanner } : {}),
          ...(resolvedAvatar !== undefined ? { falconAvatarIcon: resolvedAvatar } : {}),
          ...(resolvedAppIcon !== undefined ? { appIconUrl: resolvedAppIcon } : {})
        };
        saveDeltaCachePatch({
          data: {
            emblemsConfig: next,
            ...(newBanner !== undefined || newAvatar !== undefined || resolvedAppIcon !== undefined
              ? {
                  globalAppearance: {
                    ...(newBanner !== undefined ? { bannerUrl: newBanner } : {}),
                    ...(newAvatar !== undefined ? { logoUrl: newAvatar } : {}),
                    ...(resolvedAppIcon !== undefined ? { appIconUrl: resolvedAppIcon, ...(newAppIconVersion ? { appIconVersion: newAppIconVersion } : {}) } : {})
                  }
                }
              : {})
          }
        });
        return next;
      });
    }
  );

  reg.on('generalWelcomeUpdated', (data: { enabled: boolean; message: string; title: string }) => {
    setGeneralWelcome(data);
    saveDeltaCachePatch({
      data: { generalWelcome: data }
    });
  });

  reg.on(
    'globalAppearanceUpdated',
    (data: GlobalAppearanceSyncPayload) => {
      if (!data || typeof data !== 'object') return;
      const curUsr = currentUserRef.current;
      if (data.theme && data.activeThemeStyle) {
        registerThemeStyle(data.theme, data.activeThemeStyle);
      }
      if (Array.isArray(data.customThemes)) {
        setCustomThemes(data.customThemes);
      } else if (data.customThemeUpsert || data.customThemeDeleteId) {
        setCustomThemes((prev) => {
          let next = data.customThemeDeleteId
            ? prev.filter((t) => t.id !== data.customThemeDeleteId)
            : [...prev];
          if (data.customThemeUpsert && data.customThemeUpsert.id) {
            const existingIdx = next.findIndex((t) => t.id === data.customThemeUpsert!.id);
            if (existingIdx !== -1) {
              next[existingIdx] = data.customThemeUpsert;
            } else {
              next = [data.customThemeUpsert, ...next].slice(0, 30);
            }
          }
          return next;
        });
      }
      if (data.theme && !curUsr?.theme) {
        setActiveTheme(data.theme);
      }
      if (data.fontFamily && !curUsr?.fontFamily) {
        ensureFontLoaded(data.fontFamily);
        setFontFamily(data.fontFamily);
      }
      if (data.fontWeight && !curUsr?.fontWeight) {
        setChatFontWeight(data.fontWeight);
      }
      if (data.wallpaper && !curUsr?.wallpaper) {
        setActiveWallpaper(data.wallpaper);
      }
      if (data.bubbleStyle && !curUsr?.bubbleStyle) {
        setBubbleStyle(data.bubbleStyle);
      }
      if (data.bannerUrl !== undefined) {
        const resolvedBanner = data.bannerUrl || DEFAULT_FALCON_CHAT_BANNER;
        setFalconChatBanner(resolvedBanner);
        setEmblemsConfig((prev) => ({ ...prev, falconChatBanner: resolvedBanner }));
      }
      if (data.appIconUrl !== undefined) {
        const resolvedAppIcon = data.appIconUrl || DEFAULT_APP_ICON;
        applyLiveDocumentAppIcon(resolvedAppIcon);
        setEmblemsConfig((prev) => ({ ...prev, appIconUrl: resolvedAppIcon }));
      }
      if (data.logoUrl !== undefined) {
        const resolvedLogo = data.logoUrl || DEFAULT_FALCON_AVATAR_ICON;
        setFalconAvatarIcon(resolvedLogo);
        setEmblemsConfig((prev) => ({ ...prev, falconAvatarIcon: resolvedLogo }));
      }
      if (typeof data.memberBannerScale === 'number' && Number.isFinite(data.memberBannerScale)) {
        const clampedBanner = Math.min(240, Math.max(60, Math.round(data.memberBannerScale)));
        setMemberBannerScale(clampedBanner);
      }
      if (typeof data.memberAvatarScale === 'number' && Number.isFinite(data.memberAvatarScale)) {
        const clampedAvatar = Math.min(240, Math.max(60, Math.round(data.memberAvatarScale)));
        setMemberAvatarScale(clampedAvatar);
      }
      saveDeltaCachePatch({
        data: { globalAppearance: data }
      });
    }
  );

  reg.on('rolePermissionsUpdated', (perms: Record<string, RolePermissions>) => {
    if (perms) {
      setRolePermissions(perms);
      saveDeltaCachePatch({
        data: { rolePermissions: perms },
        versions: { roles: undefined }
      });
    }
  });

  reg.on(
    'userStyleUpdated',
    (data: {
      userId?: string;
      username: string;
      displayName?: string;
      statusQuote?: string;
      statusColor?: string;
      avatarUrl?: string;
      avatarFrame?: string;
      memberBg?: string;
      memberBgAspect?: number;
      nameColor?: string;
      textColor?: string;
      nameGradient?: string;
      profileBg?: string;
      nameBannerUrl?: string;
      giftBadges?: string[];
      royalEntryEnabled?: boolean;
    }) => {
      const matchName = (un?: string) => un && un.toLowerCase() === data.username.toLowerCase();
      const resolvedStyleBgUrl = resolveMemberBgUrl(data.memberBg || data.profileBg);
      if (resolvedStyleBgUrl && typeof data.memberBgAspect === 'number') {
        seedBgAspect(resolvedStyleBgUrl, data.memberBgAspect);
      }
      const nextAspectFor = (currentAspect?: number) => {
        if (data.memberBgAspect !== undefined) return data.memberBgAspect;
        if (data.memberBg === '' || data.profileBg === '') return undefined;
        return currentAspect;
      };

      setRosterUsers((prev) =>
        prev.some((u) => matchName(u.username))
          ? prev.map((u) =>
              matchName(u.username)
                ? {
                    ...u,
                    displayName: data.displayName !== undefined ? data.displayName : u.displayName,
                    statusQuote: data.statusQuote !== undefined ? data.statusQuote : u.statusQuote,
                    statusColor: data.statusColor !== undefined ? data.statusColor || undefined : u.statusColor,
                    avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : u.avatarUrl,
                    avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : u.avatarFrame,
                    memberBg: data.memberBg !== undefined ? data.memberBg : u.memberBg,
                    memberBgAspect: nextAspectFor(u.memberBgAspect),
                    nameColor: data.nameColor !== undefined ? data.nameColor || undefined : u.nameColor,
                    textColor: data.textColor !== undefined ? data.textColor || undefined : u.textColor,
                    nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : u.nameGradient,
                    profileBg: data.profileBg !== undefined ? data.profileBg : u.profileBg,
                    nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : u.nameBannerUrl,
                    giftBadges: data.giftBadges !== undefined ? data.giftBadges : u.giftBadges,
                    royalEntryEnabled: data.royalEntryEnabled !== undefined ? data.royalEntryEnabled : u.royalEntryEnabled
                  }
                : u
            )
          : prev
      );
      setAllConnectedUsers((prev) =>
        prev.some((u) => matchName(u.username))
          ? prev.map((u) =>
              matchName(u.username)
                ? {
                    ...u,
                    displayName: data.displayName !== undefined ? data.displayName : u.displayName,
                    statusQuote: data.statusQuote !== undefined ? data.statusQuote : u.statusQuote,
                    statusColor: data.statusColor !== undefined ? data.statusColor || undefined : u.statusColor,
                    avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : u.avatarUrl,
                    avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : u.avatarFrame,
                    memberBg: data.memberBg !== undefined ? data.memberBg : u.memberBg,
                    memberBgAspect: nextAspectFor(u.memberBgAspect),
                    nameColor: data.nameColor !== undefined ? data.nameColor || undefined : u.nameColor,
                    textColor: data.textColor !== undefined ? data.textColor || undefined : u.textColor,
                    nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : u.nameGradient,
                    profileBg: data.profileBg !== undefined ? data.profileBg : u.profileBg,
                    nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : u.nameBannerUrl,
                    giftBadges: data.giftBadges !== undefined ? data.giftBadges : u.giftBadges,
                    royalEntryEnabled: data.royalEntryEnabled !== undefined ? data.royalEntryEnabled : u.royalEntryEnabled
                  }
                : u
            )
          : prev
      );
      setAllRegisteredMembers((prev) =>
        prev.some((m) => matchName(m.username))
          ? prev.map((m) =>
              matchName(m.username)
                ? {
                    ...m,
                    displayName: data.displayName !== undefined ? data.displayName : m.displayName,
                    statusQuote: data.statusQuote !== undefined ? data.statusQuote : m.statusQuote,
                    statusColor: data.statusColor !== undefined ? data.statusColor || undefined : m.statusColor,
                    nameColor: data.nameColor !== undefined ? data.nameColor || undefined : m.nameColor,
                    nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : m.nameGradient,
                    avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : m.avatarUrl,
                    avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : m.avatarFrame,
                    memberBg: data.memberBg !== undefined ? data.memberBg : m.memberBg,
                    memberBgAspect: nextAspectFor(m.memberBgAspect),
                    profileBg: data.profileBg !== undefined ? data.profileBg : m.profileBg,
                    nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : m.nameBannerUrl,
                    giftBadges: data.giftBadges !== undefined ? data.giftBadges : m.giftBadges,
                    royalEntryEnabled: data.royalEntryEnabled !== undefined ? data.royalEntryEnabled : m.royalEntryEnabled
                  }
                : m
            )
          : prev
      );
      setCurrentUser((prev) =>
        prev && matchName(prev.username)
          ? {
              ...prev,
              displayName: data.displayName !== undefined ? data.displayName : prev.displayName,
              statusQuote: data.statusQuote !== undefined ? data.statusQuote : prev.statusQuote,
              statusColor: data.statusColor !== undefined ? data.statusColor || undefined : prev.statusColor,
              avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : prev.avatarUrl,
              avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : prev.avatarFrame,
              memberBg: data.memberBg !== undefined ? data.memberBg : prev.memberBg,
              memberBgAspect: nextAspectFor(prev.memberBgAspect),
              nameColor: data.nameColor !== undefined ? data.nameColor || undefined : prev.nameColor,
              textColor: data.textColor !== undefined ? data.textColor || undefined : prev.textColor,
              nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : prev.nameGradient,
              profileBg: data.profileBg !== undefined ? data.profileBg : prev.profileBg,
              nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : prev.nameBannerUrl,
              giftBadges: data.giftBadges !== undefined ? data.giftBadges : prev.giftBadges,
              royalEntryEnabled: data.royalEntryEnabled !== undefined ? data.royalEntryEnabled : prev.royalEntryEnabled
            }
          : prev
      );
      setProfileTargetUser((prev) =>
        prev && matchName(prev.username)
          ? {
              ...prev,
              displayName: data.displayName !== undefined ? data.displayName : prev.displayName,
              statusQuote: data.statusQuote !== undefined ? data.statusQuote : prev.statusQuote,
              statusColor: data.statusColor !== undefined ? data.statusColor || undefined : prev.statusColor,
              nameColor: data.nameColor !== undefined ? data.nameColor || undefined : prev.nameColor,
              textColor: data.textColor !== undefined ? data.textColor || undefined : prev.textColor,
              nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : prev.nameGradient,
              avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : prev.avatarUrl,
              avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : prev.avatarFrame,
              memberBg: data.memberBg !== undefined ? data.memberBg : prev.memberBg,
              memberBgAspect: nextAspectFor(prev.memberBgAspect),
              profileBg: data.profileBg !== undefined ? data.profileBg : prev.profileBg,
              nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : prev.nameBannerUrl,
              giftBadges: data.giftBadges !== undefined ? data.giftBadges : prev.giftBadges,
              royalEntryEnabled: data.royalEntryEnabled !== undefined ? data.royalEntryEnabled : prev.royalEntryEnabled
            }
          : prev
      );
      setSelectedPmUser((prev) =>
        prev && matchName(prev.username)
          ? {
              ...prev,
              displayName: data.displayName !== undefined ? data.displayName : prev.displayName,
              statusQuote: data.statusQuote !== undefined ? data.statusQuote : prev.statusQuote,
              statusColor: data.statusColor !== undefined ? data.statusColor || undefined : prev.statusColor,
              nameColor: data.nameColor !== undefined ? data.nameColor || undefined : prev.nameColor,
              textColor: data.textColor !== undefined ? data.textColor || undefined : prev.textColor,
              nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : prev.nameGradient,
              avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : prev.avatarUrl,
              avatarFrame: data.avatarFrame !== undefined ? data.avatarFrame : prev.avatarFrame,
              memberBg: data.memberBg !== undefined ? data.memberBg : prev.memberBg,
              memberBgAspect: nextAspectFor(prev.memberBgAspect),
              nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : prev.nameBannerUrl,
              giftBadges: data.giftBadges !== undefined ? data.giftBadges : prev.giftBadges
            }
          : prev
      );
      if (matchName(currentUserRef.current?.username)) {
        if (data.displayName !== undefined) setSettingName(data.displayName);
        if (data.statusQuote !== undefined) setSettingQuote(data.statusQuote);
        if (data.nameColor !== undefined) setSettingNameColor(data.nameColor || '');
        if (data.textColor !== undefined) setSettingTextColor(data.textColor || '');
        if (data.statusColor !== undefined) setSettingStatusColor(data.statusColor || '');
        if (data.nameGradient !== undefined) setNameGradient(data.nameGradient || '');
      }

      setRecentLogins((prev) =>
        prev.some((r) => matchName(r.username))
          ? prev.map((r) =>
              matchName(r.username)
                ? {
                    ...r,
                    displayName: data.displayName !== undefined ? data.displayName : r.displayName,
                    statusQuote: data.statusQuote !== undefined ? data.statusQuote : r.statusQuote,
                    statusColor: data.statusColor !== undefined ? data.statusColor || undefined : r.statusColor,
                    nameColor: data.nameColor !== undefined ? data.nameColor || undefined : r.nameColor,
                    nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : r.nameGradient,
                    avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl || falconIcon : r.avatarUrl,
                    avatar: data.avatarUrl !== undefined ? data.avatarUrl || falconIcon : r.avatar,
                    nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : r.nameBannerUrl
                  }
                : r
            )
          : prev
      );

      setMessages((prev) =>
        prev.some((m) => matchName(m.username))
          ? prev.map((m) =>
              matchName(m.username)
                ? {
                    ...m,
                    displayName: data.displayName !== undefined ? data.displayName : m.displayName,
                    avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl || '' : m.avatarUrl,
                    nameColor: data.nameColor !== undefined ? data.nameColor || undefined : m.nameColor,
                    textColor: data.textColor !== undefined ? data.textColor || undefined : m.textColor,
                    nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : m.nameGradient,
                    nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl : m.nameBannerUrl,
                    giftBadges: data.giftBadges !== undefined ? data.giftBadges : m.giftBadges
                  }
                : m
            )
          : prev
      );

      if (
        data.nameBannerUrl !== undefined ||
        data.displayName !== undefined ||
        data.nameColor !== undefined ||
        data.textColor !== undefined ||
        data.nameGradient !== undefined
      ) {
        setWallPosts((prev) =>
          prev.some((p) => matchName(p.username) || p.comments?.some((c) => matchName(c.username)))
            ? prev.map((p) => {
                const isAuthor = matchName(p.username);
                const hasMatchedComment = p.comments?.some((c) => matchName(c.username));
                if (!isAuthor && !hasMatchedComment) return p;
                const updatedComments = hasMatchedComment
                  ? p.comments?.map((c) =>
                      matchName(c.username)
                        ? {
                            ...c,
                            displayName: data.displayName !== undefined ? data.displayName : c.displayName,
                            nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : c.nameBannerUrl,
                            nameColor: data.nameColor !== undefined ? data.nameColor || undefined : c.nameColor,
                            textColor: data.textColor !== undefined ? data.textColor || undefined : c.textColor,
                            nameGradient: data.nameGradient !== undefined ? data.nameGradient || undefined : c.nameGradient
                          }
                        : c
                    )
                  : p.comments;
                return {
                  ...p,
                  displayName: isAuthor && data.displayName !== undefined ? data.displayName : p.displayName,
                  nameBannerUrl: isAuthor && data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : p.nameBannerUrl,
                  nameColor: isAuthor && data.nameColor !== undefined ? data.nameColor || undefined : p.nameColor,
                  textColor: isAuthor && data.textColor !== undefined ? data.textColor || undefined : p.textColor,
                  nameGradient: isAuthor && data.nameGradient !== undefined ? data.nameGradient || undefined : p.nameGradient,
                  comments: updatedComments
                };
              })
            : prev
        );
        setStoriesList((prev) =>
          prev.some((st) => matchName(st.username) || st.comments?.some((c) => matchName(c.username)))
            ? prev.map((st) => {
                const isAuthor = matchName(st.username);
                const hasMatchedComment = st.comments?.some((c) => matchName(c.username));
                if (!isAuthor && !hasMatchedComment) return st;
                const updatedComments = hasMatchedComment
                  ? st.comments?.map((c) =>
                      matchName(c.username)
                        ? {
                            ...c,
                            displayName: data.displayName !== undefined ? data.displayName : c.displayName,
                            nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : c.nameBannerUrl
                          }
                        : c
                    )
                  : st.comments;
                return {
                  ...st,
                  displayName: isAuthor && data.displayName !== undefined ? data.displayName : st.displayName,
                  nameBannerUrl: isAuthor && data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : st.nameBannerUrl,
                  comments: updatedComments
                };
              })
            : prev
        );
        setPrivateMessages((prev) =>
          prev.some((pm) => matchName(pm.fromUsername) || matchName(pm.toUsername))
            ? prev.map((pm) =>
                matchName(pm.fromUsername) || matchName(pm.toUsername)
                  ? {
                      ...pm,
                      fromDisplayName: matchName(pm.fromUsername) && data.displayName !== undefined ? data.displayName : pm.fromDisplayName,
                      toDisplayName: matchName(pm.toUsername) && data.displayName !== undefined ? data.displayName : pm.toDisplayName,
                      fromNameBannerUrl:
                        matchName(pm.fromUsername) && data.nameBannerUrl !== undefined
                          ? data.nameBannerUrl || undefined
                          : pm.fromNameBannerUrl,
                      toNameBannerUrl:
                        matchName(pm.toUsername) && data.nameBannerUrl !== undefined
                          ? data.nameBannerUrl || undefined
                          : pm.toNameBannerUrl
                    }
                  : pm
              )
            : prev
        );
        setProfileVisitorsList((prev) =>
          prev.some((v) => matchName(v.username))
            ? prev.map((v) =>
                matchName(v.username)
                  ? {
                      ...v,
                      displayName: data.displayName !== undefined ? data.displayName : v.displayName,
                      nameBannerUrl: data.nameBannerUrl !== undefined ? data.nameBannerUrl || undefined : v.nameBannerUrl
                    }
                  : v
              )
            : prev
        );
      }
    }
  );

  return () => {
    reg.cleanup();
  };
}
