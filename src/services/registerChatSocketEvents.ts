import { createClientLogger } from '../utils/clientLogger';
import type React from 'react';
import { io, Socket } from 'socket.io-client';
import type { AudioMeshManager, SharedMusicState, SmartIsolationStatus } from '../utils/audioMesh';
import type { LiveBroadcastAudioManager } from '../utils/liveBroadcastMedia';
import { sounds } from '../utils/soundEffects';
import type { MembershipDesignCatalog } from '../constants/membershipDesigns';
import { getCachedVersions } from '../utils/clientDeltaCache';
import { getApiBaseUrl } from '../utils/apiBase';
import type { ChatShortcut } from '../utils/chatShortcuts';
import {
  notifySocketActivity,
  startHeartbeatWorker,
  stopHeartbeatWorker,
  setupVisibilityResync,
  registerBfCacheCallbacks
} from '../utils/connectionKeepAlive';
import { mediaSessionManager } from '../utils/mediaSessionManager';
import type { EmblemsConfig } from '../utils/emblemsSystem';
import type { CustomThemePreset, ThemeFullStyle } from '../constants/themeStyles';
import type { IncomingCallData, ActiveCallState, QueuedCallSignal } from '../components/PrivateCallOverlay';
import type { StoryHighlightItem } from '../components/InstagramStoryViewer';
import type { FloatingMediaItem } from '../components/FloatingMediaPlayer';
import type { RevealedNicksInfo } from '../components/AudioAlertsAndRevealModals';
import type {
  BannedRecord,
  MutedRecord,
  RecentLoginEntry,
  RegisteredMemberSummary,
  RolePermissions,
  StaffMemo,
  FilterAlertItem,
  OutboxPendingItem,
  User,
  StoryItem,
  Message,
  TypingUser,
  MicSlot,
  ProfileVisitorRecord,
  RoomLiveBroadcastState,
  WallPost,
  PrivateMessage,
  ChatRoom,
  MonitorEvent,
  RoleDefinition,
  PinnedRoomMessageItem,
  RoomPoll,
  RaiseHandEntry,
  WatchTogetherState,
  RoomStatData,
  LikesThresholdSettings,
  ServerSecuritySettings,
  MessageRetentionLimits,
  ChatQualitySettings,
  WaitingRoomUserItem
} from '../types/chat';
import { registerSessionAndAuthSocketEvents } from './socket/registerSessionAndAuthSocketEvents';
import { registerMessagesAndPmSocketEvents } from './socket/registerMessagesAndPmSocketEvents';
import { registerSocialAndMediaSocketEvents } from './socket/registerSocialAndMediaSocketEvents';
import { registerRoomAndHistorySocketEvents } from './socket/registerRoomAndHistorySocketEvents';
import { registerModerationAndConfigSocketEvents } from './socket/registerModerationAndConfigSocketEvents';
import { registerConfigSyncSocketEvents } from './socket/registerConfigSyncSocketEvents';
import { registerPresenceAndRosterSocketEvents } from './socket/registerPresenceAndRosterSocketEvents';
const logger = createClientLogger('socket-events');

export interface GlobalAppearanceSyncPayload {
  theme?: string;
  activeThemeStyle?: ThemeFullStyle;
  fontFamily?: string;
  fontWeight?: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  wallpaper?: string;
  bubbleStyle?: string;
  bannerUrl?: string;
  logoUrl?: string;
  appIconUrl?: string;
  customThemes?: CustomThemePreset[];
  customThemeUpsert?: CustomThemePreset;
  customThemeDeleteId?: string;
  memberBannerScale?: number;
  memberAvatarScale?: number;
}

export interface RoomSettingsSyncPayload {
  room?: string;
  isChatLocked?: boolean;
  slowModeSeconds?: number;
  isVoiceLocked?: boolean;
  showDeletedNotice?: boolean;
  pinnedTopic?: string;
  welcomeMessage?: string;
  welcomeEnabled?: boolean;
  settings?: {
    isChatLocked?: boolean;
    slowModeSeconds?: number;
    isVoiceLocked?: boolean;
    showDeletedNotice?: boolean;
    pinnedTopic?: string;
    welcomeMessage?: string;
    welcomeEnabled?: boolean;
  };
}

