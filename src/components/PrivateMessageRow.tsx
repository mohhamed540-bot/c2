import React from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Edit3,
  Flame,
  MoreVertical,
  PhoneCall,
  Play,
  Reply,
  Trash2,
  X,
} from 'lucide-react';
import type { PrivateMessage } from '../types/chat';
import {
  getAutoContrastMessageTextColor,
  getThemeLuminance,
  resolveNameGradientCss,
  resolveReadableNameColor,
  type ThemeFullStyle,
} from '../constants/themeStyles';
import { VoicePlayer } from './VoiceNoteModule';
import {
  getCloudinaryBlurredPreviewUrl,
  getCloudinaryFullImageUrl,
  getCloudinaryVideoThumbnailUrl,
  isVideoMediaUrl,
  normalizePlayableVideoUrl,
  optimizeCloudinaryImageUrl,
  resolveCanonicalAvatarMaxWidth,
  resolveCanonicalBannerMaxWidth,
} from '../utils/mediaUrl';
import { renderFormattedMessageText, SelfDestructCountdown } from '../utils/messageFormatting';
import {
  getPmDeliveryMeta,
  resolvePmBubbleContainerClasses,
  resolvePmRowDirectionClasses,
} from '../utils/pmBubbleStyles';
import { ResilientMediaImage } from './ResilientMediaImage';
import { closeActivePmMenu, isPmMenuOpenSnapshot, subscribeActivePmMenu, toggleActivePmMenu } from '../utils/pmMenuStore';

export interface PrivateMessageRowProps {
  pm: PrivateMessage;
  isMe: boolean;
  timeLabel: string;
  senderAvatarUrl?: string;
  falconIcon?: string;
  senderBannerUrl?: string;
  allowBanners?: boolean;
  memberBannerScale?: number;
  memberAvatarScale?: number;
  senderDisplayName: string;
  senderNameColor?: string;
  senderTextColor?: string;
  senderNameGradient?: string;
  isEditing: boolean;
  editingText: string;
  bubbleStyle: string;
  isNightMode: boolean;
  isHighContrastMode: boolean;
  curTheme?: ThemeFullStyle;
  activeWallpaper?: string;
  activePartnerLower?: string;
  isActionsOpen?: boolean;
  onToggleActions?: (pmId: string) => void;
  onCloseActions?: () => void;
  onOpenUserProfileByName: (username: string) => void;
  onReply: (pm: PrivateMessage) => void;
  onStartEdit: (pm: PrivateMessage) => void;
  onChangeEditingText: (val: string) => void;
  onSaveEdit: (pmId: string, text: string) => void;
  onCancelEdit: () => void;
  onDelete: (pmId: string) => void;
  onOpenMedia: (viewer: { url: string; type: 'image' | 'video'; title: string }) => void;
}

