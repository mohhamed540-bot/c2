import type { Socket as SocketIOSocket } from 'socket.io';
import type { RoleDefinition } from '../src/utils/permissions.ts';
import { DEFAULT_ROLES_CONFIG } from '../src/utils/permissions.ts';

export type { RoleDefinition };
export { DEFAULT_ROLES_CONFIG };

export type UserRole = 'hassan' | 'admin' | 'super' | 'member' | 'guest' | string;

export interface MemberEngagement {
  activeTimeMinutes: number;
  messagesSent: number;
  wallPostsCount: number;
  micTimeMinutes: number;
  starsLevel: number; // 0 to 5
  progressPercent: number; // 0 to 100
}

export interface StoredMessage {
  id: string;
  room: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  flag?: string;
  badge?: string;
  badgeColor?: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'sticker' | 'audio';
  mediaAlbum?: Array<{ url: string; mediaType: 'image' | 'video' }>;
  replyThreadId?: string;
  voiceNote?: {
    audioUrl: string;
    duration: number;
  };
  replyTo?: {
    id: string;
    username: string;
    displayName?: string;
    text: string;
    mediaUrl?: string;
  };
  time: string;
  timestamp: number;
  reactions?: Record<string, number>;
  reactionUsers?: Record<string, string[]>;
  nameColor?: string;
  textColor?: string;
  nameGradient?: string;
  giftBadges?: string[];
  isGiftAnnouncement?: boolean;
  giftInfo?: {
    fromUsername: string;
    toUsername: string;
    giftTitle: string;
    giftUrl: string;
    giftMessage?: string;
  };
  isEdited?: boolean;
  updatedAt?: number;
  isDeleted?: boolean;
  deletedAt?: number;
  deletedBy?: string;
  deletedByRole?: string;
  welcomeCard?: {
    memberName: string;
    roomName: string;
    rulesSummary: string;
  };
  clientTempId?: string;
}

export interface ConnectedUser {
  id: string;
  username: string;
  displayName?: string;
  room: string;
  avatarSeed: string;
  avatarUrl?: string;
  avatarFrame?: string;
  statusQuote: string;
  flag: string;
  role: UserRole;
  likes: number;
  points: number;
  isVoice: boolean;
  micSlot: number | null; // 1 to 5, or null
  isMuted: boolean;
  isTextMuted: boolean;
  isVoiceMutedByAdmin?: boolean;
  isSpeaking: boolean;
  isSharingMusic?: boolean;
  presenceState?: 'online' | 'away' | 'offline';
  isSuspendedReconnect?: boolean;
  ipAddress?: string;
  ip?: string;
  deviceInfo?: string;
  deviceFingerprint?: string;
  honorBadge?: string;
  nameColor?: string;
  textColor?: string;
  statusColor?: string;
  nameGradient?: string;
  profileBg?: string;
  memberBg?: string;
  memberBgAspect?: number;
  theme?: string;
  fontFamily?: string;
  fontWeight?: string;
  wallpaper?: string;
  bubbleStyle?: string;
  fontSize?: string;
  uiScalePercent?: number;
  nameBannerUrl?: string;
  giftBadges?: string[];
  isPmDisabled?: boolean;
  isGhost?: boolean;
  isIncognito?: boolean;
  isJailed?: boolean;
  isBot?: boolean;
  royalEntryEnabled?: boolean;
  isInWaitingRoom?: boolean;
  waitingRoomTargetRoom?: string;
  waitingRoomReason?: string;
  waitingRoomEnteredAt?: number;
  flagNumber?: number;
  joinedAt: number;
  sessionToken?: string;
  lastActiveTime?: number;
  engagement?: MemberEngagement;
  pmPrivacyMode?: 'all' | 'friends' | 'none';
  hideTypingAndRead?: boolean;
  batterySaver?: boolean;
  entranceEffectEnabled?: boolean;
  liveGiftOverlayEnabled?: boolean;
  _lastGiftSentAt?: number;
  _lastReportAt?: number;
  _lastPointsTransferAt?: number;
  _visitCooldowns?: Map<string, number>;
}

export type AnnotatedSocket = SocketIOSocket & {
  __isAdminPanelSocket?: boolean;
  __supersededBySessionRestore?: boolean;
  __explicitTermination?: boolean;
  __explicitLogoutPending?: boolean;
};

export interface StoryComment {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  text: string;
  time: string;
  timestamp: number;
}

export interface StoryItem {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  flag?: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption?: string;
  createdAt: number;
  time: string;
  likes: number;
  likedUsers?: string[];
  comments?: StoryComment[];
  viewers?: Array<{ username: string; displayName?: string; avatarUrl?: string; viewedAt: number }>;
}