export interface InitialRosterSocketPayload {
  onlineCount: number;
  users: User[];
  rooms?: ChatRoom[];
  roomStats?: RoomStatData[];
  bannedList?: BannedRecord[];
  serverSecurity?: ServerSecuritySettings;
  staffMemos?: StaffMemo[];
  filterAlerts?: FilterAlertItem[];
  monitoredWords?: string[];
  shortcuts?: ChatShortcut[];
  likesSettings?: LikesThresholdSettings;
  marqueeTicker?: string;
  needsAdminSetup?: boolean;
  registeredMembersCount?: number;
  rolePermissions?: Record<string, RolePermissions>;
  generalWelcome?: { enabled: boolean; message: string; title: string };
  emblemsConfig?: EmblemsConfig;
  membershipDesignCatalog?: MembershipDesignCatalog;
  stories?: StoryItem[];
  wallPosts?: WallPost[];
  wallMeta?: { unreadHintTimestamps?: number[] };
  globalAppearance?: GlobalAppearanceSyncPayload;
  recentLogins?: RecentLoginEntry[];
  rolesConfig?: RoleDefinition[];
  messageRetentionLimits?: MessageRetentionLimits;
  chatQualitySettings?: ChatQualitySettings;
  versions?: Record<string, string | undefined>;
}

export interface ChatConfigSyncPayload {
  rooms?: ChatRoom[];
  roomSettings?: RoomSettingsSyncPayload;
  globalAppearance?: GlobalAppearanceSyncPayload;
  emblemsConfig?: EmblemsConfig;
  membershipDesignCatalog?: MembershipDesignCatalog;
  rolesConfig?: RoleDefinition[];
  rolePermissions?: Record<string, RolePermissions>;
  generalWelcome?: { enabled: boolean; message: string; title: string };
  shortcuts?: ChatShortcut[];
  likesSettings?: Partial<LikesThresholdSettings>;
  messageRetentionLimits?: MessageRetentionLimits;
  serverSecurity?: Partial<ServerSecuritySettings>;
  chatQualitySettings?: ChatQualitySettings;
  recentLogins?: RecentLoginEntry[];
  versions?: Record<string, string | undefined>;
}

export interface SocketEventLiveDeps {
  keepAlivePlayerEnabled: boolean;
  triggerAnnouncementDisplay: (durationMs?: number) => void;
  flushPendingMessagesQueue: (targetSocket?: Socket | null) => void;
  pruneMessagesByRoomLimit: (msgs: Message[], roomMax: number) => Message[];
  persistPrivateMessagesSession: (msgs: PrivateMessage[], customLimit?: number) => void;
  getRoleLevel: (roleId?: string) => number;
  hasUserPermission: (user: User | null | undefined, permKey: string) => boolean;
  getRoleBadge: (role: string) => {
    title: string;
    short: string;
    badgeClass: string;
    borderClass: string;
    textClass: string;
    description: string;
  };
  triggerRoomSkeleton: () => void;
  dismissRoomSkeleton: () => void;
  buildKeepAliveMediaInfo: (username?: string, room?: string) => {
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
  };
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  triggerFloatingReaction: (emoji: string) => void;
  preloadPrivateCallOverlay: () => void;
  exchangeCookieGrant: (grant?: string) => Promise<boolean>;
  clearLocalSessionState: (clearMessages?: boolean) => void;
}