export const PrivateMessageRow: React.FC<PrivateMessageRowProps> = React.memo(
  ({
    pm,
    isMe,
    timeLabel,
    senderAvatarUrl,
    falconIcon,
    senderBannerUrl,
    allowBanners = true,
    memberBannerScale = 100,
    memberAvatarScale = 100,
    senderDisplayName,
    senderNameColor,
    senderTextColor,
    senderNameGradient,
    isEditing,
    editingText,
    bubbleStyle,
    isNightMode,
    isHighContrastMode,
    curTheme,
    activeWallpaper = 'default',
    activePartnerLower,
    isActionsOpen: controlledActionsOpen,
    onToggleActions,
    onCloseActions,
    onOpenUserProfileByName,
    onReply,
    onStartEdit,
    onChangeEditingText,
    onSaveEdit,
    onCancelEdit,
    onDelete,
    onOpenMedia,
  }) => {
    const [localActionsOpen, setLocalActionsOpen] = React.useState(false);
    const [confirmDelete, setConfirmDelete] = React.useState(false);
    const rowRef = React.useRef<HTMLDivElement | null>(null);

    const useStoreActions = controlledActionsOpen === undefined && Boolean(activePartnerLower);
    const storeActionsOpen = React.useSyncExternalStore(
      subscribeActivePmMenu,
      () => (useStoreActions && activePartnerLower ? isPmMenuOpenSnapshot(activePartnerLower, pm.id) : false),
      () => false
    );
    const isControlledActions = typeof controlledActionsOpen === 'boolean';
    const isActionsOpen = isControlledActions
      ? Boolean(controlledActionsOpen)
      : useStoreActions
      ? storeActionsOpen
      : localActionsOpen;

    const closeActions = React.useCallback(() => {
      setConfirmDelete(false);
      if (isControlledActions) {
        onCloseActions?.();
      } else if (useStoreActions) {
        closeActivePmMenu();
      } else {
        setLocalActionsOpen(false);
      }
    }, [isControlledActions, useStoreActions, onCloseActions]);

    const toggleActions = React.useCallback(() => {
      setConfirmDelete(false);
      if (isControlledActions) {
        onToggleActions?.(pm.id);
      } else if (useStoreActions && activePartnerLower) {
        toggleActivePmMenu(activePartnerLower, pm.id);
      } else {
        setLocalActionsOpen((prev) => !prev);
      }
    }, [isControlledActions, useStoreActions, activePartnerLower, onToggleActions, pm.id]);

    React.useEffect(() => {
      if (!confirmDelete) return;
      const timer = setTimeout(() => setConfirmDelete(false), 3000);
      return () => clearTimeout(timer);
    }, [confirmDelete]);

    React.useEffect(() => {
      if (!isActionsOpen) {
        setConfirmDelete(false);
      }
    }, [isActionsOpen]);

    React.useEffect(() => {
      if (isEditing && isActionsOpen) {
        closeActions();
      }
    }, [isEditing, isActionsOpen, closeActions]);

    // Fallback outside-click & Escape handler when component is used purely standalone (no store, no controlled prop)
    React.useEffect(() => {
      if (isControlledActions || useStoreActions || !localActionsOpen) return;
      const handlePointerDown = (ev: PointerEvent) => {
        const target = ev.target as Node | null;
        if (rowRef.current && target && rowRef.current.contains(target)) return;
        setConfirmDelete(false);
        setLocalActionsOpen(false);
      };
      const handleKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          setConfirmDelete(false);
          setLocalActionsOpen(false);
        }
      };
      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }, [isControlledActions, useStoreActions, localActionsOpen]);

    const safeBannerScale = Math.min(240, Math.max(60, Number(memberBannerScale) || 100));
    const safeAvatarScale = Math.min(240, Math.max(60, Number(memberAvatarScale) || 100));
    const avatarMaxWidth = resolveCanonicalAvatarMaxWidth(safeAvatarScale);
    const avatarQuality = safeAvatarScale > 115 ? 'good' : 'low';
    const bannerMaxWidth = resolveCanonicalBannerMaxWidth(safeBannerScale);
    const bannerQuality = safeBannerScale > 115 ? 'good' : 'low';
    const avatarUrlToRender = senderAvatarUrl || pm.fromAvatar || falconIcon;

    const previewFallbackUrls = React.useMemo(
      () =>
        pm.mediaUrl
          ? [optimizeCloudinaryImageUrl(pm.mediaUrl, { maxWidth: 200, quality: 'low' }), pm.mediaUrl]
          : undefined,
      [pm.mediaUrl]
    );

    const hasLightWallpaper = activeWallpaper.startsWith('light-');
    const hasDarkWallpaper = Boolean(activeWallpaper && activeWallpaper !== 'default' && !hasLightWallpaper);
    const isLightThemeSurface = !isNightMode && Boolean(curTheme && getThemeLuminance(curTheme) > 0.45);
    const isLightSurface = !isNightMode && (hasLightWallpaper || (!hasDarkWallpaper && isLightThemeSurface));
    const hasLightPmBubble =
      bubbleStyle === 'transparent'
        ? isLightSurface
        : bubbleStyle === 'neon' || bubbleStyle === 'royal-gold'
        ? false
        : !isNightMode && (bubbleStyle === 'glass' || isLightSurface || !isLightThemeSurface);

    const resolvedPmNameGradient = resolveNameGradientCss(senderNameGradient ?? pm.fromNameGradient);
    const resolvedPmNameColor = resolveReadableNameColor(senderNameColor ?? pm.fromNameColor, hasLightPmBubble);
    const resolvedPmTextColor = senderTextColor ?? pm.fromTextColor;

    if (pm.isCallNotification) {
      return (
        <div className="flex justify-center my-0.5">
          <div
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-2xs border ${
              isLightSurface
                ? 'bg-white/95 text-slate-800 border-slate-300'
                : 'bg-slate-800/90 text-slate-200 border-slate-700'
            }`}
          >
            <PhoneCall className="w-3 h-3 text-emerald-500" />
            <span>{pm.text}</span>
            <span className={`text-[9px] font-mono tabular-nums ${isLightSurface ? 'text-slate-500' : 'text-slate-400'}`}>
              ({timeLabel})
            </span>
          </div>
        </div>
      );
    }

    if (pm.isDeletedForEveryone) {
      const { rowAlignmentClass } = resolvePmRowDirectionClasses(isMe);
      return (
        <div className={`flex w-full ${rowAlignmentClass} my-0.5`}>
          <div
            className={`w-full px-2.5 py-1 rounded-lg text-[10px] italic border ${
              isLightSurface
                ? 'text-slate-500 bg-slate-100/80 border-slate-200'
                : 'text-slate-400 bg-slate-800/35 border-slate-700/50'
            }`}
          >
            تم حذف هذه الرسالة للجميع 🗑️
          </div>
        </div>
      );
    }

    const isPendingDelivery = pm.deliveryState === 'sending' || pm.deliveryState === 'queued';
    const canEdit = Boolean(isMe && !pm.voiceNote && !pm.mediaUrl);
    const { rowAlignmentClass } = resolvePmRowDirectionClasses(isMe);
    const bubbleContainerClasses = resolvePmBubbleContainerClasses({
      bubbleStyle,
      isMe,
      isNightMode,
      isLightSurface,
      curTheme,
    });
    const deliveryMeta = getPmDeliveryMeta(pm);

    const isDarkBubbleVisual =
      !hasLightPmBubble || bubbleStyle === 'neon' || bubbleStyle === 'royal-gold' || isNightMode;

    const handleTriggerDelete = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!confirmDelete) {
        setConfirmDelete(true);
        return;
      }
      setConfirmDelete(false);
      closeActions();
      onDelete(pm.id);
    };

    const handleCardClick = (e: React.MouseEvent) => {
      if (isEditing || isPendingDelivery) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('a, button, input, textarea, img, audio, video, [data-pm-actions-bar], [data-pm-actions-trigger]')) {
        return;
      }
      const selected = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
      if (selected && selected.trim().length > 0) return;
      toggleActions();
    };

    const controlBarBg = isDarkBubbleVisual
      ? 'bg-slate-900/90 border-slate-700/90 text-slate-200'
      : 'bg-white/95 border-slate-300/90 text-slate-700';

    const compactTriggerBtnClass = isDarkBubbleVisual
      ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700/80'
      : 'bg-white/90 hover:bg-slate-100 text-slate-600 border-slate-300/85';

    return (
      <div
        ref={rowRef}
        id={`pm-msg-${pm.id}`}
        data-pm-actions-scope={isActionsOpen ? pm.id : undefined}
        className={`group relative flex w-full items-start gap-1.5 ${rowAlignmentClass} ${
          isPendingDelivery ? 'opacity-75' : ''
        }`}
      >
        {avatarUrlToRender && (
          <img
            src={
              optimizeCloudinaryImageUrl(avatarUrlToRender, {
                isAvatar: true,
                maxWidth: avatarMaxWidth,
                quality: avatarQuality,
              }) || avatarUrlToRender
            }
            alt={pm.fromUsername}
            title={pm.fromUsername}
            loading="eager"
            decoding="sync"
            onClick={(e) => {
              e.stopPropagation();
              onOpenUserProfileByName(pm.fromUsername);
            }}
            className={`chat-member-avatar-pm chat-member-avatar-pm-outer rounded-md object-cover shadow-2xs shrink-0 mt-0.5 cursor-pointer hover:opacity-85 border ${
              isMe
                ? isNightMode
                  ? 'border-amber-500/55'
                  : 'border-amber-400/80'
                : isNightMode
                ? 'border-slate-600/80'
                : 'border-slate-300/90'
            }`}
          />
        )}

        <div
          onClick={handleCardClick}
          className={`flex-1 min-w-0 w-full px-2 py-1 sm:px-2.5 sm:py-1 text-xs leading-snug [overflow-wrap:anywhere] break-words transition-colors ${bubbleContainerClasses}`}
        >
          {/* Single Compact Header Row: Name/Banner (Start) + Time, Delivery Status & Controls (End) */}
          <div className="flex items-center justify-between gap-1.5 min-w-0 leading-tight mb-0.5">
            <div className="flex items-center gap-1 min-w-0 max-w-full">
              {senderBannerUrl && allowBanners ? (
                <img
                  src={
                    optimizeCloudinaryImageUrl(senderBannerUrl, {
                      maxWidth: bannerMaxWidth,
                      quality: bannerQuality,
                    }) || senderBannerUrl
                  }
                  alt={pm.fromUsername}
                  title={pm.fromUsername}
                  loading="eager"
                  decoding="sync"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenUserProfileByName(pm.fromUsername);
                  }}
                  className="chat-member-banner-pm object-contain rounded inline-block cursor-pointer hover:opacity-90"
                />
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenUserProfileByName(pm.fromUsername);
                  }}
                  style={
                    resolvedPmNameGradient
                      ? {
                          backgroundImage: resolvedPmNameGradient,
                          WebkitBackgroundClip: 'text',
                          color: 'transparent',
                        }
                      : resolvedPmNameColor
                      ? { color: resolvedPmNameColor }
                      : undefined
                  }
                  className={`font-extrabold cursor-pointer hover:underline text-[11px] sm:text-xs leading-tight text-right truncate max-w-[11rem] sm:max-w-none ${
                    !resolvedPmNameGradient && !resolvedPmNameColor
                      ? isMe
                        ? isDarkBubbleVisual
                          ? 'text-amber-300'
                          : curTheme?.accentText || 'text-amber-800'
                        : isDarkBubbleVisual
                        ? 'text-sky-300'
                        : 'text-indigo-700'
                      : ''
                  }`}
                >
                  {isMe ? 'أنت' : senderDisplayName}
                </button>
              )}
            </div>

            {/* Inline Status + Time + Controls on the SAME row as Name/Banner */}
            <div className="flex items-center gap-1 shrink-0 mr-auto">
              {isActionsOpen && !isPendingDelivery ? (
                <div
                  data-pm-actions-bar="true"
                  onClick={(e) => e.stopPropagation()}
                  className={`flex items-center gap-0.5 rounded-lg border px-1 py-0.5 shadow-xs ${controlBarBg}`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeActions();
                      onReply(pm);
                    }}
                    className={`h-5 px-1.5 rounded flex items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer active:scale-95 ${
                      isDarkBubbleVisual
                        ? 'hover:bg-amber-500/20 text-amber-300'
                        : 'hover:bg-amber-50 text-amber-700'
                    }`}
                    title="رد على هذه الرسالة"
                    aria-label="رد على الرسالة"
                  >
                    <Reply className="w-3 h-3 rotate-180 shrink-0" />
                    <span>رد</span>
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeActions();
                        onStartEdit(pm);
                      }}
                      className={`h-5 px-1 sm:px-1.5 rounded flex items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer active:scale-95 ${
                        isDarkBubbleVisual
                          ? 'hover:bg-sky-500/20 text-sky-300'
                          : 'hover:bg-sky-50 text-sky-700'
                      }`}
                      title="تعديل الرسالة"
                      aria-label="تعديل الرسالة"
                    >
                      <Edit3 className="w-3 h-3 shrink-0" />
                      <span className="hidden sm:inline">تعديل</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleTriggerDelete}
                    className={`h-5 px-1 sm:px-1.5 rounded flex items-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer active:scale-95 ${
                      confirmDelete
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : isDarkBubbleVisual
                        ? 'hover:bg-rose-500/20 text-rose-300'
                        : 'hover:bg-rose-50 text-rose-600'
                    }`}
                    title={confirmDelete ? 'اضغط مجدداً لتأكيد حذف الرسالة' : 'حذف الرسالة'}
                    aria-label={confirmDelete ? 'تأكيد حذف الرسالة' : 'حذف الرسالة'}
                  >
                    <Trash2 className="w-3 h-3 shrink-0" />
                    {confirmDelete ? <span>تأكيد؟</span> : <span className="hidden sm:inline">حذف</span>}
                  </button>

                  <span
                    className={`w-px h-3.5 mx-0.5 ${isDarkBubbleVisual ? 'bg-slate-700' : 'bg-slate-300'}`}
                    aria-hidden="true"
                  />

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeActions();
                    }}
                    className={`w-5 h-5 rounded flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                      isDarkBubbleVisual
                        ? 'hover:bg-slate-700 text-slate-300 hover:text-white'
                        : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'
                    }`}
                    title="إغلاق أزرار التحكم"
                    aria-label="إغلاق خيارات الرسالة"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <>
                  {pm.isEdited && (
                    <span
                      className={`text-[9px] select-none ${
                        isDarkBubbleVisual ? 'text-amber-300/75' : 'text-slate-500'
                      }`}
                    >
                      معدلة
                    </span>
                  )}

                  {isMe && (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[9px] select-none ${
                        deliveryMeta.kind === 'read'
                          ? 'text-sky-400 font-bold'
                          : deliveryMeta.kind === 'queued' || deliveryMeta.kind === 'sending'
                          ? isDarkBubbleVisual
                            ? 'text-amber-300 font-semibold'
                            : 'text-amber-700 font-semibold'
                          : isDarkBubbleVisual
                          ? 'text-slate-300/80'
                          : 'text-slate-500'
                      }`}
                      title={deliveryMeta.title}
                    >
                      {deliveryMeta.icon === 'clock' ? (
                        <Clock className="w-2.5 h-2.5" />
                      ) : deliveryMeta.icon === 'double-check' ? (
                        <CheckCheck className="w-3 h-3" />
                      ) : (
                        <Check className="w-2.5 h-2.5" />
                      )}
                      <span className="hidden sm:inline">{deliveryMeta.label}</span>
                    </span>
                  )}

                  <span
                    className={`text-[9.5px] font-mono tabular-nums select-none ${
                      isDarkBubbleVisual ? 'text-slate-400' : 'text-slate-500'
                    }`}
                    title={pm.timestamp ? new Date(pm.timestamp).toLocaleString('ar-EG') : undefined}
                  >
                    {timeLabel}
                  </span>

                  {!isPendingDelivery && (
                    <button
                      type="button"
                      data-pm-actions-trigger="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleActions();
                      }}
                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors cursor-pointer active:scale-95 ${compactTriggerBtnClass}`}
                      title="خيارات الرسالة (رد، تعديل، حذف)"
                      aria-label="خيارات الرسالة"
                      aria-expanded={isActionsOpen}
                    >
                      <MoreVertical className="w-3 h-3" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Quoted Reply Block */}
          {pm.replyTo && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                const el = document.getElementById(`pm-msg-${pm.replyTo?.id}`);
                if (el) {
                  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  el.classList.add('ring-2', 'ring-amber-500');
                  setTimeout(() => el.classList.remove('ring-2', 'ring-amber-500'), 2000);
                }
              }}
              className={`mb-0.5 px-1.5 py-0.5 rounded text-[10px] cursor-pointer transition-colors ${
                isMe
                  ? isDarkBubbleVisual
                    ? 'bg-amber-950/65 hover:bg-amber-950/85 text-amber-200 border-r-2 border-amber-400'
                    : 'bg-slate-900/6 hover:bg-slate-900/10 text-slate-800 border-r-2 border-amber-600'
                  : isDarkBubbleVisual
                  ? 'bg-slate-800/75 hover:bg-slate-800 text-slate-200 border-r-2 border-sky-400'
                  : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700 border-r-2 border-indigo-500'
              }`}
            >
              <span className="font-bold inline-flex items-center gap-0.5 text-[9.5px] opacity-90 ml-1">
                <Reply className="w-2.5 h-2.5 rotate-180 shrink-0" />
                <span>@{pm.replyTo.username}:</span>
              </span>
              <span className="opacity-85 line-clamp-1 inline">{pm.replyTo.text}</span>
            </div>
          )}

          {/* Voice Note */}
          {pm.voiceNote && (
            <div className="my-0.5">
              <VoicePlayer
                audioUrl={pm.voiceNote.audioUrl}
                duration={pm.voiceNote.duration}
                isMe={isMe}
                senderName={pm.fromUsername}
              />
            </div>
          )}

          {/* Message Text Directly Under Name/Banner (or Inline Edit Box) */}
          {isEditing ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`my-0.5 p-1.5 rounded-lg space-y-1 shadow-xs text-right border ${
                isLightSurface
                  ? 'bg-white text-slate-900 border-slate-300'
                  : 'bg-slate-900/95 text-slate-100 border-slate-700'
              }`}
            >
              <input
                type="text"
                value={editingText}
                onChange={(e) => onChangeEditingText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSaveEdit(pm.id, editingText);
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    onCancelEdit();
                  }
                }}
                className={`w-full px-2 py-1 text-xs rounded border outline-none font-medium ${
                  isLightSurface
                    ? 'bg-slate-50 text-slate-900 border-blue-400 focus:border-blue-600'
                    : 'bg-slate-950 text-slate-100 border-sky-500/70 focus:border-sky-400'
                }`}
                autoFocus
              />
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={onCancelEdit}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                    isLightSurface
                      ? 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                  }`}
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => onSaveEdit(pm.id, editingText)}
                  className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold cursor-pointer"
                >
                  حفظ
                </button>
              </div>
            </div>
          ) : (
            pm.text && (
              <div
                style={{
                  color: getAutoContrastMessageTextColor({
                    textColor: resolvedPmTextColor,
                    isMe,
                    isNight: !isLightSurface && (isNightMode || bubbleStyle === 'transparent'),
                    bubbleStyle,
                    curTheme,
                    forceHighContrast: isHighContrastMode,
                  }),
                }}
                className="pm-message-text whitespace-pre-wrap [overflow-wrap:anywhere] break-words text-xs sm:text-[13px] leading-snug font-medium select-text"
                dir="auto"
              >
                {renderFormattedMessageText(pm.text)}
              </div>
            )
          )}

          {/* Media Attachment */}
          {pm.mediaUrl &&
            (() => {
              const isVid = isVideoMediaUrl(pm.mediaUrl, pm.mediaType);
              const videoThumb = isVid ? getCloudinaryVideoThumbnailUrl(pm.mediaUrl) : '';
              const blurredImg = !isVid
                ? getCloudinaryBlurredPreviewUrl(pm.mediaUrl) ||
                  optimizeCloudinaryImageUrl(pm.mediaUrl, { maxWidth: 96, quality: 'low' }) ||
                  pm.mediaUrl
                : '';
              return (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const url = pm.mediaUrl;
                    if (!url) return;
                    onOpenMedia({
                      url: isVid ? normalizePlayableVideoUrl(url) : getCloudinaryFullImageUrl(url) || url,
                      type: isVid ? 'video' : 'image',
                      title: `وسائط من @${pm.fromUsername}`,
                    });
                  }}
                  className="mt-1 w-fit cursor-pointer relative group/media rounded-lg overflow-hidden border border-slate-400/35 max-h-36"
                  title="انقر لعرض وتكبير الوسائط"
                >
                  {isVid ? (
                    <div className="relative bg-slate-950 h-28 w-44 max-w-full flex items-center justify-center overflow-hidden">
                      {videoThumb ? (
                        <ResilientMediaImage
                          src={videoThumb}
                          rawOriginalUrl={pm.mediaUrl}
                          alt={`فيديو من ${pm.fromUsername}`}
                          loading="lazy"
                          decoding="async"
                          compactFallback
                          fallbackLabel="معاينة الفيديو غير متاحة"
                          className="h-28 w-full object-cover opacity-80"
                        />
                      ) : (
                        <div className="h-28 w-full bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950" />
                      )}
                      <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center gap-1 group-hover/media:bg-black/25 transition-colors">
                        <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-white shadow-sm">
                          <Play className="w-4 h-4 fill-white ml-0.5" />
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white font-bold">
                          تحميل وتشغيل
                        </span>
                      </div>
                    </div>
                  ) : blurredImg?.trim() ? (
                    <div className="relative overflow-hidden rounded-lg">
                      <ResilientMediaImage
                        src={blurredImg.trim()}
                        rawOriginalUrl={pm.mediaUrl}
                        fallbackUrls={previewFallbackUrls}
                        alt="media"
                        loading="lazy"
                        decoding="async"
                        compactFallback
                        fallbackLabel="تعذر تحميل الصورة"
                        className="rounded-lg max-h-36 object-cover opacity-90 group-hover/media:opacity-100 transition-opacity"
                      />
                      <div className="absolute inset-0 bg-black/15 flex items-end justify-center p-1">
                        <span className="px-1.5 py-0.5 rounded bg-black/65 text-[9px] text-white font-bold">
                          عرض كامل
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })()}

          {/* Self-Destruct Countdown */}
          {pm.selfDestructAt && (
            <div className="mt-1 flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/85 border border-rose-500/40 text-rose-200 text-[9px] font-mono shadow-xs w-fit">
              <Flame className="w-3 h-3 text-rose-400" />
              <span>تختفي خلال:</span>
              <SelfDestructCountdown targetAt={pm.selfDestructAt} />
            </div>
          )}
        </div>
      </div>
    );
  }
);
PrivateMessageRow.displayName = 'PrivateMessageRow';