export interface UserSession {
  sessionToken: string;
  user: ConnectedUser;
  currentSocketId: string;
  lastActiveTime: number;
  isExplicitlyLoggedOut: boolean;
  tokenVersion?: number;
}

export interface RecentLoginEntry {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  avatar?: string;
  nameBannerUrl?: string;
  nameColor?: string;
  nameGradient?: string;
  statusQuote?: string;
  statusColor?: string;
  flag: string;
  flagNumber?: number;
  room: string;
  role: string;
  timestamp: number;
  time: string;
}

export interface PersistedSessionRevocations {
  tokens: Record<string, number>;
  usernameCutoffs: Record<string, number>;
}

export interface WallComment {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  nameColor?: string;
  textColor?: string;
  nameGradient?: string;
  text: string;
  time: string;
  timestamp: number;
}

export interface WallPost {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  nameColor?: string;
  textColor?: string;
  nameGradient?: string;
  flag?: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  audioDuration?: number;
  category?: 'posts' | 'quick';
  youtubeVideo?: {
    id: string;
    title: string;
    thumbnail?: string;
    channelTitle?: string;
    duration?: string;
    views?: string;
    uploadedAt?: string;
    url?: string;
  };
  time: string;
  likes: number;
  likedUsers?: string[];
  commentsCount: number;
  comments?: WallComment[];
  timestamp: number;
  updatedAt?: number;
  isEdited?: boolean;
  clientTempId?: string;
}

export interface PrivateMessage {
  id: string;
  fromId: string;
  fromUsername: string;
  fromDisplayName?: string;
  fromAvatar?: string;
  fromNameBannerUrl?: string;
  fromNameColor?: string;
  fromTextColor?: string;
  fromNameGradient?: string;
  toId: string;
  toUsername: string;
  toDisplayName?: string;
  toNameBannerUrl?: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'sticker' | 'audio';
  voiceNote?: {
    audioUrl: string;
    duration: number;
  };
  replyTo?: {
    id: string;
    username: string;
    text: string;
  };
  isCallNotification?: boolean;
  time: string;
  timestamp: number;
  isEdited?: boolean;
  status?: 'sent' | 'delivered' | 'read';
  readAt?: number;
  selfDestructSeconds?: number;
  selfDestructAt?: number;
  hiddenForUsers?: string[];
  clientTempId?: string;
}

export interface ChatRoom {
  id: string;
  name: string;
  desc: string;
  isPasswordProtected: boolean;
  password?: string;
  bannerUrl?: string;
  voiceLimit: number;
  activeVoiceCount: number;
  micMaxDurationSeconds?: number;
  maxMembers?: number;
}

export interface MonitorEvent {
  id: string;
  type: 'join' | 'leave' | 'mic_take' | 'mic_drop' | 'mic_pull' | 'warn' | 'kick' | 'ban' | 'mute' | 'likes' | 'role' | 'word_filter' | 'security' | 'room' | 'siren' | 'jail';
  description: string;
  actor: string;
  target?: string;
  time: string;
  timestamp: number;
}

export interface BannedRecord {
  username: string;
  ip?: string;
  ips?: string[];
  deviceFingerprint?: string;
  deviceFingerprints?: string[];
  reason: string;
  bannedBy: string;
  timestamp: number;
  expiresAt?: number;
  banDurationMinutes?: number;
  banType?: 'auto_filter' | 'manual';
  ipExpiresAt?: number;
  sharedIpWarning?: boolean;
  sharedAccountsCount?: number;
}

export interface FilterViolationEntry {
  timestamp: number;
  word: string;
  username: string;
}

export interface JailedRecord {
  username: string;
  ip?: string;
  reason: string;
  jailedBy: string;
  timestamp: number;
}

export interface MutedRecord {
  username: string;
  ip?: string;
  ips?: string[];
  deviceFingerprint?: string;
  deviceFingerprints?: string[];
  muteText: boolean;
  muteVoice: boolean;
  reason: string;
  mutedBy: string;
  timestamp: number;
}

export interface ActiveMuteMatchResult {
  isMuted: boolean;
  muteText: boolean;
  muteVoice: boolean;
  matchedRecord?: MutedRecord;
}

export interface ChatShortcut {
  id: string;
  trigger: string;
  replacement: string;
  createdBy?: string;
  createdAt: number;
}

export interface CompiledChatShortcut {
  trigger: string;
  replacement: string;
  regex: RegExp | null;
}

export interface RoomSettings {
  isChatLocked: boolean;
  slowModeSeconds: number;
  isVoiceLocked: boolean;
  showDeletedNotice?: boolean;
  pinnedTopic?: string;
  welcomeMessage?: string;
  welcomeEnabled?: boolean;
  wallpaper?: string;
}

