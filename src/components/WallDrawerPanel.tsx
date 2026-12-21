import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { SafeAvatarImg } from './SafeAvatarImg';
import type { Socket } from 'socket.io-client';
import { subscribeWallUploadProgress, getWallUploadProgressSnapshot } from '../utils/transientUiStore';
import {
  Bell,
  X,
  Edit3,
  Trash2,
  Play,
  Music,
  Download,
  Heart,
  Bookmark,
  RotateCw,
  Image as ImageIcon,
  Mic,
  Smile,
  Search,
  AlertCircle
} from 'lucide-react';
import type { User, StoryItem, WallPost } from '../types/chat';
import type { ThemeFullStyle } from '../constants/themeStyles';
import {
  VINTAGE_STICKERS,
  getAutoContrastMessageTextColor,
  resolveNameGradientCss,
  resolveReadableNameColor
} from '../constants/themeStyles';
import type { ChatShortcut } from '../utils/chatShortcuts';
import { expandClientShortcuts, findMatchingShortcut } from '../utils/chatShortcuts';
import type { EmblemsConfig } from '../utils/emblemsSystem';
import {
  isVideoMediaUrl,
  isAudioMediaUrl,
  normalizePlayableVideoUrl,
  normalizePlayableAudioUrl,
  CANONICAL_AVATAR_MAX_WIDTH,
  optimizeCloudinaryImageUrl,
  resolveCanonicalAvatarMaxWidth,
  resolveCanonicalBannerMaxWidth,
  getCloudinaryFullImageUrl,
  getCloudinaryBlurredPreviewUrl,
  getCloudinaryVideoThumbnailUrl,
  toSafeHttpOrRelativeUrl
} from '../utils/mediaUrl';
import { renderFormattedMessageText } from '../utils/messageFormatting';
import {
  extractYouTubeVideoId,
  getYouTubeThumbnailUrl,
  getYouTubeWatchUrl,
  cleanYouTubeUrlFromText,
  type YouTubeVideoInfo
} from '../utils/youtube';
import { getUploadDestinationLabel } from '../utils/connectionKeepAlive';
import { mediaSessionManager } from '../utils/mediaSessionManager';
import { WallVideoPreview } from './WallVideoPreview';
import { ResilientMediaImage } from './ResilientMediaImage';
import { VirtualizedSimpleList } from './VirtualizedListWrappers';
import { VoiceRecorder } from './VoiceNoteModule';
import { useEscapeKey } from '../utils/useEscapeKey';

const CustomEmojiPickerPopover = lazy(() =>
  import('./CustomEmojiPickerPopover').then((m) => ({ default: m.CustomEmojiPickerPopover }))
);

export interface WallActivityNotification {
  id: string;
  type: 'like' | 'comment';
  postId: string;
  actorUsername: string;
  actorDisplayName: string;
  actorAvatar?: string;
  snippet?: string;
  timestamp: number;
  read?: boolean;
}

export interface FloatingMediaInfo {
  url: string;
  title: string;
  currentTime?: number;
  type?: 'video' | 'youtube' | 'audio';
  youtubeId?: string;
  author?: string;
  postId?: string;
}

export interface ActiveMediaViewerInfo {
  url: string;
  type: 'image' | 'video';
  title?: string;
  initialTime?: number;
  postId?: string;
}

export interface WallDrawerPanelProps {
  curTheme: ThemeFullStyle;
  isLightTheme: boolean;
  currentUser: User;
  socket: Socket | null;
  falconIcon: string;
  bannersReady: boolean;
  isWeakNetwork?: boolean;
  batterySaver: boolean;
  shortcuts: ChatShortcut[];
  emblemsConfig: EmblemsConfig;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  showWallNotifsPopover: boolean;
  setShowWallNotifsPopover: React.Dispatch<React.SetStateAction<boolean>>;
  wallActivityNotifications: WallActivityNotification[];
  setWallActivityNotifications: React.Dispatch<React.SetStateAction<WallActivityNotification[]>>;
  onClose: () => void;
  storyFileInputRef: React.RefObject<HTMLInputElement | null>;
  handleStoryFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  storiesList: StoryItem[];
  setActiveStoryViewer: (story: StoryItem | null) => void;
  wallTab: 'posts' | 'quick';
  setWallTab: (tab: 'posts' | 'quick') => void;
  wallPosts: WallPost[];
  wallFilter: 'all' | 'media' | 'following' | 'saved';
  setWallFilter: (f: 'all' | 'media' | 'following' | 'saved') => void;
  wallTagFilter: string;
  setWallTagFilter: (tag: string) => void;
  bookmarkedWallIds: string[];
  isUserFriend: (username?: string) => boolean;
  getUserDisplayName: (username?: string, fallbackDisplay?: string) => string;
  getUserBanner: (username?: string, explicitBannerUrl?: string) => string | undefined;
  getUserAvatar?: (username?: string, fallbackUrl?: string) => string;
  getUserStyle?: (username?: string) => { nameColor?: string; textColor?: string; nameGradient?: string } | undefined;
  memberBannerScale?: number;
  memberAvatarScale?: number;
  openUserProfileByName: (username: string) => void;
  formatWallTime: (timestamp?: number, fallbackTime?: string, id?: string) => string;
  formatMediaClock: (secs?: number) => string;
  editingWallPostId: string | null;
  setEditingWallPostId: (id: string | null) => void;
  editingWallPostText: string;
  setEditingWallPostText: (text: string) => void;
  handleDeleteWallPost: (postId: string) => void;
  handleSaveEditWallPost: (postId: string, newText: string) => void;
  floatingVideo: FloatingMediaInfo | null;
  setFloatingVideo: React.Dispatch<React.SetStateAction<FloatingMediaInfo | null>>;
  setIsFloatingVideoMinimized: (minimized: boolean) => void;
  handleStopFloatingVideo: () => void;
  handleStartFloatingVideo: (v: FloatingMediaInfo) => void;
  setPlayingYouTubePostId: (postId: string | null) => void;
  floatingAudioRef: React.RefObject<HTMLAudioElement | null>;
  floatingVideoRef: React.RefObject<HTMLVideoElement | null>;
  setActiveMediaViewer: (viewer: ActiveMediaViewerInfo | null) => void;
  handleDownloadMedia: (url: string, filename?: string) => void;
  brokenWallMediaIds: Record<string, boolean>;
  setBrokenWallMediaIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  expandedCommentsPostId: string | null;
  setExpandedCommentsPostId: (id: string | null) => void;
  handleDeleteWallComment: (postId: string, commentId: string) => void;
  wallCommentInput: string;
  setWallCommentInput: React.Dispatch<React.SetStateAction<string>>;
  showWallCommentEmojiPicker: boolean;
  setShowWallCommentEmojiPicker: React.Dispatch<React.SetStateAction<boolean>>;
  wallCommentInputRef: React.RefObject<HTMLTextAreaElement | null>;
  handleAddWallComment: (postId: string, text: string) => void;
  hasMoreWallPosts: boolean;
  loadingMoreWallPosts: boolean;
  setLoadingMoreWallPosts: (loading: boolean) => void;
  wallLoadMoreSentinelRef: React.RefObject<HTMLDivElement | null>;
  isWallUploading: boolean;
  setIsWallUploading: (v: boolean) => void;
  wallUploadProgress?: number | null;
  setWallUploadProgress: (v: number | null) => void;
  wallUploadAbortRef: React.MutableRefObject<AbortController | null>;
  wallTextInput: string;
  setWallTextInput: React.Dispatch<React.SetStateAction<string>>;
  isWallRecordingVoice: boolean;
  setIsWallRecordingVoice: React.Dispatch<React.SetStateAction<boolean>>;
  sendWallPostResilient: (opts: {
    text?: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video' | 'audio';
    audioDuration?: number;
    category: 'posts' | 'quick';
    youtubeVideo?: YouTubeVideoInfo;
    shortcutsExpanded?: boolean;
  }) => void;
  handleWallMediaUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  showWallEmojiPicker: boolean;
  setShowWallEmojiPicker: React.Dispatch<React.SetStateAction<boolean>>;
  wallInputRef: React.RefObject<HTMLTextAreaElement | null>;
  handleSendWallPost: () => void;
  showYouTubeSearchModal: boolean;
  setShowYouTubeSearchModal: (v: boolean) => void;
  ytSearchQuery: string;
  setYtSearchQuery: (q: string) => void;
  ytSearchResults: YouTubeVideoInfo[];
  isYtSearching: boolean;
  ytSearchError: string | null;
  setYtSearchError: (err: string | null) => void;
  handleSearchYouTube: (queryToSearch?: string) => void;
  handlePostYouTubeVideo: (video: YouTubeVideoInfo) => void;
  canDeleteWallPost?: boolean;
  canEditAnyWallPost?: boolean;
}