export interface RegisterChatSocketEventsParams {
  depsRef: React.MutableRefObject<SocketEventLiveDeps>;
  reconnectBannerDelaySecondsRef: React.MutableRefObject<number>;
  reconnectBannerTimerRef: React.MutableRefObject<number | null>;
  offlineGraceSecondsRef: React.MutableRefObject<number>;
  isForcedLoggedOutRef: React.MutableRefObject<boolean>;
  currentUserRef: React.MutableRefObject<User | null>;
  isRestoringAdminReturnRef: React.MutableRefObject<boolean>;
  isIncognitoClientRef: React.MutableRefObject<boolean>;
  pendingMessagesQueueRef: React.MutableRefObject<OutboxPendingItem[]>;
  hasConnectedOnceRef: React.MutableRefObject<boolean>;
  messageRetentionLimitsRef: React.MutableRefObject<MessageRetentionLimits>;
  activeDrawerRef: React.MutableRefObject<'none' | 'users' | 'rooms' | 'pm' | 'wall' | 'settings' | 'profile'>;
  lastSeenWallTimeRef: React.MutableRefObject<number>;
  clientWallVersionRef: React.MutableRefObject<string | undefined>;
  clientStoriesVersionRef?: React.MutableRefObject<string | undefined>;
  latestServerStoriesVersionRef?: React.MutableRefObject<string | undefined>;
  storiesFetchedOnceRef?: React.MutableRefObject<boolean>;
  clientMembershipCatalogVersionRef?: React.MutableRefObject<string | undefined>;
  latestServerMembershipCatalogVersionRef?: React.MutableRefObject<string | undefined>;
  membershipCatalogFetchedOnceRef?: React.MutableRefObject<boolean>;
  wallPostsRef: React.MutableRefObject<WallPost[]>;
  floatingLikeTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  regMembersVersionRef: React.MutableRefObject<string | undefined>;
  allConnectedUsersRef: React.MutableRefObject<User[]>;
  lastWatchVideoKeyRef: React.MutableRefObject<string>;
  liveGiftOverlayEnabledRef: React.MutableRefObject<boolean>;
  batterySaverRef: React.MutableRefObject<boolean>;
  liveGiftOverlayTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  ignoredUsersSetRef: React.MutableRefObject<Set<string>>;
  isNearBottomRef: React.MutableRefObject<boolean>;
  allNotificationsDisabledRef: React.MutableRefObject<boolean>;
  fetchedPmHistoryPartnersRef: React.MutableRefObject<Set<string>>;
  roomEntryTimestampRef: React.MutableRefObject<number>;
  floatingVideoStateRef: React.MutableRefObject<FloatingMediaItem | null>;
  pendingCallActionRef: React.MutableRefObject<{
    type: 'answer' | 'reject';
    callId: string;
    toId?: string;
    toUsername: string;
  } | null>;
  messagesRef: React.MutableRefObject<Message[]>;
  audioManagerRef: React.MutableRefObject<AudioMeshManager | null>;
  selectedPmUserRef: React.MutableRefObject<User | null>;
  pmMutedUsersRef: React.MutableRefObject<string[]>;
  hideTypingAndReadRef: React.MutableRefObject<boolean>;
  rosterUsersRef: React.MutableRefObject<User[]>;
  liveAudioManagerRef: React.MutableRefObject<LiveBroadcastAudioManager | null>;
  liveFrameIntervalRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  liveMediaStreamRef: React.MutableRefObject<MediaStream | null>;
  isSpeakerMutedRef: React.MutableRefObject<boolean>;
  callOverlaySignalReadyRef: React.MutableRefObject<boolean>;
  activeCallRef: React.MutableRefObject<ActiveCallState | null>;
  incomingCallRef: React.MutableRefObject<IncomingCallData | null>;
  earlyCallSignalsRef: React.MutableRefObject<QueuedCallSignal[]>;
  socketRef: React.MutableRefObject<Socket | null>;
  entranceEffectEnabledRef: React.MutableRefObject<boolean>;
  vipEntranceTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  roomMessagesCacheRef: React.MutableRefObject<
    Map<string, { messages: Message[]; hasMore: boolean; cachedAt: number }>
  >;
  roomHistoryMetaHasMoreRef: React.MutableRefObject<Map<string, boolean>>;
  isPendingRestoreHistoryRef: React.MutableRefObject<boolean>;
  lastRoomSyncAtRef: React.MutableRefObject<number>;
  forceRoomScrollBottomRef: React.MutableRefObject<boolean>;
  setAppearanceReady: React.Dispatch<React.SetStateAction<boolean>>;
  setIsConnected: React.Dispatch<React.SetStateAction<boolean>>;
  setConnectionState: React.Dispatch<React.SetStateAction<'connected' | 'reconnecting' | 'disconnected'>>;
  setLoginError: React.Dispatch<React.SetStateAction<string | null>>;
  setPingLatency: React.Dispatch<React.SetStateAction<number | null>>;
  setIsSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
  setStoriesList: React.Dispatch<React.SetStateAction<StoryItem[]>>;
  setOnlineCount: React.Dispatch<React.SetStateAction<number>>;
  setRosterUsers: React.Dispatch<React.SetStateAction<User[]>>;
  setNeedsAdminSetup: React.Dispatch<React.SetStateAction<boolean>>;
  setRegisteredMembersCount: React.Dispatch<React.SetStateAction<number>>;
  setAllConnectedUsers: React.Dispatch<React.SetStateAction<User[]>>;
  setRoomsList: React.Dispatch<React.SetStateAction<ChatRoom[]>>;
  setRoomStatsData: React.Dispatch<React.SetStateAction<RoomStatData[]>>;
  setServerSecurity: React.Dispatch<React.SetStateAction<ServerSecuritySettings>>;
  setFilterAlertsList: React.Dispatch<React.SetStateAction<FilterAlertItem[]>>;
  setFilterAlertsCount: React.Dispatch<React.SetStateAction<number>>;
  setMonitoredWordsList: React.Dispatch<React.SetStateAction<string[]>>;
  setShortcuts: React.Dispatch<React.SetStateAction<ChatShortcut[]>>;
  setLikesSettings: React.Dispatch<React.SetStateAction<LikesThresholdSettings>>;
  setRolePermissions: React.Dispatch<React.SetStateAction<Record<string, RolePermissions>>>;
  setGeneralWelcome: React.Dispatch<React.SetStateAction<{ enabled: boolean; message: string; title: string }>>;
  setEmblemsConfig: React.Dispatch<React.SetStateAction<EmblemsConfig>>;
  setFalconChatBanner: React.Dispatch<React.SetStateAction<string>>;
  setFalconAvatarIcon: React.Dispatch<React.SetStateAction<string>>;
  setMembershipDesignCatalog: React.Dispatch<React.SetStateAction<MembershipDesignCatalog>>;
  setWallPosts: React.Dispatch<React.SetStateAction<WallPost[]>>;
  setUnreadWallCount: React.Dispatch<React.SetStateAction<number>>;
  setCustomThemes: React.Dispatch<React.SetStateAction<CustomThemePreset[]>>;
  setActiveTheme: React.Dispatch<React.SetStateAction<string>>;
  setFontFamily: React.Dispatch<React.SetStateAction<string>>;
  setChatFontWeight: React.Dispatch<React.SetStateAction<'thin' | 'normal' | 'default' | 'bold' | 'black'>>;
  setMemberBannerScale: React.Dispatch<React.SetStateAction<number>>;
  setMemberAvatarScale: React.Dispatch<React.SetStateAction<number>>;
  setActiveWallpaper: React.Dispatch<React.SetStateAction<string>>;
  setBubbleStyle: React.Dispatch<React.SetStateAction<string>>;
  setRecentLogins: React.Dispatch<React.SetStateAction<RecentLoginEntry[]>>;
  setRolesConfig: React.Dispatch<React.SetStateAction<RoleDefinition[]>>;
  setMessageRetentionLimits: React.Dispatch<React.SetStateAction<MessageRetentionLimits>>;
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setPrivateMessages: React.Dispatch<React.SetStateAction<PrivateMessage[]>>;
  setChatQualitySettings: React.Dispatch<React.SetStateAction<ChatQualitySettings>>;
  setRoomSettings: React.Dispatch<
    React.SetStateAction<{
      isChatLocked: boolean;
      slowModeSeconds: number;
      isVoiceLocked: boolean;
      showDeletedNotice?: boolean;
      pinnedTopic?: string;
      welcomeMessage?: string;
      welcomeEnabled?: boolean;
    }>
  >;
  setPinnedTopic: React.Dispatch<React.SetStateAction<string>>;
  setMonitorLogs: React.Dispatch<React.SetStateAction<MonitorEvent[]>>;
  setBannedList: React.Dispatch<React.SetStateAction<BannedRecord[]>>;
  setMutedList: React.Dispatch<React.SetStateAction<MutedRecord[]>>;
  setStaffMemos: React.Dispatch<React.SetStateAction<StaffMemo[]>>;
  setWaitingRoomUsers: React.Dispatch<React.SetStateAction<WaitingRoomUserItem[]>>;
  setProfileTargetUser: React.Dispatch<React.SetStateAction<User | null>>;
  setSelectedPmUser: React.Dispatch<React.SetStateAction<User | null>>;
  setSettingName: React.Dispatch<React.SetStateAction<string>>;
  setSettingQuote: React.Dispatch<React.SetStateAction<string>>;
  setSettingNameColor: React.Dispatch<React.SetStateAction<string>>;
  setSettingTextColor: React.Dispatch<React.SetStateAction<string>>;
  setSettingStatusColor: React.Dispatch<React.SetStateAction<string>>;
  setProfileVisitorsList: React.Dispatch<React.SetStateAction<ProfileVisitorRecord[]>>;
  setFloatingLikeAlert: React.Dispatch<
    React.SetStateAction<{ fromUsername: string; fromAvatar?: string; flag?: string; likes: number } | null>
  >;
  setGiftReceivedAlert: React.Dispatch<
    React.SetStateAction<{
      fromUsername: string;
      fromAvatar?: string;
      giftTitle: string;
      giftUrl: string;
      giftMessage?: string;
    } | null>
  >;
  setRevealedNicksData: React.Dispatch<React.SetStateAction<RevealedNicksInfo | null>>;
  setShowRevealedNicksModal: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLoadingRegisteredMembers: React.Dispatch<React.SetStateAction<boolean>>;
  setAllRegisteredMembers: React.Dispatch<React.SetStateAction<RegisteredMemberSummary[]>>;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  setPinnedChatMessage: React.Dispatch<React.SetStateAction<{ id: string; username: string; text: string } | null>>;
  setPinnedMessagesMulti: React.Dispatch<React.SetStateAction<PinnedRoomMessageItem[]>>;
  setLoadingOlderRoomMsgs: React.Dispatch<React.SetStateAction<boolean>>;
  setHasMoreOlderRoomMsgs: React.Dispatch<React.SetStateAction<boolean>>;
  setRoomPolls: React.Dispatch<React.SetStateAction<RoomPoll[]>>;
  setRaiseHandQueue: React.Dispatch<React.SetStateAction<RaiseHandEntry[]>>;
  setWatchTogetherState: React.Dispatch<React.SetStateAction<WatchTogetherState | null>>;
  setShowWatchTogetherModal: React.Dispatch<React.SetStateAction<boolean>>;
  setWatchTogetherFolded: React.Dispatch<React.SetStateAction<boolean>>;
  setLoadingOlderPm: React.Dispatch<React.SetStateAction<boolean>>;
  setHasMoreOlderPm: React.Dispatch<React.SetStateAction<boolean>>;
  setProfileHighlightsMap: React.Dispatch<React.SetStateAction<Record<string, StoryHighlightItem[]>>>;
  setMyArchivedStories: React.Dispatch<
    React.SetStateAction<
      Array<{
        id: string;
        title: string;
        mediaUrl: string;
        mediaType: 'image' | 'video';
        createdAt: number;
        archivedAt: number;
      }>
    >
  >;
  setBookmarkedWallIds: React.Dispatch<React.SetStateAction<string[]>>;
  setIsLoadingWallPosts?: React.Dispatch<React.SetStateAction<boolean>>;
  setLoadingMoreWallPosts: React.Dispatch<React.SetStateAction<boolean>>;
  setHasMoreWallPosts: React.Dispatch<React.SetStateAction<boolean>>;
  setTypingUsers: React.Dispatch<React.SetStateAction<TypingUser[]>>;
  setPmTypingUsers: React.Dispatch<
    React.SetStateAction<Record<string, { username: string; avatarUrl?: string; nameBannerUrl?: string; lastTypedAt: number }>>
  >;
  setActiveAdminSiren: React.Dispatch<React.SetStateAction<{ from: string; message: string; timestamp: number } | null>>;
  setReceivedOfficialWarning: React.Dispatch<
    React.SetStateAction<{ id?: string; from: string; text: string; createdAt?: number } | null>
  >;
  setPendingWarningsQueue: React.Dispatch<
    React.SetStateAction<Array<{ id?: string; from: string; text: string; createdAt?: number }>>
  >;
  setEditingPmId: React.Dispatch<React.SetStateAction<string | null>>;
  setPmReplyingTo: React.Dispatch<React.SetStateAction<{ id: string; username: string; text: string } | null>>;
  setCriticalBroadcast: React.Dispatch<
    React.SetStateAction<{ id: string; title: string; text: string; sender: string; senderRole: string; time: string } | null>
  >;
  setLiveMediaStream: React.Dispatch<React.SetStateAction<MediaStream | null>>;
  setIsBroadcastingLive: React.Dispatch<React.SetStateAction<boolean>>;
  setIsWatchingLive: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLiveMinimized: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLiveCameraOff: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLiveMicMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLiveScreenSharing: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveRoomLiveBroadcast: React.Dispatch<React.SetStateAction<RoomLiveBroadcastState | null>>;
  setLiveRemoteVideoFrame: React.Dispatch<React.SetStateAction<string | null>>;
  setLiveRemoteVideoStream: React.Dispatch<React.SetStateAction<MediaStream | null>>;
  setIsLiveViewerMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setLiveAudioBlocked: React.Dispatch<React.SetStateAction<boolean>>;
  setVoiceAutoplayBlocked: React.Dispatch<React.SetStateAction<boolean>>;
  setWaitingRoomInfo: React.Dispatch<
    React.SetStateAction<{ targetRoom: string; reason: string; welcomeMessage?: string; enteredAt: number } | null>
  >;
  setSettingAvatar: React.Dispatch<React.SetStateAction<string>>;
  setNameGradient: React.Dispatch<React.SetStateAction<string>>;
  setChatFontSize: React.Dispatch<React.SetStateAction<'sm' | 'base' | 'lg' | 'xl'>>;
  setUiScalePercent: React.Dispatch<React.SetStateAction<number>>;
  setPmPrivacyMode: React.Dispatch<React.SetStateAction<'all' | 'friends' | 'none'>>;
  setIsPmDisabled: React.Dispatch<React.SetStateAction<boolean>>;
  setHideTypingAndRead: React.Dispatch<React.SetStateAction<boolean>>;
  setBatterySaver: React.Dispatch<React.SetStateAction<boolean>>;
  setEntranceEffectEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setLiveGiftOverlayEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setUnreadPerUser: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  unreadPerUserRef: React.MutableRefObject<Record<string, number>>;
  setIsRestoringAdminReturn: React.Dispatch<React.SetStateAction<boolean>>;
  setLiveGiftOverlay: React.Dispatch<
    React.SetStateAction<{
      id: string;
      fromUsername: string;
      toUsername: string;
      giftTitle: string;
      giftUrl: string;
      giftMessage?: string;
    } | null>
  >;
  setUnreadMentionIds: React.Dispatch<React.SetStateAction<string[]>>;
  setUnreadRoomMsgCount: React.Dispatch<React.SetStateAction<number>>;
  setFirstUnreadRoomMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  setMicSlots: React.Dispatch<React.SetStateAction<MicSlot[]>>;
  setMicActionSlot: React.Dispatch<React.SetStateAction<{ slotNumber: number; slotUser: User | null } | null>>;
  setIgnoredUsers: React.Dispatch<React.SetStateAction<string[]>>;
  setStarredMessages: React.Dispatch<React.SetStateAction<Array<{ id: string; username: string; displayName?: string; text: string; time: string }>>>;
  setPmPinnedUsers: React.Dispatch<React.SetStateAction<string[]>>;
  setPmMutedUsers: React.Dispatch<React.SetStateAction<string[]>>;
  setPmArchivedUsers: React.Dispatch<React.SetStateAction<string[]>>;
  setUserFriends: React.Dispatch<React.SetStateAction<string[]>>;
  setDailyStreakCount: React.Dispatch<React.SetStateAction<number>>;
  setDailyRewardClaimedToday: React.Dispatch<React.SetStateAction<boolean>>;
  setNotificationCount: React.Dispatch<React.SetStateAction<number>>;
  setActiveDrawer: React.Dispatch<
    React.SetStateAction<'none' | 'users' | 'rooms' | 'pm' | 'wall' | 'settings' | 'profile'>
  >;
  setLiveViewerCount: React.Dispatch<React.SetStateAction<number>>;
  setForcedLogoutInfo: React.Dispatch<React.SetStateAction<{ show: boolean; message: string; timestamp: number } | null>>;
  setActiveCall: React.Dispatch<React.SetStateAction<ActiveCallState | null>>;
  setIncomingCall: React.Dispatch<React.SetStateAction<IncomingCallData | null>>;
  setSocket: React.Dispatch<React.SetStateAction<Socket | null>>;
  setMicVolume: React.Dispatch<React.SetStateAction<number>>;
  setSharedMusicState: React.Dispatch<React.SetStateAction<SharedMusicState>>;
  setSmartIsolationStatus: React.Dispatch<React.SetStateAction<SmartIsolationStatus>>;
  setAudioManager: React.Dispatch<React.SetStateAction<AudioMeshManager | null>>;
  setMicTurnTimers: React.Dispatch<
    React.SetStateAction<Record<number, { endsAt: number; totalSeconds: number; username: string }>>
  >;
  setVipEntranceBanner: React.Dispatch<
    React.SetStateAction<{ username: string; displayName: string; role: string; avatarUrl?: string; nameGradient?: string } | null>
  >;
  setLiveQuizBanner: React.Dispatch<
    React.SetStateAction<{ question: string; pointsReward: number; winner?: string | null; status: string } | null>
  >;
  setLiveChallengeInvite: React.Dispatch<
    React.SetStateAction<{ id: string; challenger: string; gameType: string } | null>
  >;
  setWallActivityNotifications: React.Dispatch<
    React.SetStateAction<
      Array<{
        id: string;
        type: 'like' | 'comment';
        postId: string;
        actorUsername: string;
        actorDisplayName: string;
        actorAvatar?: string;
        snippet?: string;
        timestamp: number;
        read?: boolean;
      }>
    >
  >;
  setEditingMsgId?: React.Dispatch<React.SetStateAction<string | null>>;
  setReplyingTo?: React.Dispatch<React.SetStateAction<{ id: string; username: string; text: string; mediaUrl?: string } | null>>;
  setActiveMsgMenuId?: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveThreadRoot?: React.Dispatch<React.SetStateAction<Message | null>>;
}