export interface StoredRoomPoll {
  id: string;
  room: string;
  question: string;
  createdBy: string;
  createdAt: number;
  expiresAt?: number;
  isClosed?: boolean;
  options: Array<{ id: string; text: string; voters: string[] }>;
}

export interface LikesThresholdSettings {
  roomTextLikes: number;
  roomMediaLikes: number;
  wallTextLikes: number;
  wallMediaLikes: number;
  pmTextLikes: number;
  pmMediaLikes: number;
  micLikes: number;
  callLikes: number;
}

export interface MessageRetentionLimits {
  roomMaxMessages: number;
  wallMaxPosts: number;
  privateMaxMessages: number;
  ephemeralRoomsMode?: boolean;
  ephemeralPrivateMode?: boolean;
}

export interface RolePermissions {
  canSendText?: boolean;
  canSendMedia?: boolean;
  canSendVoiceNotes?: boolean;
  canDeleteMessage?: boolean;
  canDeleteMessages?: boolean;
  canPinMessage?: boolean;
  canClearRoomChat?: boolean;
  canLockRoom?: boolean;
  canSetSlowMode?: boolean;
  canChangeRoomSettings?: boolean;
  canEditRoomBanner?: boolean;
  canManageRooms?: boolean;
  canCreateRooms?: boolean;
  canTakeMic?: boolean;
  canPullMic?: boolean;
  canMuteVoice?: boolean;
  canLockVoice?: boolean;
  canStartLive?: boolean;
  canWatchTogether?: boolean;
  canPullWatchTogether?: boolean;
  canWarn?: boolean;
  canMute?: boolean;
  canMuteText?: boolean;
  canKick?: boolean;
  canTempBan?: boolean;
  canBan?: boolean;
  canUnban?: boolean;
  canJail?: boolean;
  canUnjail?: boolean;
  canEditMemberProfile?: boolean;
  canEditMemberData?: boolean;
  canDeleteAvatar?: boolean;
  canEditLikes?: boolean;
  canEditPoints?: boolean;
  canAssignBanner?: boolean;
  canAssignBadge?: boolean;
  canManageRoyalEntry?: boolean;
  canUseAvatarFrame?: boolean;
  canUseMemberBg?: boolean;
  canManageMembershipCatalog?: boolean;
  canChangeMemberPassword?: boolean;
  canMoveUsers?: boolean;
  canChangeRoles?: boolean;
  canManagePermissions?: boolean;
  canManageRoles?: boolean;
  canDeleteAccounts?: boolean;
  canDeleteAccount?: boolean;
  canAccessControlPanel?: boolean;
  canFilter?: boolean;
  canManageFilterWords?: boolean;
  canRevealNicks?: boolean;
  canViewAuditLogs?: boolean;
  canClearAuditLogs?: boolean;
  canManageWaitingRoom?: boolean;
  canBroadcast?: boolean;
  canGhostLogin?: boolean;
  canManageShortcuts?: boolean;
  canChangeGlobalTheme?: boolean;
  canPostWall?: boolean;
  canDeleteWallPost?: boolean;
  canPrivateChat?: boolean;
  canPrivateCall?: boolean;
  [key: string]: boolean | undefined;
}

export interface GlobalAppearance {
  theme: string;
  fontFamily: string;
  fontWeight?: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  wallpaper: string;
  bubbleStyle: string;
  bannerUrl?: string;
  logoUrl?: string;
  appIconUrl?: string;
  memberBannerScale?: number;
  memberAvatarScale?: number;
  customThemes?: Array<{
    id: string;
    name: string;
    colors: Record<string, string>;
    createdBy?: string;
    createdAt: number;
  }>;
}

export interface GeneralWelcomeSettings {
  enabled: boolean;
  message: string;
  title: string;
}

export interface CustomCatalogFrame {
  id: string;
  name: string;
  imageUrl: string;
  animated?: boolean;
  createdBy: string;
  createdAt: number;
}

export interface CustomCatalogBg {
  id: string;
  name: string;
  imageUrl: string;
  aspectRatio?: number;
  createdBy: string;
  createdAt: number;
}

export interface MembershipDesignCatalog {
  customFrames: CustomCatalogFrame[];
  customBgs: CustomCatalogBg[];
  deletedPresetFrameIds: string[];
  deletedPresetBgIds: string[];
}