export interface WallPostCardProps {
  post: WallPost;
  curTheme: ThemeFullStyle;
  isLightTheme: boolean;
  currentUsername?: string;
  currentUserRole?: string;
  canDeleteWallPost: boolean;
  canEditAnyWallPost: boolean;
  falconIcon: string;
  bannersReady: boolean;
  batterySaver: boolean;
  shortcuts: ChatShortcut[];
  emblemsConfig: EmblemsConfig;
  wallAvatarMaxWidth: number;
  wallAvatarQuality: 'low' | 'good';
  wallBannerMaxWidth: number;
  wallBannerQuality: 'low' | 'good';
  isEditing: boolean;
  editingText: string;
  isCommentsExpanded: boolean;
  commentInput: string;
  showCommentEmojiPicker: boolean;
  isBookmarked: boolean;
  isBrokenMedia: boolean;
  activeFloatingType: 'video' | 'youtube' | 'audio' | null;
  wallCommentInputRef: React.RefObject<HTMLTextAreaElement | null>;
  floatingAudioRef: React.RefObject<HTMLAudioElement | null>;
  floatingVideoRef: React.RefObject<HTMLVideoElement | null>;
  getUserDisplayName: (username?: string, fallbackDisplay?: string) => string;
  getUserBanner: (username?: string, explicitBannerUrl?: string) => string | undefined;
  getUserAvatar?: (username?: string, fallbackUrl?: string) => string;
  getUserStyle?: (username?: string) => { nameColor?: string; textColor?: string; nameGradient?: string } | undefined;
  formatWallTime: (timestamp?: number, fallbackTime?: string, id?: string) => string;
  formatMediaClock: (secs?: number) => string;
  onOpenUserProfile: (username: string) => void;
  onClickHashtag: (tag: string) => void;
  onToggleEdit: (post: WallPost) => void;
  onChangeEditingText: (val: string) => void;
  onSaveEdit: (postId: string, newText: string) => void;
  onCancelEdit: () => void;
  onDeletePost: (postId: string) => void;
  onToggleLike: (postId: string, hasLiked: boolean) => void;
  onToggleBookmark: (postId: string) => void;
  onToggleComments: (postId: string) => void;
  onDeleteComment: (postId: string, commentId: string) => void;
  onChangeCommentInput: (val: string) => void;
  onAddComment: (postId: string, text: string) => void;
  onToggleCommentEmojiPicker: () => void;
  onInsertCommentCustomEmoji: (shortcut: string) => void;
  onInsertCommentVintage: (emojiChar: string) => void;
  onCloseCommentEmojiPicker: () => void;
  onStartFloating: (v: FloatingMediaInfo) => void;
  onStopFloating: () => void;
  onShowFloatingPlayer: () => void;
  onClearFloating: () => void;
  onPlayingYouTube: (postId: string) => void;
  onOpenMediaViewer: (viewer: ActiveMediaViewerInfo) => void;
  onDownloadMedia: (url: string, filename?: string) => void;
  onMarkBrokenMedia: (postId: string) => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const WallPostCard: React.FC<WallPostCardProps> = React.memo(
  ({
    post,
    curTheme,
    isLightTheme,
    currentUsername,
    currentUserRole,
    canDeleteWallPost,
    canEditAnyWallPost,
    falconIcon,
    bannersReady,
    batterySaver: _batterySaver,
    shortcuts,
    emblemsConfig,
    wallAvatarMaxWidth,
    wallAvatarQuality,
    wallBannerMaxWidth,
    wallBannerQuality,
    isEditing,
    editingText,
    isCommentsExpanded,
    commentInput,
    showCommentEmojiPicker,
    isBookmarked,
    isBrokenMedia,
    activeFloatingType,
    wallCommentInputRef,
    floatingAudioRef,
    floatingVideoRef,
    getUserDisplayName,
    getUserBanner,
    getUserAvatar,
    getUserStyle,
    formatWallTime,
    formatMediaClock,
    onOpenUserProfile,
    onClickHashtag,
    onToggleEdit,
    onChangeEditingText,
    onSaveEdit,
    onCancelEdit,
    onDeletePost,
    onToggleLike,
    onToggleBookmark,
    onToggleComments,
    onDeleteComment,
    onChangeCommentInput,
    onAddComment,
    onToggleCommentEmojiPicker,
    onInsertCommentCustomEmoji,
    onInsertCommentVintage,
    onCloseCommentEmojiPicker,
    onStartFloating,
    onStopFloating,
    onShowFloatingPlayer,
    onClearFloating,
    onPlayingYouTube,
    onOpenMediaViewer,
    onDownloadMedia,
    onMarkBrokenMedia: _onMarkBrokenMedia,
    onShowToast
  }) => {
    const isPostAudio = isAudioMediaUrl(post.mediaUrl, post.mediaType);
    const isPostVideo = !isPostAudio && isVideoMediaUrl(post.mediaUrl, post.mediaType);
    const playablePostMediaUrl = isPostAudio
      ? normalizePlayableAudioUrl(post.mediaUrl)
      : isPostVideo
      ? normalizePlayableVideoUrl(post.mediaUrl)
      : post.mediaUrl || '';
    const resolvedPostAvatar = getUserAvatar ? getUserAvatar(post.username, post.avatarUrl) : post.avatarUrl;
    const isAuthor = Boolean(currentUsername && post.username.toLowerCase() === currentUsername.toLowerCase());
    const isHassan = (currentUserRole || '').trim().toLowerCase() === 'hassan';
    const canEditPost = isAuthor || canEditAnyWallPost || isHassan;
    const canDelPost = isAuthor || canDeleteWallPost || isHassan;
    const hasLiked = Boolean(
      currentUsername && post.likedUsers && post.likedUsers.includes(currentUsername.toLowerCase())
    );

    return (
      <div className={`p-1.5 ${curTheme.cardBg} border ${curTheme.cardBorder} rounded-lg shadow-xs text-right`}>
        <div className="flex items-center justify-between flex-wrap gap-1.5 mb-0.5">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0 max-w-full">
            <SafeAvatarImg
              src={
                optimizeCloudinaryImageUrl(resolvedPostAvatar, {
                  maxWidth: wallAvatarMaxWidth,
                  isAvatar: true,
                  quality: wallAvatarQuality
                }) ||
                resolvedPostAvatar ||
                falconIcon
              }
              alt={post.username}
              loading="eager"
              decoding="sync"
              onClick={() => onOpenUserProfile(post.username)}
              className={`chat-member-avatar-wall rounded-full object-cover border cursor-pointer hover:opacity-80 shrink-0 ${
                isLightTheme ? 'border-slate-300' : 'border-slate-600'
              }`}
            />
            {(() => {
              const bannerUrl = bannersReady ? getUserBanner(post.username, post.nameBannerUrl) : undefined;
              if (bannerUrl) {
                return (
                  <img
                    src={optimizeCloudinaryImageUrl(bannerUrl, { maxWidth: wallBannerMaxWidth, quality: wallBannerQuality }) || bannerUrl}
                    alt={post.username}
                    title={post.username}
                    loading="eager"
                    decoding="sync"
                    onClick={() => onOpenUserProfile(post.username)}
                    className="chat-member-banner-wall object-contain rounded inline-block cursor-pointer hover:opacity-90"
                  />
                );
              }
              const resolvedAuthorStyle = getUserStyle ? getUserStyle(post.username) : undefined;
              const resolvedPostNameGradient = resolveNameGradientCss(resolvedAuthorStyle?.nameGradient ?? post.nameGradient);
              const resolvedPostNameColor = resolveReadableNameColor(resolvedAuthorStyle?.nameColor ?? post.nameColor, isLightTheme);
              return (
                <span
                  onClick={() => onOpenUserProfile(post.username)}
                  style={
                    resolvedPostNameGradient
                      ? {
                          backgroundImage: resolvedPostNameGradient,
                          WebkitBackgroundClip: 'text',
                          color: 'transparent'
                        }
                      : resolvedPostNameColor
                      ? { color: resolvedPostNameColor }
                      : undefined
                  }
                  className={`font-bold text-xs cursor-pointer hover:underline truncate ${
                    isLightTheme ? 'text-slate-900' : 'text-slate-100'
                  }`}
                >
                  {getUserDisplayName(post.username, post.displayName)}
                </span>
              );
            })()}
          </div>
          <div className="flex items-center gap-1 shrink-0 mr-auto">
            <span
              className="text-[10px] text-slate-400 font-mono tabular-nums whitespace-nowrap leading-none"
              title={post.timestamp ? new Date(post.timestamp).toLocaleString('ar-EG') : undefined}
            >
              {formatWallTime(post.timestamp, post.time, post.id)}
            </span>
            {Boolean(currentUsername) && (canEditPost || canDelPost) && (
              <div className="flex items-center gap-1.5">
                {canEditPost && (
                  <button
                    type="button"
                    onClick={() => onToggleEdit(post)}
                    className="text-slate-400 hover:text-blue-400 p-0.5 transition-colors cursor-pointer"
                    title="تعديل المنشور ✏️"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-blue-500" />
                  </button>
                )}
                {canDelPost && (
                  <button
                    type="button"
                    onClick={() => onDeletePost(post.id)}
                    className="text-slate-400 hover:text-rose-500 p-0.5 transition-colors cursor-pointer"
                    title="حذف المنشور 🗑️"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {isEditing ? (
          <div
            className={`my-2 p-2 border border-blue-400 rounded-xl space-y-2 ${
              isLightTheme ? 'bg-slate-50' : 'bg-slate-900/70'
            }`}
          >
            <textarea
              rows={3}
              value={editingText}
              onChange={(e) => onChangeEditingText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCancelEdit();
                }
              }}
              className={`w-full p-2 text-xs border rounded-lg outline-none focus:border-blue-500 resize-none font-medium ${
                curTheme.fieldBg || (isLightTheme ? 'bg-white' : 'bg-slate-950')
              } ${curTheme.fieldText || (isLightTheme ? 'text-slate-900' : 'text-slate-100')} ${
                curTheme.fieldBorder || (isLightTheme ? 'border-slate-300' : 'border-slate-700')
              }`}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => onSaveEdit(post.id, editingText)}
                className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                حفظ التعديل
              </button>
              <button
                type="button"
                onClick={onCancelEdit}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  isLightTheme ? 'bg-slate-200 hover:bg-slate-300 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                إلغاء
              </button>
            </div>
          </div>
        ) : (
          (() => {
            const resolvedAuthorStyle = getUserStyle ? getUserStyle(post.username) : undefined;
            const rawPostTextColor = resolvedAuthorStyle?.textColor ?? post.textColor;
            const safePostTextColor = rawPostTextColor
              ? getAutoContrastMessageTextColor({
                  textColor: rawPostTextColor,
                  isMe: false,
                  isNight: !isLightTheme,
                  curTheme
                })
              : undefined;
            return (
              <div
                className={`text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] break-words select-text ${
                  isLightTheme ? 'text-slate-800' : 'text-slate-100'
                }`}
                style={safePostTextColor ? { color: safePostTextColor } : undefined}
                dir="auto"
              >
                {renderFormattedMessageText(
                  post.youtubeVideo || extractYouTubeVideoId(post.text)
                    ? cleanYouTubeUrlFromText(post.text) || post.youtubeVideo?.title || ''
                    : post.text,
                  undefined,
                  undefined,
                  {
                    onClickHashtag,
                    onClickMention: onOpenUserProfile
                  }
                )}
                {post.isEdited && (
                  <span
                    className={`text-[10px] px-1 py-0.5 rounded font-bold mr-1.5 select-none ${
                      isLightTheme
                        ? 'text-blue-600 bg-blue-50'
                        : 'text-blue-300 bg-blue-950/60 border border-blue-500/30'
                    }`}
                  >
                    (معدل ✏️)
                  </span>
                )}
              </div>
            );
          })()
        )}

        {/* YouTube Video Player / Embed or Interactive Card */}
        {(() => {
          const ytId = post.youtubeVideo?.id || extractYouTubeVideoId(post.text);
          if (!ytId) return null;
          const ytData: YouTubeVideoInfo = post.youtubeVideo || {
            id: ytId,
            title: 'فيديو يوتيوب',
            thumbnail: getYouTubeThumbnailUrl(ytId),
            url: getYouTubeWatchUrl(ytId)
          };
          const isCurrentActive = activeFloatingType === 'youtube';

          return (
            <div className="mt-1.5 rounded-lg overflow-hidden border border-red-500/40 bg-slate-950 shadow-sm text-right">
              {isCurrentActive ? (
                <div className="p-2 bg-gradient-to-r from-red-950 via-slate-900 to-red-950 border border-red-500/50 rounded-lg flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-amber-300 truncate">{ytData.title}</div>
                      <div className="text-[9.5px] text-emerald-300/90">يعمل في المشغل العائم 🎬</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={onShowFloatingPlayer}
                      className="px-1.5 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-bold cursor-pointer"
                      title="إظهار المشغل العائم"
                    >
                      المشغل
                    </button>
                    <a
                      href={getYouTubeWatchUrl(ytId)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-1.5 py-0.5 bg-slate-700 hover:bg-slate-600 text-white rounded text-[10px] font-bold"
                      title="فتح الفيديو في يوتيوب مباشرة في حال كان التضمين محجوباً"
                    >
                      يوتيوب ↗
                    </a>
                    <button
                      type="button"
                      onClick={onStopFloating}
                      className="px-1.5 py-0.5 bg-red-600 hover:bg-red-700 text-white rounded text-[10px] font-bold cursor-pointer"
                      title="إيقاف المشغل يدوياً"
                    >
                      إيقاف ✕
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => {
                    onPlayingYouTube(post.id);
                    onStartFloating({
                      url: ytData.url || getYouTubeWatchUrl(ytId),
                      title: ytData.title || 'فيديو يوتيوب',
                      type: 'youtube',
                      youtubeId: ytId,
                      author: post.username,
                      postId: post.id
                    });
                    onShowToast('تم تشغيل فيديو يوتيوب 🎬 - سيبقى شغالاً حتى عند إغلاق الحائط حتى توقفه يدوياً', 'info');
                  }}
                  className="relative group cursor-pointer overflow-hidden"
                  title="انقر لتشغيل الفيديو فوراً (يستمر بالعمل حتى بعد إغلاق الحائط) ▶"
                >
                  <div className="relative h-32 sm:h-36 w-full bg-slate-900 flex items-center justify-center overflow-hidden">
                    <img
                      src={ytData.thumbnail || getYouTubeThumbnailUrl(ytId)}
                      alt={ytData.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                      decoding="async"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/35 group-hover:from-black/70 transition-colors flex items-center justify-center">
                      <div className="w-10 h-10 rounded-full bg-red-600/90 group-hover:bg-red-600 flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-[background-color,transform] duration-200 border border-white/50">
                        <Play className="w-5 h-5 fill-white ml-0.5" />
                      </div>
                    </div>
                    <div className="absolute top-1.5 right-1.5 bg-red-600/95 text-white font-bold text-[9.5px] px-1.5 py-0.5 rounded flex items-center gap-1 shadow-xs">
                      <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 24 24">
                        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                      </svg>
                      <span>YouTube</span>
                    </div>
                    {ytData.duration && (
                      <div className="absolute bottom-1.5 left-1.5 bg-black/85 text-white text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded border border-white/20">
                        {ytData.duration}
                      </div>
                    )}
                  </div>
                  <div className="p-1.5 bg-slate-900 border-t border-slate-800 text-white">
                    <div className="font-bold text-[11px] line-clamp-1 text-slate-100 group-hover:text-red-400 transition-colors">
                      {ytData.title}
                    </div>
                    <div className="flex items-center justify-between mt-0.5 text-[10px] text-slate-400">
                      <span className="truncate max-w-[150px] sm:max-w-[200px]">{ytData.channelTitle || 'قناة يوتيوب'}</span>
                      <span className="text-red-400 font-bold flex items-center gap-0.5 shrink-0">
                        <span>تشغيل ▶</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Media in Wall Post */}
        {post.mediaUrl &&
          (isPostAudio ? (
            <div className="mt-1.5 rounded-lg overflow-hidden border border-emerald-500/40 bg-slate-950 shadow-sm text-right">
              {activeFloatingType === 'audio' ? (
                <div className="p-2 bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 border border-emerald-500/50 rounded-lg flex items-center justify-between text-[11px] gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    <span className="font-bold text-emerald-300 truncate">يعمل في المشغل المستمر 🎧</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={onShowFloatingPlayer}
                      className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      المشغل
                    </button>
                    <button
                      type="button"
                      onClick={onStopFloating}
                      className="px-1.5 py-0.5 bg-red-600 hover:bg-red-700 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      إيقاف ✕
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => {
                    onStartFloating({
                      url: playablePostMediaUrl,
                      title: `صوت @${post.username}`,
                      type: 'audio',
                      author: post.username,
                      postId: post.id
                    });
                    onShowToast('تم تشغيل المقطع الصوتي 🎧 - سيستمر بالعمل حتى عند قفل الشاشة حتى توقفه يدوياً', 'info');
                  }}
                  className="p-2 bg-gradient-to-r from-slate-900 via-emerald-950/60 to-slate-900 hover:from-slate-800 cursor-pointer flex items-center justify-between gap-2 group transition-colors"
                  title="انقر لتشغيل الصوت في المشغل المستمر بالخلفية ▶"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-emerald-500 group-hover:bg-emerald-400 text-slate-950 flex items-center justify-center shadow shrink-0 transition-colors">
                      <Play className="w-4 h-4 fill-slate-950 ml-0.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1">
                        <Music className="w-3 h-3 shrink-0" />
                        <span className="truncate">مقطع صوتي • تشغيل بالخلفية</span>
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        {post.audioDuration
                          ? `المدة: ${formatMediaClock(post.audioDuration)} • اضغط للتشغيل`
                          : 'اضغط للتشغيل في الخلفية'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadMedia(playablePostMediaUrl, `wall-audio-${post.id}.mp3`);
                    }}
                    className="px-1.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[10px] font-bold shrink-0 cursor-pointer"
                    title="تحميل المقطع الصوتي"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          ) : isPostVideo ? (
            <div className="mt-1.5 rounded-lg overflow-hidden border border-amber-500/40 bg-slate-950 shadow-sm text-right">
              {activeFloatingType === 'video' ? (
                <div className="p-2.5 bg-gradient-to-r from-amber-950 via-slate-900 to-amber-950 border border-amber-500/50 rounded-xl flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                    <span className="font-bold text-amber-300">
                      الفيديو يعمل حالياً في المشغل المستمر 🎥 (مستمر بالعمل خارج الحائط)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const currTime = floatingAudioRef.current?.currentTime || floatingVideoRef.current?.currentTime || 0;
                        mediaSessionManager.deactivateMedia(`floating-${post.id}`);
                        if (floatingAudioRef.current) {
                          floatingAudioRef.current.pause();
                          floatingAudioRef.current.src = '';
                        }
                        if (floatingVideoRef.current) {
                          floatingVideoRef.current.pause();
                        }
                        onOpenMediaViewer({
                          url: playablePostMediaUrl,
                          type: 'video',
                          title: `فيديو @${post.username}`,
                          initialTime: currTime,
                          postId: post.id
                        });
                        onClearFloating();
                      }}
                      className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-bold cursor-pointer"
                      title="تكبير المشغل"
                    >
                      تكبير ⛶
                    </button>
                    <button
                      type="button"
                      onClick={onStopFloating}
                      className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[10px] font-bold cursor-pointer"
                      title="إيقاف المشغل يدوياً"
                    >
                      إيقاف ✕
                    </button>
                  </div>
                </div>
              ) : isBrokenMedia ? (
                <div className="p-3 text-center space-y-1.5 text-xs text-rose-300 bg-slate-900/90">
                  <div>⚠️ تعذر عرض الفيديو (قد يكون الملف منتهياً أو بصيغة غير مدعومة).</div>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenMediaViewer({
                          url: playablePostMediaUrl,
                          type: 'video',
                          title: `فيديو @${post.username}`,
                          postId: post.id
                        });
                      }}
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      محاولة الفتح في المشغل
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadMedia(playablePostMediaUrl, `wall-video-${post.id}.mp4`)}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      تحميل ⬇️
                    </button>
                  </div>
                </div>
              ) : (
                <WallVideoPreview
                  poster={getCloudinaryVideoThumbnailUrl(post.mediaUrl) || undefined}
                  authorUsername={post.username}
                  onOpenViewer={() => {
                    onOpenMediaViewer({
                      url: playablePostMediaUrl,
                      type: 'video',
                      title: `فيديو @${post.username}`,
                      postId: post.id
                    });
                  }}
                  onStartFloating={() => {
                    onStartFloating({
                      url: playablePostMediaUrl,
                      title: `فيديو @${post.username}`,
                      type: 'video',
                      author: post.username,
                      postId: post.id
                    });
                    onShowToast('تم نقل الفيديو للمشغل المستمر 🎬', 'info');
                  }}
                />
              )}
            </div>
          ) : (
            (() => {
              const wallImgSrc = (getCloudinaryBlurredPreviewUrl(post.mediaUrl) || post.mediaUrl || '').trim();
              if (!wallImgSrc) return null;
              return (
                <div
                  onClick={() =>
                    onOpenMediaViewer({
                      url: getCloudinaryFullImageUrl(post.mediaUrl!) || post.mediaUrl!,
                      type: 'image',
                      title: `صورة من @${post.username}`
                    })
                  }
                  className={`mt-1.5 relative group cursor-pointer rounded-lg overflow-hidden border bg-slate-900 ${
                    isLightTheme ? 'border-slate-200' : 'border-slate-700'
                  }`}
                  title="انقر لعرض الصورة بالدقة الكاملة وتحميلها"
                >
                  <ResilientMediaImage
                    src={wallImgSrc}
                    rawOriginalUrl={post.mediaUrl}
                    fallbackUrls={
                      post.mediaUrl
                        ? [optimizeCloudinaryImageUrl(post.mediaUrl, { maxWidth: 260, quality: 'low' }), post.mediaUrl]
                        : undefined
                    }
                    alt="post media"
                    loading="lazy"
                    decoding="async"
                    compactFallback
                    fallbackLabel="تعذر تحميل صورة المنشور"
                    className="max-h-40 w-full object-cover blur-[2px] scale-[1.02] group-hover:scale-[1.03] transition-transform"
                  />
                  <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/75 text-white text-[9.5px] font-bold pointer-events-none">
                    اضغط للعرض بالدقة الكاملة 🔍
                  </div>
                </div>
              );
            })()
          ))}

        {/* Actions (Like, Comment, Bookmark) */}
        <div
          className={`mt-1 pt-1 border-t ${curTheme.cardBorder} flex items-center justify-between text-[11px] ${
            isLightTheme ? 'text-slate-600' : 'text-slate-300'
          }`}
        >
          <button
            type="button"
            onClick={() => onToggleLike(post.id, hasLiked)}
            className={`flex items-center gap-1 transition-colors cursor-pointer font-bold ${
              hasLiked
                ? isLightTheme
                  ? 'text-rose-600'
                  : 'text-rose-400'
                : isLightTheme
                ? 'text-slate-600 hover:text-rose-500'
                : 'text-slate-300 hover:text-rose-400'
            }`}
            title={hasLiked ? 'أعجبك هذا المنشور مسبقاً' : 'إعجاب بالمنشور (مرة واحدة)'}
          >
            <Heart className={`w-3.5 h-3.5 ${hasLiked ? 'fill-rose-500 text-rose-500' : 'text-rose-500'}`} />
            <span className="tabular-nums">{post.likes}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleComments(post.id)}
            className={`flex items-center gap-1 cursor-pointer font-bold text-[11px] ${
              isLightTheme ? 'text-indigo-600 hover:text-indigo-800' : 'text-indigo-300 hover:text-indigo-200'
            }`}
            title="عرض التعليقات وإضافة تعليق"
          >
            <span>💬 {post.commentsCount || (post.comments ? post.comments.length : 0)} تعليق</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleBookmark(post.id)}
            className={`flex items-center gap-1 cursor-pointer font-bold text-[11px] mr-auto transition-colors ${
              isBookmarked
                ? isLightTheme
                  ? 'text-amber-600 hover:text-amber-700'
                  : 'text-amber-400 hover:text-amber-300'
                : isLightTheme
                ? 'text-slate-500 hover:text-amber-600'
                : 'text-slate-400 hover:text-amber-300'
            }`}
            title={isBookmarked ? 'إزالة من المحفوظات' : 'حفظ المنشور في المفضلة'}
          >
            <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-amber-500 text-amber-500' : ''}`} />
            <span>{isBookmarked ? 'محفوظ' : 'حفظ'}</span>
          </button>
        </div>

        {/* Expandable Comments Section */}
        {isCommentsExpanded && (
          <div
            className={`mt-1 pt-1 border-t p-1.5 rounded-lg space-y-1 text-right ${
              isLightTheme ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <div className={`font-bold text-[10.5px] ${isLightTheme ? 'text-slate-800' : 'text-slate-200'}`}>
              التعليقات:
            </div>
            {post.comments && post.comments.length > 0 ? (
              <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                {post.comments.map((cm) => {
                  const resolvedCmAvatar = getUserAvatar ? getUserAvatar(cm.username, cm.avatarUrl) : (cm.avatarUrl || falconIcon);
                  return (
                    <div key={cm.id} className={`p-1.5 ${curTheme.cardBg} border ${curTheme.cardBorder} rounded-md text-[11px] shadow-2xs`}>
                      <div className="flex items-center justify-between flex-wrap gap-1.5 text-[10px] text-slate-400 mb-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0 max-w-full">
                          {resolvedCmAvatar && (
                            <img
                              src={
                                optimizeCloudinaryImageUrl(resolvedCmAvatar, {
                                  maxWidth: wallAvatarMaxWidth,
                                  isAvatar: true,
                                  quality: wallAvatarQuality
                                }) || resolvedCmAvatar
                              }
                              alt={cm.username}
                              loading="eager"
                              decoding="sync"
                              onClick={() => onOpenUserProfile(cm.username)}
                              className={`chat-member-avatar-pm rounded-full object-cover border cursor-pointer hover:opacity-85 shrink-0 ${
                                isLightTheme ? 'border-slate-300' : 'border-slate-600'
                              }`}
                            />
                          )}
                          {(() => {
                            const cmBanner = bannersReady ? getUserBanner(cm.username, cm.nameBannerUrl) : undefined;
                            if (cmBanner) {
                              return (
                                <img
                                  src={
                                    optimizeCloudinaryImageUrl(cmBanner, {
                                      maxWidth: wallBannerMaxWidth,
                                      quality: wallBannerQuality
                                    }) || cmBanner
                                  }
                                  alt={cm.username}
                                  title={cm.username}
                                  loading="eager"
                                  decoding="sync"
                                  onClick={() => onOpenUserProfile(cm.username)}
                                  className="chat-member-banner-wall object-contain rounded inline-block cursor-pointer hover:opacity-90"
                                />
                              );
                            }
                            const cmLiveStyle = getUserStyle ? getUserStyle(cm.username) : undefined;
                            const cmNameGradient = resolveNameGradientCss(cmLiveStyle?.nameGradient ?? cm.nameGradient);
                            const cmNameColor = resolveReadableNameColor(cmLiveStyle?.nameColor ?? cm.nameColor, isLightTheme);
                            return (
                              <span
                                onClick={() => onOpenUserProfile(cm.username)}
                                style={
                                  cmNameGradient
                                    ? {
                                        backgroundImage: cmNameGradient,
                                        WebkitBackgroundClip: 'text',
                                        color: 'transparent'
                                      }
                                    : cmNameColor
                                    ? { color: cmNameColor }
                                    : undefined
                                }
                                className={`font-bold cursor-pointer hover:underline truncate ${
                                  isLightTheme ? 'text-slate-900' : 'text-slate-100'
                                }`}
                              >
                                {getUserDisplayName(cm.username, cm.displayName)}
                              </span>
                            );
                          })()}
                          {currentUsername &&
                            (cm.username.toLowerCase() === currentUsername.toLowerCase() ||
                              isAuthor ||
                              canDeleteWallPost ||
                              isHassan) && (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(post.id, cm.id)}
                                className="text-slate-400 hover:text-rose-500 p-0.5 transition-colors cursor-pointer"
                                title="حذف هذا التعليق 🗑️"
                              >
                                <Trash2 className="w-3 h-3 text-rose-500" />
                              </button>
                            )}
                        </div>
                        <span
                          className="font-mono text-[9.5px] text-slate-400 tabular-nums shrink-0 whitespace-nowrap leading-none mr-auto"
                          title={cm.timestamp ? new Date(cm.timestamp).toLocaleString('ar-EG') : undefined}
                        >
                          {formatWallTime(cm.timestamp, cm.time, cm.id)}
                        </span>
                      </div>
                      {(() => {
                        const cmLiveStyle = getUserStyle ? getUserStyle(cm.username) : undefined;
                        const rawCmTextColor = cmLiveStyle?.textColor ?? cm.textColor;
                        const safeCmTextColor = rawCmTextColor
                          ? getAutoContrastMessageTextColor({
                              textColor: rawCmTextColor,
                              isMe: false,
                              isNight: !isLightTheme,
                              curTheme
                            })
                          : undefined;
                        return (
                          <div
                            className={`leading-snug [overflow-wrap:anywhere] break-words ${
                              isLightTheme ? 'text-slate-700' : 'text-slate-200'
                            }`}
                            style={safeCmTextColor ? { color: safeCmTextColor } : undefined}
                            dir="auto"
                          >
                            {renderFormattedMessageText(cm.text, undefined, undefined, {
                              onClickHashtag,
                              onClickMention: onOpenUserProfile
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[10px] text-slate-400 py-1 text-center">لا توجد تعليقات بعد .. كن أول من يعلق!</div>
            )}

            {/* Comment Shortcut Preview Indicator */}
            {(() => {
              const matched = findMatchingShortcut(commentInput, shortcuts);
              if (!matched) return null;
              return (
                <div
                  className={`px-2 py-0.5 text-[10px] rounded flex items-center justify-between mb-1 border ${
                    isLightTheme ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-amber-950/50 text-amber-200 border-amber-500/40'
                  }`}
                >
                  <span className="font-bold flex items-center gap-1">
                    <span>⚡ اختصار التعليق:</span>
                    <span className={`font-mono px-1 rounded ${isLightTheme ? 'bg-amber-200' : 'bg-amber-800/70 text-amber-100'}`}>
                      {matched.trigger}
                    </span>
                    <span>⬅️</span>
                    <span className="truncate max-w-[140px]">{matched.replacement}</span>
                  </span>
                </div>
              );
            })()}

            {/* Add Comment Input */}
            <div className="flex items-center gap-1 pt-0.5 relative">
              <div className="relative flex-shrink-0">
                <button
                  type="button"
                  onClick={onToggleCommentEmojiPicker}
                  className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                    showCommentEmojiPicker
                      ? 'bg-amber-500/20 text-amber-400 border-amber-400'
                      : isLightTheme
                      ? 'bg-white text-slate-500 hover:text-amber-600 border-slate-300 hover:bg-slate-100'
                      : 'bg-slate-900 text-slate-400 hover:text-amber-300 border-slate-700 hover:bg-slate-800'
                  }`}
                  title="إدراج فيس مخصص في التعليق 😊🎨"
                >
                  <Smile className="w-3.5 h-3.5 text-amber-500" />
                </button>

                {showCommentEmojiPicker && (
                  <Suspense fallback={null}>
                    <CustomEmojiPickerPopover
                      items={emblemsConfig.items}
                      vintageStickers={VINTAGE_STICKERS}
                      title="فيسات التعليقات المخصصة"
                      alignClassName="top-full mt-1.5 right-0"
                      allowStickers={false}
                      onSelectCustomEmoji={onInsertCommentCustomEmoji}
                      onSelectVintage={onInsertCommentVintage}
                      onClose={onCloseCommentEmojiPicker}
                    />
                  </Suspense>
                )}
              </div>

              <textarea
                ref={wallCommentInputRef}
                rows={1}
                name="chat_wall_comment_freeform"
                id="chat_wall_comment_freeform"
                inputMode="text"
                enterKeyHint="send"
                autoComplete="off"
                autoCorrect="on"
                autoCapitalize="sentences"
                spellCheck={true}
                data-form-type="other"
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-protonpass-ignore="true"
                data-keeper-ignore="true"
                aria-autocomplete="none"
                role="textbox"
                placeholder="اكتب تعليقك..."
                value={commentInput}
                onChange={(e) => onChangeCommentInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && commentInput.trim()) {
                    e.preventDefault();
                    onAddComment(post.id, commentInput);
                  }
                }}
                className={`flex-1 min-w-0 px-2 py-1 text-xs border rounded-md outline-none focus:border-indigo-500 resize-none h-7 leading-tight font-medium overflow-hidden ${
                  curTheme.fieldBg || (isLightTheme ? 'bg-white' : 'bg-slate-900')
                } ${curTheme.fieldText || (isLightTheme ? 'text-slate-900' : 'text-slate-100')} ${
                  curTheme.fieldBorder || (isLightTheme ? 'border-slate-300' : 'border-slate-700')
                } ${curTheme.fieldPlaceholder || 'placeholder-slate-400'}`}
              />
              <button
                type="button"
                onClick={() => onAddComment(post.id, commentInput)}
                className="h-7 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md font-bold text-[11px] cursor-pointer shadow-xs shrink-0"
              >
                تعليق
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

WallPostCard.displayName = 'WallPostCard';

const WallUploadProgressBar: React.FC<{
  isLightTheme: boolean;
  wallUploadProgressProp?: number | null;
  wallUploadAbortRef: React.MutableRefObject<AbortController | null>;
  setIsWallUploading: (v: boolean) => void;
  setWallUploadProgress: (v: number | null) => void;
}> = React.memo(({ isLightTheme, wallUploadProgressProp, wallUploadAbortRef, setIsWallUploading, setWallUploadProgress }) => {
  const storeProgress = useSyncExternalStore(
    subscribeWallUploadProgress,
    getWallUploadProgressSnapshot,
    () => null
  );
  const progress = wallUploadProgressProp !== undefined ? wallUploadProgressProp : storeProgress;

  return (
    <div
      className={`shrink-0 p-2 border-t text-xs flex items-center justify-between gap-2 ${
        isLightTheme ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <RotateCw className="w-3.5 h-3.5 animate-spin text-amber-500 shrink-0" />
        <span className="font-bold truncate">جاري رفع ونشر الوسائط على الحائط... {progress}%</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div className={`w-20 sm:w-24 rounded-full h-2 overflow-hidden ${isLightTheme ? 'bg-amber-200' : 'bg-amber-900/60'}`}>
          <div className="bg-amber-500 h-full transition-[width] duration-150" style={{ width: `${progress || 1}%` }} />
        </div>
        <button
          type="button"
          onClick={() => {
            wallUploadAbortRef.current?.abort();
            setIsWallUploading(false);
            setWallUploadProgress(null);
          }}
          aria-label="إلغاء الرفع"
          title="إلغاء الرفع"
          className="w-6 h-6 rounded-lg bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
WallUploadProgressBar.displayName = 'WallUploadProgressBar';

export const WallDrawerPanel: React.FC<WallDrawerPanelProps> = ({
  curTheme,
  isLightTheme,
  currentUser,
  socket,
  falconIcon,
  bannersReady,
  isWeakNetwork = false,
  batterySaver,
  shortcuts,
  emblemsConfig,
  showToast,
  showWallNotifsPopover,
  setShowWallNotifsPopover,
  wallActivityNotifications,
  setWallActivityNotifications,
  onClose,
  storyFileInputRef,
  handleStoryFileSelect,
  storiesList,
  setActiveStoryViewer,
  wallTab,
  setWallTab,
  wallPosts,
  wallFilter,
  setWallFilter,
  wallTagFilter,
  setWallTagFilter,
  bookmarkedWallIds,
  isUserFriend,
  getUserDisplayName,
  getUserBanner,
  getUserAvatar,
  getUserStyle,
  memberBannerScale = 100,
  memberAvatarScale = 100,
  openUserProfileByName,
  formatWallTime,
  formatMediaClock,
  editingWallPostId,
  setEditingWallPostId,
  editingWallPostText,
  setEditingWallPostText,
  handleDeleteWallPost,
  handleSaveEditWallPost,
  floatingVideo,
  setFloatingVideo,
  setIsFloatingVideoMinimized,
  handleStopFloatingVideo,
  handleStartFloatingVideo,
  setPlayingYouTubePostId,
  floatingAudioRef,
  floatingVideoRef,
  setActiveMediaViewer,
  handleDownloadMedia,
  brokenWallMediaIds,
  setBrokenWallMediaIds,
  expandedCommentsPostId,
  setExpandedCommentsPostId,
  handleDeleteWallComment,
  wallCommentInput,
  setWallCommentInput,
  showWallCommentEmojiPicker,
  setShowWallCommentEmojiPicker,
  wallCommentInputRef,
  handleAddWallComment,
  hasMoreWallPosts,
  loadingMoreWallPosts,
  setLoadingMoreWallPosts,
  wallLoadMoreSentinelRef,
  isWallUploading,
  setIsWallUploading,
  wallUploadProgress: wallUploadProgressProp,
  setWallUploadProgress,
  wallUploadAbortRef,
  wallTextInput,
  setWallTextInput,
  isWallRecordingVoice,
  setIsWallRecordingVoice,
  sendWallPostResilient,
  handleWallMediaUpload,
  showWallEmojiPicker,
  setShowWallEmojiPicker,
  wallInputRef,
  handleSendWallPost,
  showYouTubeSearchModal,
  setShowYouTubeSearchModal,
  ytSearchQuery,
  setYtSearchQuery,
  ytSearchResults,
  isYtSearching,
  ytSearchError,
  setYtSearchError,
  handleSearchYouTube,
  handlePostYouTubeVideo,
  canDeleteWallPost = false,
  canEditAnyWallPost = false
}) => {
  const bookmarkedSet = useMemo(() => new Set(bookmarkedWallIds), [bookmarkedWallIds]);

  const { postsTabCount, quickTabCount } = useMemo(() => {
    let postsCount = 0;
    let quickCount = 0;
    for (const p of wallPosts) {
      if (p.category === 'quick') quickCount++;
      else postsCount++;
    }
    return { postsTabCount: postsCount, quickTabCount: quickCount };
  }, [wallPosts]);

  const unreadNotifCount = useMemo(
    () => wallActivityNotifications.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [wallActivityNotifications]
  );

  const filteredPosts = useMemo(() => {
    const cleanTag = wallTagFilter.replace(/^#/, '').trim().toLowerCase();
    const myLower = currentUser.username.toLowerCase();
    return wallPosts.filter((post) => {
      const inTab = wallTab === 'posts' ? !post.category || post.category === 'posts' : post.category === 'quick';
      if (!inTab) return false;
      if (wallFilter === 'media' && !post.mediaUrl) return false;
      if (wallFilter === 'following' && !isUserFriend(post.username) && post.username.toLowerCase() !== myLower) {
        return false;
      }
      if (wallFilter === 'saved' && !bookmarkedSet.has(post.id)) return false;
      if (cleanTag) {
        const postTextLower = (post.text || '').toLowerCase();
        const postTags = Array.isArray(post.tags)
          ? post.tags.map((t: string) => String(t).toLowerCase())
          : [];
        if (!postTextLower.includes(`#${cleanTag}`) && !postTags.includes(cleanTag)) return false;
      }
      return true;
    });
  }, [wallPosts, wallTab, wallFilter, wallTagFilter, bookmarkedSet, isUserFriend, currentUser.username]);

  const safeBannerScale = Math.min(240, Math.max(60, Number(memberBannerScale) || 100));
  const safeAvatarScale = Math.min(240, Math.max(60, Number(memberAvatarScale) || 100));
  const wallAvatarMaxWidth = resolveCanonicalAvatarMaxWidth(safeAvatarScale);
  const wallAvatarQuality: 'low' | 'good' = safeAvatarScale > 115 ? 'good' : 'low';
  const wallBannerMaxWidth = resolveCanonicalBannerMaxWidth(safeBannerScale);
  const wallBannerQuality: 'low' | 'good' = safeBannerScale > 115 ? 'good' : 'low';

  const cardHandlersRef = useRef({
    editingWallPostId,
    expandedCommentsPostId,
    socket,
    openUserProfileByName,
    setWallTagFilter,
    setEditingWallPostId,
    setEditingWallPostText,
    handleSaveEditWallPost,
    handleDeleteWallPost,
    setExpandedCommentsPostId,
    handleDeleteWallComment,
    setWallCommentInput,
    handleAddWallComment,
    setShowWallCommentEmojiPicker,
    wallCommentInputRef,
    handleStartFloatingVideo,
    handleStopFloatingVideo,
    setIsFloatingVideoMinimized,
    setFloatingVideo,
    setPlayingYouTubePostId,
    setActiveMediaViewer,
    handleDownloadMedia,
    setBrokenWallMediaIds,
    showToast
  });
  useEffect(() => {
    cardHandlersRef.current = {
      editingWallPostId,
      expandedCommentsPostId,
      socket,
      openUserProfileByName,
      setWallTagFilter,
      setEditingWallPostId,
      setEditingWallPostText,
      handleSaveEditWallPost,
      handleDeleteWallPost,
      setExpandedCommentsPostId,
      handleDeleteWallComment,
      setWallCommentInput,
      handleAddWallComment,
      setShowWallCommentEmojiPicker,
      wallCommentInputRef,
      handleStartFloatingVideo,
      handleStopFloatingVideo,
      setIsFloatingVideoMinimized,
      setFloatingVideo,
      setPlayingYouTubePostId,
      setActiveMediaViewer,
      handleDownloadMedia,
      setBrokenWallMediaIds,
      showToast
    };
  });

  const handleCardOpenProfile = useCallback((username: string) => {
    cardHandlersRef.current.openUserProfileByName(username);
  }, []);
  const handleCardClickHashtag = useCallback((tag: string) => {
    cardHandlersRef.current.setWallTagFilter(tag);
  }, []);
  const handleCardToggleEdit = useCallback((post: WallPost) => {
    const h = cardHandlersRef.current;
    h.setEditingWallPostId(h.editingWallPostId === post.id ? null : post.id);
    h.setEditingWallPostText(post.text);
  }, []);
  const handleCardChangeEditingText = useCallback((val: string) => {
    cardHandlersRef.current.setEditingWallPostText(val);
  }, []);
  const handleCardSaveEdit = useCallback((postId: string, newText: string) => {
    cardHandlersRef.current.handleSaveEditWallPost(postId, newText);
  }, []);
  const handleCardCancelEdit = useCallback(() => {
    cardHandlersRef.current.setEditingWallPostId(null);
  }, []);
  const handleCardDeletePost = useCallback((postId: string) => {
    cardHandlersRef.current.handleDeleteWallPost(postId);
  }, []);
  const handleCardToggleLike = useCallback((postId: string, hasLiked: boolean) => {
    const h = cardHandlersRef.current;
    if (hasLiked) {
      h.showToast('لقد سجلت إعجابك بهذا المنشور مسبقاً (إعجاب واحد فقط لكل عضو) ❤️', 'info');
      return;
    }
    h.socket?.emit('likeWallPost', { postId });
  }, []);
  const handleCardToggleBookmark = useCallback((postId: string) => {
    cardHandlersRef.current.socket?.emit('toggleWallBookmark', { postId });
  }, []);
  const handleCardToggleComments = useCallback((postId: string) => {
    const h = cardHandlersRef.current;
    h.setExpandedCommentsPostId(h.expandedCommentsPostId === postId ? null : postId);
  }, []);
  const handleCardDeleteComment = useCallback((postId: string, commentId: string) => {
    cardHandlersRef.current.handleDeleteWallComment(postId, commentId);
  }, []);
  const handleCardChangeCommentInput = useCallback((val: string) => {
    cardHandlersRef.current.setWallCommentInput(val);
  }, []);
  const handleCardAddComment = useCallback((postId: string, text: string) => {
    cardHandlersRef.current.handleAddWallComment(postId, text);
  }, []);
  const handleCardToggleCommentEmoji = useCallback(() => {
    cardHandlersRef.current.setShowWallCommentEmojiPicker((v) => !v);
  }, []);
  const handleCardInsertCommentCustomEmoji = useCallback((shortcut: string) => {
    const h = cardHandlersRef.current;
    h.setWallCommentInput((prev) => (prev ? `${prev} ${shortcut} ` : `${shortcut} `));
    h.wallCommentInputRef.current?.focus();
    h.showToast(`تم إدراج كود الفيس [${shortcut}] ⚡`, 'info');
  }, []);
  const handleCardInsertCommentVintage = useCallback((emojiChar: string) => {
    const h = cardHandlersRef.current;
    h.setWallCommentInput((prev) => (prev ? `${prev}${emojiChar}` : emojiChar));
    h.wallCommentInputRef.current?.focus();
  }, []);
  const handleCardCloseCommentEmoji = useCallback(() => {
    cardHandlersRef.current.setShowWallCommentEmojiPicker(false);
  }, []);
  const handleCardStartFloating = useCallback((v: FloatingMediaInfo) => {
    cardHandlersRef.current.handleStartFloatingVideo(v);
  }, []);
  const handleCardStopFloating = useCallback(() => {
    cardHandlersRef.current.handleStopFloatingVideo();
  }, []);
  const handleCardShowFloating = useCallback(() => {
    cardHandlersRef.current.setIsFloatingVideoMinimized(false);
  }, []);
  const handleCardClearFloating = useCallback(() => {
    cardHandlersRef.current.setFloatingVideo(null);
  }, []);
  const handleCardPlayingYouTube = useCallback((postId: string) => {
    cardHandlersRef.current.setPlayingYouTubePostId(postId);
  }, []);
  const handleCardOpenMediaViewer = useCallback((viewer: ActiveMediaViewerInfo) => {
    cardHandlersRef.current.setActiveMediaViewer(viewer);
  }, []);
  const handleCardDownloadMedia = useCallback((url: string, filename?: string) => {
    cardHandlersRef.current.handleDownloadMedia(url, filename);
  }, []);
  const handleCardMarkBrokenMedia = useCallback((postId: string) => {
    cardHandlersRef.current.setBrokenWallMediaIds((prev) => (prev[postId] ? prev : { ...prev, [postId]: true }));
  }, []);
  const handleCardShowToast = useCallback((message: string, type?: 'success' | 'error' | 'info') => {
    cardHandlersRef.current.showToast(message, type);
  }, []);

  useEscapeKey(true, () => {
    if (showYouTubeSearchModal) setShowYouTubeSearchModal(false);
    else if (showWallNotifsPopover) setShowWallNotifsPopover(false);
    else if (editingWallPostId) setEditingWallPostId(null);
    else onClose();
  });

  return (
    <div
      className={`absolute inset-y-0 right-0 w-[88%] sm:w-[84%] max-w-lg h-full ${curTheme.drawerBg} ${
        isLightTheme ? 'text-slate-900' : 'text-slate-100'
      } z-40 shadow-2xl border-l ${curTheme.cardBorder} flex flex-col min-h-0 overflow-hidden animate-in slide-in-from-right duration-200`}
    >
      <div
        className={`shrink-0 ${curTheme.drawerHeaderBg || curTheme.headerBg} ${curTheme.accentText} px-2 py-1.5 flex items-center justify-between relative border-b ${curTheme.headerBorder}`}
      >
        <span className="font-bold text-xs sm:text-sm">الحائط</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowWallNotifsPopover((v) => !v);
              setWallActivityNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            }}
            className={`relative w-6 h-6 flex items-center justify-center rounded cursor-pointer ${
              isLightTheme
                ? 'bg-slate-200/80 hover:bg-slate-300/80 text-slate-800'
                : 'bg-white/10 hover:bg-white/20 text-amber-200'
            }`}
            title="إشعارات التفاعل على منشوراتك"
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-600 text-white text-[8px] font-black flex items-center justify-center">
                {unreadNotifCount}
              </span>
            )}
          </button>
          <button
            onClick={onClose}
            className="w-6 h-6 bg-red-600 hover:bg-red-700 text-white flex items-center justify-center rounded font-bold cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {showWallNotifsPopover && (
          <div className="absolute top-full left-2 right-2 mt-1 bg-slate-900 border border-amber-500/60 rounded-xl shadow-2xl p-2 z-50 max-h-60 overflow-y-auto text-right space-y-1">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1 text-[10px] font-black text-amber-300">
              <span>إشعارات الحائط ({wallActivityNotifications.length})</span>
              <button
                type="button"
                onClick={() => setShowWallNotifsPopover(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            {wallActivityNotifications.length === 0 ? (
              <div className="text-[10px] text-slate-400 py-3 text-center">لا توجد إشعارات تفاعل جديدة</div>
            ) : (
              wallActivityNotifications.map((n) => (
                <div
                  key={n.id}
                  className="p-1.5 rounded-lg bg-slate-800/80 text-[10px] text-slate-100 flex items-center gap-2"
                >
                  <span className="shrink-0">{n.type === 'like' ? '❤️' : '💬'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold truncate">
                      {n.actorDisplayName || n.actorUsername}{' '}
                      {n.type === 'like' ? 'أعجب بمنشورك' : 'علق على منشورك'}
                    </div>
                    {n.snippet && <div className="text-slate-400 truncate">{n.snippet}</div>}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Hidden file input for 24-Hour Stories (صور وفيديو) */}
      <input
        type="file"
        ref={storyFileInputRef}
        accept="image/*,video/*"
        onChange={handleStoryFileSelect}
        className="hidden"
      />

      {/* 24-Hour Stories Strip (Compact, stories-only) */}
      <div className={`shrink-0 px-2 py-1 ${curTheme.subHeaderBg} border-b ${curTheme.subHeaderBorder}`}>
        <div className="flex items-center gap-2 overflow-x-auto py-0.5 touch-pan-x scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent overscroll-contain">
          {/* Current User Story (+) Slot */}
          <div className="flex flex-col items-center flex-shrink-0">
            <div className="relative group">
              <SafeAvatarImg
                src={
                  optimizeCloudinaryImageUrl(currentUser.avatarUrl, { maxWidth: CANONICAL_AVATAR_MAX_WIDTH, isAvatar: true, quality: 'low' }) ||
                  currentUser.avatarUrl ||
                  falconIcon
                }
                alt={currentUser.username}
                loading="eager"
                decoding="sync"
                onClick={() => {
                  const myLower = currentUser.username.trim().toLowerCase();
                  const myStory = storiesList.find((s) => s.username.trim().toLowerCase() === myLower);
                  if (myStory) {
                    setActiveStoryViewer(myStory);
                  } else {
                    storyFileInputRef.current?.click();
                  }
                }}
                className={`w-8 h-8 rounded-full object-cover cursor-pointer hover:opacity-90 transition-opacity ${
                  storiesList.some((s) => s.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase())
                    ? 'p-0.5 border-2 border-amber-500 shadow-sm story-active-ring'
                    : isLightTheme
                    ? 'border-2 border-slate-300'
                    : 'border-2 border-slate-600'
                }`}
                title={
                  storiesList.some((s) => s.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase())
                    ? 'عرض خاطرتك الحالية / اضغط + لإضافة أخرى'
                    : 'إضافة حالة / خاطرة جديدة'
                }
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  storyFileInputRef.current?.click();
                }}
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-red-600 hover:bg-red-700 text-white rounded-full text-[9px] font-bold flex items-center justify-center shadow cursor-pointer border ${
                  isLightTheme ? 'border-white' : 'border-slate-900'
                }`}
                title="إضافة حالة (+)"
              >
                +
              </button>
            </div>
            <span className={`text-[8.5px] leading-none font-bold mt-1 ${isLightTheme ? 'text-slate-700' : 'text-slate-200'}`}>
              حالتي
            </span>
          </div>

          {/* Other Members Stories */}
          {storiesList
            .filter((s) => s.username.trim().toLowerCase() !== currentUser.username.trim().toLowerCase())
            .map((story) => (
              <div
                key={story.id}
                onClick={() => setActiveStoryViewer(story)}
                className="flex flex-col items-center flex-shrink-0 cursor-pointer group"
                title={getUserDisplayName(story.username, story.displayName)}
              >
                <div className="relative p-0.5 rounded-full story-active-ring bg-gradient-to-tr from-amber-400 via-rose-500 to-yellow-400">
                  <SafeAvatarImg
                    src={
                      optimizeCloudinaryImageUrl(story.avatarUrl, { maxWidth: CANONICAL_AVATAR_MAX_WIDTH, isAvatar: true, quality: 'low' }) ||
                      story.avatarUrl ||
                      falconIcon
                    }
                    alt={story.username}
                    loading="eager"
                    decoding="sync"
                    className={`w-8 h-8 rounded-full object-cover border ${
                      isLightTheme ? 'border-white' : 'border-slate-900'
                    }`}
                  />
                  {story.mediaType === 'video' && (
                    <span className="absolute bottom-0 right-0 bg-black/80 text-amber-300 text-[7px] rounded-full px-0.5 border border-amber-400">
                      ▶
                    </span>
                  )}
                </div>
                <span
                  className={`text-[8.5px] leading-none font-bold mt-1 max-w-[44px] truncate ${
                    isLightTheme ? 'text-slate-700' : 'text-slate-200'
                  }`}
                >
                  {getUserDisplayName(story.username, story.displayName)}
                </span>
              </div>
            ))}
        </div>
      </div>

      {/* Tabs: المنشورات | الدردشة السريعة */}
      <div
        className={`shrink-0 grid grid-cols-2 text-[11px] font-bold text-center border-b ${
          isLightTheme ? 'bg-slate-200 border-slate-300' : 'bg-slate-900/90 border-slate-800'
        }`}
      >
        <button
          type="button"
          onClick={() => setWallTab('posts')}
          className={`py-1 flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            wallTab === 'posts'
              ? 'bg-[#2a241e] text-amber-200 shadow-inner'
              : isLightTheme
              ? 'text-slate-700 hover:bg-slate-300'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>المنشورات</span>
          <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-black/25">
            {postsTabCount}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setWallTab('quick')}
          className={`py-1 flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            wallTab === 'quick'
              ? 'bg-[#2a241e] text-amber-200 shadow-inner'
              : isLightTheme
              ? 'text-slate-700 hover:bg-slate-300'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>الدردشة السريعة</span>
          <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-black/25">
            {quickTabCount}
          </span>
        </button>
      </div>

      {/* Wall Quick Filters & Hashtag Filter */}
      <div className={`px-2 py-1.5 border-b ${curTheme.cardBorder} ${curTheme.subHeaderBg} flex flex-wrap items-center gap-1.5 shrink-0`}>
        {[
          { id: 'all' as const, label: 'الكل' },
          { id: 'media' as const, label: 'الوسائط' },
          { id: 'following' as const, label: 'الأصدقاء' },
          { id: 'saved' as const, label: `المحفوظات (${bookmarkedWallIds.length})` }
        ].map((flt) => (
          <button
            key={flt.id}
            type="button"
            onClick={() => setWallFilter(flt.id)}
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              wallFilter === flt.id
                ? 'bg-amber-600 text-white shadow-2xs'
                : isLightTheme
                ? 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                : 'bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {flt.label}
          </button>
        ))}
        <div className="flex items-center gap-1 mr-auto">
          <input
            type="text"
            value={wallTagFilter}
            onChange={(e) => setWallTagFilter(e.target.value)}
            placeholder="#وسم..."
            className={`w-24 px-2 py-0.5 rounded-md text-[10px] border outline-none ${
              isLightTheme
                ? 'bg-white text-slate-900 border-slate-300 focus:border-amber-500'
                : 'bg-slate-900 text-slate-100 border-slate-700 focus:border-amber-500'
            }`}
          />
          {wallTagFilter && (
            <button
              type="button"
              onClick={() => setWallTagFilter('')}
              className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-bold cursor-pointer"
              title="مسح الوسم"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Posts Stream Filtered by Tab (Virtualized > 50 posts, memoized cards) */}
      {(() => {
        const renderWallPostCard = (post: WallPost) => {
          const isEditingPost = editingWallPostId === post.id;
          const isExpandedPost = expandedCommentsPostId === post.id;
          const activeFloatingType =
            floatingVideo?.postId === post.id ? floatingVideo.type || 'video' : null;
          return (
            <WallPostCard
              key={post.clientTempId ? `post-${post.clientTempId}` : post.id}
              post={post}
              curTheme={curTheme}
              isLightTheme={isLightTheme}
              currentUsername={currentUser?.username}
              currentUserRole={currentUser?.role}
              canDeleteWallPost={canDeleteWallPost}
              canEditAnyWallPost={canEditAnyWallPost}
              falconIcon={falconIcon}
              bannersReady={bannersReady}
              batterySaver={batterySaver}
              shortcuts={shortcuts}
              emblemsConfig={emblemsConfig}
              wallAvatarMaxWidth={wallAvatarMaxWidth}
              wallAvatarQuality={wallAvatarQuality}
              wallBannerMaxWidth={wallBannerMaxWidth}
              wallBannerQuality={wallBannerQuality}
              isEditing={isEditingPost}
              editingText={isEditingPost ? editingWallPostText : ''}
              isCommentsExpanded={isExpandedPost}
              commentInput={isExpandedPost ? wallCommentInput : ''}
              showCommentEmojiPicker={isExpandedPost ? showWallCommentEmojiPicker : false}
              isBookmarked={bookmarkedSet.has(post.id)}
              isBrokenMedia={Boolean(brokenWallMediaIds[post.id])}
              activeFloatingType={activeFloatingType}
              wallCommentInputRef={wallCommentInputRef}
              floatingAudioRef={floatingAudioRef}
              floatingVideoRef={floatingVideoRef}
              getUserDisplayName={getUserDisplayName}
              getUserBanner={getUserBanner}
              getUserAvatar={getUserAvatar}
              getUserStyle={getUserStyle}
              formatWallTime={formatWallTime}
              formatMediaClock={formatMediaClock}
              onOpenUserProfile={handleCardOpenProfile}
              onClickHashtag={handleCardClickHashtag}
              onToggleEdit={handleCardToggleEdit}
              onChangeEditingText={handleCardChangeEditingText}
              onSaveEdit={handleCardSaveEdit}
              onCancelEdit={handleCardCancelEdit}
              onDeletePost={handleCardDeletePost}
              onToggleLike={handleCardToggleLike}
              onToggleBookmark={handleCardToggleBookmark}
              onToggleComments={handleCardToggleComments}
              onDeleteComment={handleCardDeleteComment}
              onChangeCommentInput={handleCardChangeCommentInput}
              onAddComment={handleCardAddComment}
              onToggleCommentEmojiPicker={handleCardToggleCommentEmoji}
              onInsertCommentCustomEmoji={handleCardInsertCommentCustomEmoji}
              onInsertCommentVintage={handleCardInsertCommentVintage}
              onCloseCommentEmojiPicker={handleCardCloseCommentEmoji}
              onStartFloating={handleCardStartFloating}
              onStopFloating={handleCardStopFloating}
              onShowFloatingPlayer={handleCardShowFloating}
              onClearFloating={handleCardClearFloating}
              onPlayingYouTube={handleCardPlayingYouTube}
              onOpenMediaViewer={handleCardOpenMediaViewer}
              onDownloadMedia={handleCardDownloadMedia}
              onMarkBrokenMedia={handleCardMarkBrokenMedia}
              onShowToast={handleCardShowToast}
            />
          );
        };

        if (filteredPosts.length === 0) {
          if (loadingMoreWallPosts) {
            return (
              <div className="flex-1 min-h-0 overflow-y-auto modal-scroll-container overscroll-contain p-2 space-y-2">
                {[0, 1, 2].map((sk) => (
                  <div
                    key={sk}
                    className={`p-3 rounded-xl border animate-pulse space-y-2 ${
                      isLightTheme ? 'bg-slate-100 border-slate-200' : 'bg-slate-900/70 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-6 rounded-full ${isLightTheme ? 'bg-slate-300' : 'bg-slate-700'}`} />
                      <div className={`h-3 w-28 rounded ${isLightTheme ? 'bg-slate-300' : 'bg-slate-700'}`} />
                    </div>
                    <div className={`h-3 w-4/5 rounded ${isLightTheme ? 'bg-slate-200' : 'bg-slate-800'}`} />
                    <div className={`h-3 w-2/3 rounded ${isLightTheme ? 'bg-slate-200' : 'bg-slate-800'}`} />
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div className="flex-1 min-h-0 overflow-y-auto modal-scroll-container overscroll-contain p-1.5">
              <div className="text-center py-8 text-slate-400 space-y-1.5 select-none">
                <div className="text-2xl">📝</div>
                <div className={`text-xs font-bold ${isLightTheme ? 'text-slate-600' : 'text-slate-200'}`}>
                  {wallTab === 'posts'
                    ? 'لا توجد منشورات حتى الآن في هذا القسم.'
                    : 'لا توجد مشاركات في قسم الدردشة السريعة حالياً.'}
                </div>
                <div className="text-[10.5px] text-slate-400">اكتب وشارك أول منشور أو دردشة سريعة مع الجميع!</div>
              </div>
            </div>
          );
        }

        const wallLoadMoreFooter =
          hasMoreWallPosts && wallPosts.length >= 10 ? (
            <div className="flex justify-center pt-2 pb-1 shrink-0">
              <button
                type="button"
                disabled={loadingMoreWallPosts}
                onClick={() => {
                  setLoadingMoreWallPosts(true);
                  socket?.emit('getWallPostsPage', {
                    beforeTimestamp: wallPosts[wallPosts.length - 1]?.timestamp,
                    filter: wallFilter,
                    tag: wallTagFilter.replace(/^#/, '').trim() || undefined,
                    limit: isWeakNetwork ? 10 : 20
                  });
                }}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-60 ${
                  isLightTheme
                    ? 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 shadow-xs'
                    : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-slate-700'
                }`}
              >
                {loadingMoreWallPosts ? 'جاري التحميل...' : 'تحميل المزيد ⬇️'}
              </button>
            </div>
          ) : null;

        if (filteredPosts.length > 50) {
          return (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <VirtualizedSimpleList
                items={filteredPosts}
                estimateHeight={185}
                className="flex-1 min-h-0 p-1.5"
                getItemKey={(post, idx) => post.clientTempId || post.id || idx}
                renderItem={(post) => <div className="pb-1">{renderWallPostCard(post)}</div>}
                bottomContent={
                  <>
                    {wallLoadMoreFooter}
                    <div ref={wallLoadMoreSentinelRef} className="h-2 w-full" />
                  </>
                }
              />
            </div>
          );
        }

        return (
          <div className="flex-1 min-h-0 overflow-y-auto modal-scroll-container overscroll-contain p-1.5 space-y-1">
            {filteredPosts.map((post) => renderWallPostCard(post))}
            {wallLoadMoreFooter}
            <div ref={wallLoadMoreSentinelRef} className="h-2 w-full" />
          </div>
        );
      })()}

      {/* Wall upload progress indicator */}
      {isWallUploading && <WallUploadProgressBar isLightTheme={isLightTheme} wallUploadProgressProp={wallUploadProgressProp} wallUploadAbortRef={wallUploadAbortRef} setIsWallUploading={setIsWallUploading} setWallUploadProgress={setWallUploadProgress} />}

      {/* Wall Shortcut Preview Indicator */}
      {(() => {
        const matched = findMatchingShortcut(wallTextInput, shortcuts);
        if (!matched) return null;
        return (
          <div
            className={`shrink-0 px-3 py-1 border-t text-[11px] flex items-center justify-between ${
              isLightTheme ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-amber-950/50 border-amber-500/40 text-amber-200'
            }`}
          >
            <span className="font-bold flex items-center gap-1">
              <span>⚡ اختصار مكتشف:</span>
              <span className={`font-mono px-1.5 py-0.2 rounded text-[10px] ${isLightTheme ? 'bg-amber-200/80' : 'bg-amber-800/70 text-amber-100'}`}>
                {matched.trigger}
              </span>
              <span>⬅️</span>
              <span className={`truncate max-w-[170px] ${isLightTheme ? 'text-amber-800' : 'text-amber-200'}`}>
                {matched.replacement}
              </span>
            </span>
            <span className={`text-[10px] font-semibold ${isLightTheme ? 'text-amber-600' : 'text-amber-300'}`}>
              (يُستبدل تلقائياً عند النشر)
            </span>
          </div>
        );
      })()}

      {/* Wall inline voice recorder */}
      {isWallRecordingVoice && (
        <div className="shrink-0 p-2 bg-slate-900 border-t border-emerald-500/40 flex items-center justify-center">
          <VoiceRecorder
            onSendVoice={(voiceData) => {
              if (!currentUser) {
                showToast('يجب تسجيل الدخول أولاً للنشر على الحائط 🔐', 'error');
                setIsWallRecordingVoice(false);
                return;
              }
              const note = wallTextInput.trim();
              sendWallPostResilient({
                text: note ? expandClientShortcuts(note, shortcuts) : '🎙️ مقطع صوتي جديد',
                mediaUrl: voiceData.audioUrl,
                mediaType: 'audio',
                audioDuration: voiceData.duration,
                category: wallTab,
                shortcutsExpanded: true
              });
              setWallTextInput('');
              setIsWallRecordingVoice(false);
              const destLabel = getUploadDestinationLabel(voiceData);
              showToast(`تم نشر التسجيل الصوتي على الحائط (${destLabel})`, voiceData.storageLocation === 'local' ? 'info' : 'success');
            }}
            onCancel={() => setIsWallRecordingVoice(false)}
            onError={(msg) => showToast(msg, 'error')}
          />
        </div>
      )}

      {/* Quick reply bar at bottom with Photo / Video / Audio upload, Voice Recording & Custom Emojis */}
      <div
        className={`shrink-0 p-1.5 border-t ${curTheme.inputBarBorder || curTheme.cardBorder} ${
          curTheme.inputBarBg || curTheme.bottomBarBg
        } flex items-center gap-1 relative`}
      >
        <label
          className={`p-1.5 cursor-pointer rounded flex-shrink-0 ${
            isLightTheme ? 'text-slate-500 hover:text-indigo-600 hover:bg-slate-100' : 'text-slate-400 hover:text-indigo-300 hover:bg-slate-800'
          } ${isWallUploading ? 'opacity-50 pointer-events-none' : ''}`}
          title="إرفاق صورة أو فيديو أو ملف صوتي للمنشور"
        >
          <ImageIcon className="w-3.5 h-3.5 text-rose-500" />
          <input
            type="file"
            accept="image/*,video/*,audio/*"
            className="hidden"
            disabled={isWallUploading}
            onChange={handleWallMediaUpload}
          />
        </label>

        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              showToast('يجب تسجيل الدخول أولاً للنشر على الحائط 🔐', 'error');
              return;
            }
            setIsWallRecordingVoice((v) => !v);
          }}
          className={`p-1.5 rounded cursor-pointer transition-colors flex-shrink-0 ${
            isWallRecordingVoice
              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-400'
              : isLightTheme
              ? 'text-slate-500 hover:text-emerald-600 hover:bg-slate-100'
              : 'text-slate-400 hover:text-emerald-400 hover:bg-slate-800'
          }`}
          title="تسجيل مقطع صوتي ونشره على الحائط 🎙️"
        >
          <Mic className="w-3.5 h-3.5 text-emerald-500" />
        </button>

        {/* Custom Emojis & Stickers Button for Wall */}
        <div className="relative flex-shrink-0">
          <button
            type="button"
            onClick={() => setShowWallEmojiPicker((v) => !v)}
            className={`p-1.5 rounded cursor-pointer transition-colors ${
              showWallEmojiPicker
                ? 'bg-amber-500/20 text-amber-400 border border-amber-400'
                : isLightTheme
                ? 'text-slate-500 hover:text-amber-600 hover:bg-slate-100'
                : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800'
            }`}
            title="الفيسات المخصصة والملصقات للحائط 😊🎨"
          >
            <Smile className="w-3.5 h-3.5 text-amber-500" />
          </button>

          {showWallEmojiPicker && (
            <Suspense fallback={null}>
              <CustomEmojiPickerPopover
                items={emblemsConfig.items}
                vintageStickers={VINTAGE_STICKERS}
                title="فيسات وملصقات الحائط"
                alignClassName="bottom-full mb-2 right-0"
                onSelectCustomEmoji={(shortcut) => {
                  setWallTextInput((prev) => (prev ? `${prev} ${shortcut} ` : `${shortcut} `));
                  wallInputRef.current?.focus();
                  showToast(`تم إدراج كود الفيس [${shortcut}] ⚡`, 'info');
                }}
                onSelectSticker={(stk) => {
                  if (!currentUser) {
                    showToast('يجب تسجيل الدخول أولاً للنشر على الحائط 🔐', 'error');
                    return;
                  }
                  sendWallPostResilient({
                    text: '',
                    mediaUrl: stk.imageUrl,
                    mediaType: 'image',
                    category: wallTab
                  });
                  showToast(`تم نشر الستيكر [${stk.title}] على الحائط 🖼️`, 'success');
                }}
                onSelectVintage={(emojiChar) => {
                  setWallTextInput((prev) => (prev ? `${prev}${emojiChar}` : emojiChar));
                  wallInputRef.current?.focus();
                }}
                onClose={() => setShowWallEmojiPicker(false)}
              />
            </Suspense>
          )}
        </div>

        <textarea
          ref={wallInputRef}
          rows={1}
          name="chat_wall_post_freeform"
          id="chat_wall_post_freeform"
          inputMode="text"
          enterKeyHint="send"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="sentences"
          spellCheck={true}
          data-form-type="other"
          data-lpignore="true"
          data-1p-ignore="true"
          data-bwignore="true"
          data-protonpass-ignore="true"
          data-keeper-ignore="true"
          aria-autocomplete="none"
          role="textbox"
          placeholder="...اكتب خاطرة أو منشوراً مع صورة"
          value={wallTextInput}
          onChange={(e) => setWallTextInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && wallTextInput.trim()) {
              e.preventDefault();
              handleSendWallPost();
            }
          }}
          className={`flex-1 min-w-0 px-2 py-1 text-xs border rounded outline-none focus:border-amber-500 resize-none h-7 leading-tight font-medium overflow-hidden ${
            curTheme.fieldBg || (isLightTheme ? 'bg-white' : 'bg-slate-900')
          } ${curTheme.fieldText || (isLightTheme ? 'text-slate-900' : 'text-slate-100')} ${
            curTheme.fieldBorder || (isLightTheme ? 'border-slate-300' : 'border-slate-700')
          } ${curTheme.fieldPlaceholder || 'placeholder-slate-400'}`}
        />
        <button
          type="button"
          onClick={() => {
            setShowYouTubeSearchModal(true);
            setYtSearchError(null);
            if (ytSearchResults.length === 0) {
              handleSearchYouTube('شيلات');
            }
          }}
          className="h-7 px-2 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white rounded text-[11px] font-bold cursor-pointer flex items-center gap-1 shadow-sm transition-[opacity,transform] active:scale-95 shrink-0"
          title="بحث ومشاركة فيديو من يوتيوب على الحائط 🎬"
        >
          <svg className="w-3.5 h-3.5 fill-current shrink-0" viewBox="0 0 24 24">
            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
          </svg>
          <span className="hidden sm:inline">يوتيوب</span>
        </button>
        <button
          type="button"
          onClick={handleSendWallPost}
          className="h-7 px-2.5 bg-[#2a241e] text-amber-200 rounded text-[11px] font-bold cursor-pointer transition-colors hover:bg-black shrink-0"
        >
          إرسال
        </button>
      </div>

      {/* YouTube Search Modal for Wall */}
      {showYouTubeSearchModal && (
        <div
          className="fixed inset-0 z-[9985] bg-black/80 flex items-center justify-center p-3 sm:p-4 text-right animate-in fade-in duration-200"
          dir="rtl"
          onClick={() => setShowYouTubeSearchModal(false)}
        >
          <div
            className="bg-slate-900 border border-red-500/30 text-white rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 py-3 bg-gradient-to-r from-red-950 via-slate-900 to-slate-900 border-b border-red-900/50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center text-white shadow-md">
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                  </svg>
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-100 flex items-center gap-1.5">
                    <span>بحث فيديوهات يوتيوب</span>
                    <span className="text-[10px] bg-red-500/20 text-red-400 border border-red-500/30 px-1.5 py-0.2 rounded-full font-mono">
                      YouTube
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">ابحث عن أي مقطع أو شيلة وانشرها مباشرة على الحائط</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowYouTubeSearchModal(false)}
                className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Input Bar */}
            <div className="p-3 border-b border-slate-800 bg-slate-900/80 space-y-2 shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSearchYouTube();
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <input
                    type="text"
                    placeholder="اكتب اسم الفيديو، الشيلة، الأغنية، أو القناة..."
                    value={ytSearchQuery}
                    onChange={(e) => setYtSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 bg-slate-950 border border-slate-700 focus:border-red-500 text-xs text-white rounded-xl outline-none placeholder:text-slate-500 font-medium"
                    autoFocus
                  />
                  {ytSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setYtSearchQuery('')}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={isYtSearching}
                  className="px-4 py-2 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow cursor-pointer flex items-center gap-1.5 transition-opacity shrink-0"
                >
                  {isYtSearching ? (
                    <>
                      <RotateCw className="w-3.5 h-3.5 animate-spin" />
                      <span>جارٍ البحث...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-3.5 h-3.5" />
                      <span>بحث</span>
                    </>
                  )}
                </button>
              </form>

              {/* Quick suggested search tags */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px] text-slate-300">
                <span className="text-[10px] text-slate-400 shrink-0">مقترحات:</span>
                {['شيلات حماسية', 'أغاني طرب', 'تلاوة خاشعة', 'قصائد شعرية', 'بودكاست', 'طبيعة واسترخاء'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setYtSearchQuery(tag);
                      handleSearchYouTube(tag);
                    }}
                    className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer text-[10px] transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* Results List or Loading/Error State */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[220px]">
              {isYtSearching ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-400">
                  <RotateCw className="w-8 h-8 animate-spin text-red-500" />
                  <span className="text-xs font-bold text-slate-300">جارٍ البحث في يوتيوب... ⏳</span>
                </div>
              ) : ytSearchError ? (
                <div className="py-8 px-4 text-center space-y-2 bg-red-950/20 border border-red-900/40 rounded-xl my-4">
                  <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
                  <div className="text-xs text-red-300 font-bold">{ytSearchError}</div>
                </div>
              ) : ytSearchResults.length === 0 ? (
                <div className="py-12 text-center text-slate-400 space-y-2">
                  <div className="text-3xl">🔍</div>
                  <div className="text-xs font-bold text-slate-300">ابحث عن أي فيديو في يوتيوب للبدء</div>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                    ستظهر النتائج هنا مع إمكانية نشر الفيديو مباشرة على الحائط لجميع الأعضاء
                  </p>
                </div>
              ) : (
                ytSearchResults.map((video) => (
                  <div
                    key={video.id}
                    className="p-2.5 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 rounded-xl flex flex-col sm:flex-row items-start sm:items-center gap-3 transition-colors shadow-xs"
                  >
                    <div className="relative w-full sm:w-36 aspect-video rounded-lg overflow-hidden bg-black shrink-0 border border-slate-700">
                      <img
                        src={video.thumbnail || getYouTubeThumbnailUrl(video.id)}
                        alt={video.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      {video.duration && (
                        <span className="absolute bottom-1 left-1 bg-black/85 text-white text-[9px] font-mono px-1 rounded">
                          {video.duration}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 w-full">
                      <h4 className="text-xs font-bold text-slate-100 line-clamp-2 leading-relaxed" title={video.title}>
                        {video.title}
                      </h4>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                        <span className="truncate max-w-[150px]">{video.channelTitle || 'قناة يوتيوب'}</span>
                        {video.views && <span>• {video.views}</span>}
                        {video.uploadedAt && <span>• {video.uploadedAt}</span>}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between sm:justify-end gap-2">
                        <a
                          href={toSafeHttpOrRelativeUrl(video.url || getYouTubeWatchUrl(video.id))}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1 text-[11px] text-slate-300 hover:text-white bg-slate-700/60 hover:bg-slate-700 rounded-lg transition-colors flex items-center gap-1 font-medium"
                        >
                          <span>معاينة</span>
                          <span>↗</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handlePostYouTubeVideo(video)}
                          className="px-3.5 py-1 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition-[opacity,transform] cursor-pointer active:scale-95"
                        >
                          <span>نشر على الحائط</span>
                          <span>🚀</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Direct Paste Tip Footer */}
            <div className="p-2.5 bg-slate-950 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between shrink-0">
              <span className="flex items-center gap-1.5">
                <span>💡</span>
                <span>يمكنك أيضاً نسخ رابط أي فيديو ولصقه مباشرة في خانة المنشور وسيتحول لفيديو تلقائياً!</span>
              </span>
              <button
                type="button"
                onClick={() => setShowYouTubeSearchModal(false)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[10px] font-bold cursor-pointer transition-colors"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