export function registerChatSocketEvents(params: RegisterChatSocketEventsParams): () => void {
  const {
    depsRef,
    currentUserRef,
    messageRetentionLimitsRef,
    activeDrawerRef,
    clientWallVersionRef,
    clientStoriesVersionRef,
    latestServerStoriesVersionRef,
    storiesFetchedOnceRef,
    wallPostsRef,
    floatingLikeTimerRef,
    roomEntryTimestampRef,
    messagesRef,
    audioManagerRef,
    selectedPmUserRef,
    liveAudioManagerRef,
    liveFrameIntervalRef,
    liveMediaStreamRef,
    socketRef,
    vipEntranceTimerRef,
    lastRoomSyncAtRef,
    setLiveMediaStream,
    setIsBroadcastingLive,
    setIsWatchingLive,
    setIsLiveMinimized,
    setIsLiveCameraOff,
    setIsLiveMicMuted,
    setIsLiveScreenSharing,
    setActiveRoomLiveBroadcast,
    setLiveRemoteVideoFrame,
    setLiveRemoteVideoStream,
    setIsLiveViewerMuted,
    setLiveAudioBlocked,
    setVoiceAutoplayBlocked,
    setSocket,
    setMicVolume,
    setSharedMusicState,
    setSmartIsolationStatus,
    setAudioManager
  } = params;

  try {
    localStorage.removeItem('falcon_saved_profile');
  } catch {}

  const remoteServerUrl = getApiBaseUrl() || undefined;
  let lastRoomSyncEmitAt = 0;
  const socketOptions = {
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 300,
    reconnectionDelayMax: 1500,
    randomizationFactor: 0.1,
    timeout: 12000,
    transports: ['websocket', 'polling'],
    upgrade: true,
    rememberUpgrade: true,
    autoConnect: true,
    withCredentials: true,
    auth: (cb: (data: Record<string, unknown>) => void) => {
      cb({ cachedVersions: getCachedVersions() });
    }
  };
  const s = remoteServerUrl ? io(remoteServerUrl, socketOptions) : io(socketOptions);

  s.onAny(() => {
    notifySocketActivity();
  });
  const attachEngineActivityListeners = () => {
    try {
      const eng = (
        s.io as unknown as {
          engine?: {
            __activityHooked?: boolean;
            on?: (event: string, listener: () => void) => void;
          };
        }
      )?.engine;
      if (!eng || eng.__activityHooked) return;
      eng.__activityHooked = true;
      eng.on?.('packet', () => notifySocketActivity());
      eng.on?.('heartbeat', () => notifySocketActivity());
    } catch {}
  };

  const cleanupClientLiveSession = (clearRoomBroadcast = false) => {
    liveAudioManagerRef.current?.stop();
    if (liveFrameIntervalRef.current) {
      clearTimeout(liveFrameIntervalRef.current);
      clearInterval(liveFrameIntervalRef.current);
      liveFrameIntervalRef.current = null;
    }
    if (liveMediaStreamRef.current) {
      liveMediaStreamRef.current.getTracks().forEach((track) => track.stop());
      liveMediaStreamRef.current = null;
      setLiveMediaStream(null);
    }
    mediaSessionManager.deactivateMedia('active-live-broadcast');
    setIsBroadcastingLive(false);
    setIsWatchingLive(false);
    setIsLiveMinimized(false);
    setIsLiveCameraOff(false);
    setIsLiveMicMuted(false);
    setIsLiveScreenSharing(false);
    setIsLiveViewerMuted(false);
    setLiveAudioBlocked(false);
    setLiveRemoteVideoFrame(null);
    setLiveRemoteVideoStream(null);
    if (clearRoomBroadcast) {
      setActiveRoomLiveBroadcast(null);
    }
  };

  const cleanupSessionAndAuthEvents = registerSessionAndAuthSocketEvents({
    socket: s,
    params,
    attachEngineActivityListeners,
    cleanupClientLiveSession,
    getLastRoomSyncEmitAt: () => lastRoomSyncEmitAt,
    setLastRoomSyncEmitAt: (ts: number) => {
      lastRoomSyncEmitAt = ts;
    }
  });

  startHeartbeatWorker(s);

  const cleanupMessagesAndPmEvents = registerMessagesAndPmSocketEvents({
    socket: s,
    params
  });

  const cleanupConfigSyncEvents = registerConfigSyncSocketEvents({
    socket: s,
    params
  });

  const cleanupPresenceAndRosterEvents = registerPresenceAndRosterSocketEvents({
    socket: s,
    params
  });

  const cleanupModerationEvents = registerModerationAndConfigSocketEvents({
    socket: s,
    params
  });

  const cleanupRoomAndHistoryEvents = registerRoomAndHistorySocketEvents({
    socket: s,
    params
  });

  const cleanupSocialEvents = registerSocialAndMediaSocketEvents({
    socket: s,
    params,
    cleanupClientLiveSession
  });

  socketRef.current = s;
  setSocket(s);

  const cleanupVisibility = setupVisibilityResync(s, (wasDisconnected, elapsedBgSeconds) => {
    if (!wasDisconnected && elapsedBgSeconds < 10) {
      return;
    }
    const currentRoom = currentUserRef.current?.room || 'الغرفة العامة';
    if (s.connected && currentUserRef.current) {
      const nowWakeTs = Date.now();
      const syncedRecently =
        nowWakeTs - lastRoomSyncEmitAt < 3500 ||
        (lastRoomSyncAtRef.current > 0 && nowWakeTs - lastRoomSyncAtRef.current < 3500);
      if (!syncedRecently) {
        const roomMsgs = messagesRef.current.filter(
          (m) => m && m.room && m.room.trim().toLowerCase() === currentRoom.trim().toLowerCase()
        );
        const lastMsg = roomMsgs[roomMsgs.length - 1];
        const isEphemeralRooms = messageRetentionLimitsRef.current?.ephemeralRoomsMode !== false;
        const sinceTs = lastMsg?.timestamp || roomEntryTimestampRef.current;
        if (sinceTs && (!isEphemeralRooms || roomMsgs.length > 0)) {
          lastRoomSyncEmitAt = nowWakeTs;
          s.emit('syncRoomMessages', {
            roomId: currentRoom,
            lastTimestamp: sinceTs,
            lastSyncAt: lastRoomSyncAtRef.current || sinceTs
          });
        }
      }
      if (
        messageRetentionLimitsRef.current?.ephemeralPrivateMode === false &&
        activeDrawerRef.current === 'pm' &&
        selectedPmUserRef.current?.username
      ) {
        s.emit('getPrivateChatHistory', { partnerUsername: selectedPmUserRef.current.username });
      }
      if (activeDrawerRef.current === 'wall') {
        if (
          !storiesFetchedOnceRef?.current ||
          (latestServerStoriesVersionRef?.current &&
            clientStoriesVersionRef?.current !== latestServerStoriesVersionRef.current)
        ) {
          s.emit('getStories', {
            cachedVersion: storiesFetchedOnceRef?.current ? clientStoriesVersionRef?.current : undefined
          });
        }
        const latestUpdatedAt = wallPostsRef.current.reduce(
          (max, p) => Math.max(max, p.updatedAt || p.timestamp || 0),
          0
        );
        s.emit('getWallPosts', {
          version: clientWallVersionRef.current,
          since: latestUpdatedAt > 0 ? latestUpdatedAt : undefined,
          knownIds: wallPostsRef.current.map((p) => p.id)
        });
      }
      depsRef.current.flushPendingMessagesQueue(s);
    } else if (s.disconnected) {
      s.connect();
    }
  });

  let disposed = false;
  let manager: AudioMeshManager | null = null;
  let liveMgr: LiveBroadcastAudioManager | null = null;
  let unregisterBfCache: (() => void) | null = null;

  void Promise.all([
    import('../utils/audioMesh'),
    import('../utils/liveBroadcastMedia')
  ])
    .then(([audioMeshMod, liveMediaMod]) => {
      if (disposed) return;
      const nextManager = new audioMeshMod.AudioMeshManager(s);
      manager = nextManager;
      audioManagerRef.current = nextManager;
      unregisterBfCache = registerBfCacheCallbacks({
        onHide: () => nextManager.suspendSfuForBfCache(),
        onShow: () => nextManager.resumeSfuAfterBfCache()
      });
      nextManager.onVolumeChange = (vol) => setMicVolume(vol);
      nextManager.onAutoplayBlocked = (blocked) => setVoiceAutoplayBlocked(blocked);
      nextManager.onSharedMusicChange = (st) => setSharedMusicState(st);
      nextManager.onSmartIsolationChange = (iso) => setSmartIsolationStatus(iso);
      nextManager.onError = (err) => {
        sounds.playError();
        depsRef.current.showToast(err, 'error');
      };
      setSmartIsolationStatus(nextManager.getSmartIsolationStatus());
      setAudioManager(nextManager);

      const nextLiveMgr = new liveMediaMod.LiveBroadcastAudioManager(s);
      liveMgr = nextLiveMgr;
      liveAudioManagerRef.current = nextLiveMgr;
      nextLiveMgr.onAutoplayBlocked = (blocked) => setLiveAudioBlocked(blocked);
      nextLiveMgr.onRemoteVideoStream = (stream) => setLiveRemoteVideoStream(stream);
    })
    .catch((err) => {
      logger.error('[AudioBootstrap] Failed to load audio engines:', err);
    });

  return () => {
    disposed = true;
    stopHeartbeatWorker();
    cleanupSessionAndAuthEvents();
    cleanupMessagesAndPmEvents();
    cleanupConfigSyncEvents();
    cleanupPresenceAndRosterEvents();
    cleanupModerationEvents();
    cleanupRoomAndHistoryEvents();
    cleanupSocialEvents();
    if (floatingLikeTimerRef.current) {
      clearTimeout(floatingLikeTimerRef.current);
      floatingLikeTimerRef.current = null;
    }
    if (vipEntranceTimerRef.current) {
      clearTimeout(vipEntranceTimerRef.current);
      vipEntranceTimerRef.current = null;
    }
    unregisterBfCache?.();
    cleanupVisibility();
    socketRef.current = null;
    audioManagerRef.current = null;
    liveAudioManagerRef.current = null;
    manager?.destroy();
    liveMgr?.destroy();
    s.removeAllListeners();
    s.disconnect();
  };
}