export interface ServerSecuritySettings {
  emergencyLockdown: boolean;
  guestsAllowed: boolean;
  blockExternalLinks: boolean;
  floodControlRate: number;
  marqueeTicker: string;
  autoIpBanEnabled: boolean;
  autoIpBanThreshold: number;
  autoIpBanWindowMinutes: number;
  autoIpBanDurationMinutes: number;
  geoRestrictionEnabled: boolean;
  geoRestrictionMode: 'blacklist' | 'whitelist';
  geoRestrictedCountries: string[];
  geoBlockedCustomMessage: string;
  offlineGraceSeconds?: number;
  micGraceSeconds?: number;
  awayDelaySeconds?: number;
  reconnectBannerDelaySeconds?: number;
  likeCooldownSeconds?: number;
  waitingRoomMode?: 'off' | 'guests_only' | 'suspicious_only' | 'all_new';
  waitingRoomWelcomeMessage?: string;
  waitingRoomAutoApproveSeconds?: number;
}

export interface StaffMemo {
  id: string;
  author: string;
  role: string;
  text: string;
  priority: 'low' | 'normal' | 'urgent';
  timestamp: number;
  timeFormatted: string;
}

export interface ProfileVisitorRecord {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  flag?: string;
  visitCount: number;
  lastVisitTime: number;
}

export interface RoomLiveBroadcast {
  broadcasterId: string;
  broadcasterUsername: string;
  broadcasterDisplayName?: string;
  broadcasterAvatar?: string;
  broadcasterFlag?: string;
  room: string;
  title: string;
  startedAt: number;
  viewers: string[];
  audioFallbackViewers?: string[];
  videoFallbackViewers?: string[];
}

export interface ActivePrivateCallSession {
  callId: string;
  callerSocketId: string;
  callerUsername: string;
  calleeSocketId: string;
  calleeUsername: string;
  callType: 'audio' | 'video';
  accepted: boolean;
  createdAt: number;
  acceptedAt?: number;
  ringTimer?: ReturnType<typeof setTimeout>;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

export interface RegisteredMemberInfo {
  password: string;
  originalUsername?: string;
  registeredAt?: number;
  displayName?: string;
  role: UserRole;
  flag: string;
  flagNumber?: number;
  flagNumbersByFlag?: Record<string, number>;
  statusQuote: string;
  avatarUrl?: string;
  avatarFrame?: string;
  likes: number;
  points: number;
  honorBadge?: string;
  ipAddress?: string;
  ipHistory?: string[];
  deviceInfo?: string;
  deviceHistory?: string[];
  deviceFingerprint?: string;
  fingerprintHistory?: string[];
  nameColor?: string;
  textColor?: string;
  statusColor?: string;
  nameGradient?: string;
  profileBg?: string;
  memberBg?: string;
  memberBgAspect?: number;
  theme?: string;
  fontFamily?: string;
  fontWeight?: string;
  wallpaper?: string;
  bubbleStyle?: string;
  fontSize?: string;
  uiScalePercent?: number;
  nameBannerUrl?: string;
  giftBadges?: string[];
  isPmDisabled?: boolean;
  isGhost?: boolean;
  isIncognito?: boolean;
  isJailed?: boolean;
  isBot?: boolean;
  royalEntryEnabled?: boolean;
  lastSeen?: number;
  visitors?: ProfileVisitorRecord[];
  engagement?: MemberEngagement;
  ignoredUsers?: string[];
  starredMessages?: Array<{ id: string; username: string; displayName?: string; text: string; time: string }>;
  friends?: string[];
  pmPinnedUsers?: string[];
  pmMutedUsers?: string[];
  pmArchivedUsers?: string[];
  tokenVersion?: number;
  pmPrivacyMode?: 'all' | 'friends' | 'none';
  hideTypingAndRead?: boolean;
  batterySaver?: boolean;
  entranceEffectEnabled?: boolean;
  liveGiftOverlayEnabled?: boolean;
  securityQuestion?: string;
  securityAnswerHash?: string;
  storyHighlights?: Array<{ id: string; title: string; mediaUrl: string; mediaType: 'image' | 'video'; savedAt: number }>;
  archivedStories?: Array<{ id: string; title: string; mediaUrl: string; mediaType: 'image' | 'video'; createdAt: number; archivedAt: number }>;
  bookmarkedWallPosts?: string[];
  tempPerks?: Array<{ id: string; type: string; value: string; expiresAt: number }>;
  dailyStreak?: number;
  lastDailyRewardDate?: string;
  pendingWarnings?: Array<{ id: string; from: string; text: string; createdAt: number }>;
  pendingWarningReplies?: Array<{ id: string; from: string; avatarUrl?: string; flag?: string; replyText: string; time: string; createdAt: number }>;
}

export interface FilterAlert {
  id: string;
  username: string;
  avatarUrl?: string;
  flag?: string;
  room: string;
  targetUser?: string;
  contextType?: 'room' | 'pm' | 'wall_post' | 'wall_comment';
  matchedWords: string[];
  fullMessage: string;
  timestamp: number;
  time: string;
}

export type PendingSocketWarningItem = {
  id: string;
  from: string;
  text: string;
  createdAt: number;
};
