import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Message } from '../types/chat';
import type { ThemeFullStyle } from '../constants/themeStyles';
import { computeUiScaleFactor } from '../utils/uiScale';
import { ChatRoomMessageRow } from './ChatRoomMessageRow';
import { getActiveMsgMenuId, subscribeActiveMsgMenu } from '../utils/msgMenuStore';

interface VirtualizedMsgSlotProps {
  msgId: string;
  index: number;
  start: number;
  explicitOpen?: boolean;
  measureElement: (el: HTMLElement | null) => void;
  children: React.ReactNode | ((isMenuOpen: boolean) => React.ReactNode);
}

const VirtualizedMsgSlot: React.FC<VirtualizedMsgSlotProps> = React.memo(
  ({ msgId, index, start, explicitOpen, measureElement, children }) => {
    const storeOpen = React.useSyncExternalStore(
      subscribeActiveMsgMenu,
      () => (explicitOpen !== undefined ? explicitOpen : Boolean(msgId) && getActiveMsgMenuId() === msgId),
      () => false
    );
    const isOpen = explicitOpen ?? storeOpen;
    return (
      <div
        data-index={index}
        ref={measureElement}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          transform: `translateY(${start}px)`,
          zIndex: isOpen ? 50 : undefined,
          contain: 'style'
        }}
        className="pb-0.5 sm:pb-1"
      >
        {typeof children === 'function' ? children(isOpen) : children}
      </div>
    );
  }
);
VirtualizedMsgSlot.displayName = 'VirtualizedMsgSlot';

export type RoomScrollToIndexFn = (
  index: number,
  opts?: { align?: 'start' | 'center' | 'end' | 'auto'; behavior?: 'auto' | 'smooth' }
) => void;

export interface RoomMessageStreamProps {
  displayRoomMessages: Message[];
  chatContainerRef: React.RefObject<HTMLDivElement | null>;
  scrollToIndexRef?: React.MutableRefObject<RoomScrollToIndexFn | null>;
  uiScalePercent: number;
  chatFontSize: string;
  memberBannerScale: number;
  memberAvatarScale: number;
  bannersReady: boolean;
  isLightTheme: boolean;
  isNightMode: boolean;
  isHighContrastMode: boolean;
  activeWallpaper: string;
  bubbleStyle: string;
  curTheme: ThemeFullStyle;
  falconIcon: string;
  currentUsername?: string;
  currentUserRole?: string;
  userCanDeleteMessage: boolean;
  userCanPinMessage: boolean;
  canEditAnyMessage: boolean;
  isAdminViewer: boolean;
  activeMsgMenuId?: string | null;
  editingMsgId: string | null;
  editingMsgText?: string;
  firstUnreadRoomMsgId: string | null;
  starredMessageIdsSet: Set<string>;
  userGiftBadgesMap: Map<string, string[]>;
  relativeTimeTicker?: number;
  getUserBanner: (username?: string, explicitBannerUrl?: string) => string | undefined;
  getUserDisplayName: (username?: string, fallbackDisplay?: string) => string;
  formatMessageTime: (msg: { id?: string; time?: string; timestamp?: number }) => string;
  onOpenUserProfileByName: (username: string) => void;
  onToggleMenu: (msgId: string) => void;
  onCloseMenu: () => void;
  onReact: (msgId: string, emoji: string) => void;
  onReply: (msg: Message) => void;
  onCopy: (text: string) => void;
  onSpeak: (text: string) => void;
  onToggleStar: (msg: Message) => void;
  onOpenPm: (msg: Message) => void;
  onStartEdit: (msg: Message) => void;
  onChangeEditingText: (val: string) => void;
  onSaveEdit: (msgId: string, text: string) => void;
  onCancelEdit: () => void;
  onPin: (msgId: string) => void;
  onDelete: (msgId: string) => void;
  onReport: (msg: Message) => void;
  onOpenMedia: (viewer: { url: string; type: 'image' | 'video'; title: string }) => void;
  onOpenThread?: (msg: Message) => void;
  onClickHashtag?: (tag: string) => void;
  onQuickWelcomeGreet?: (memberName: string) => void;
  onOpenGamesHub?: () => void;
}

export const RoomMessageStream: React.FC<RoomMessageStreamProps> = React.memo(
  ({
    displayRoomMessages,
    chatContainerRef,
    scrollToIndexRef,
    uiScalePercent,
    chatFontSize,
    memberBannerScale,
    memberAvatarScale,
    bannersReady,
    isLightTheme,
    isNightMode,
    isHighContrastMode,
    activeWallpaper,
    bubbleStyle,
    curTheme,
    falconIcon,
    currentUsername,
    currentUserRole,
    userCanDeleteMessage,
    userCanPinMessage,
    canEditAnyMessage,
    isAdminViewer,
    activeMsgMenuId,
    editingMsgId,
    editingMsgText,
    firstUnreadRoomMsgId,
    starredMessageIdsSet,
    userGiftBadgesMap,
    relativeTimeTicker,
    getUserBanner,
    getUserDisplayName,
    formatMessageTime,
    onOpenUserProfileByName,
    onToggleMenu,
    onCloseMenu,
    onReact,
    onReply,
    onCopy,
    onSpeak,
    onToggleStar,
    onOpenPm,
    onStartEdit,
    onChangeEditingText,
    onSaveEdit,
    onCancelEdit,
    onPin,
    onDelete,
    onReport,
    onOpenMedia,
    onOpenThread,
    onClickHashtag,
    onQuickWelcomeGreet,
    onOpenGamesHub
  }) => {
    // Keep 60s ticker subscription active so timeLabel updates once per minute if changed
    void relativeTimeTicker;

    const messagesRef = useRef(displayRoomMessages);
    messagesRef.current = displayRoomMessages;
    const scaleRef = useRef(uiScalePercent);
    scaleRef.current = uiScalePercent;

    const isRoomVirtualized = displayRoomMessages.length > 40;
    const roomVirtualizer = useVirtualizer({
      count: isRoomVirtualized ? displayRoomMessages.length : 0,
      getScrollElement: () => chatContainerRef.current,
      getItemKey: (index) => {
        const m = messagesRef.current[index];
        return m ? m.clientTempId || m.id || index : index;
      },
      estimateSize: (index) => {
        const m = messagesRef.current[index];
        const factor = computeUiScaleFactor(scaleRef.current);
        if (!m) return Math.round(68 * factor);
        if (m.mediaUrl || (m.mediaAlbum && m.mediaAlbum.length > 0)) return Math.round(220 * factor);
        if (m.voiceNote) return Math.round(94 * factor);
        if (m.welcomeCard || m.isGiftAnnouncement) return Math.round(110 * factor);
        return Math.round(68 * factor);
      },
      overscan: 6
    });

    useEffect(() => {
      if (!isRoomVirtualized) return;
      roomVirtualizer.measure();
    }, [isRoomVirtualized, uiScalePercent, chatFontSize, memberBannerScale, memberAvatarScale, roomVirtualizer]);

    useLayoutEffect(() => {
      if (!scrollToIndexRef) return;
      scrollToIndexRef.current = (index, opts) => {
        if (!isRoomVirtualized) return;
        try {
          roomVirtualizer.scrollToIndex(index, opts);
        } catch {}
      };
      return () => {
        if (scrollToIndexRef) {
          scrollToIndexRef.current = null;
        }
      };
    }, [scrollToIndexRef, isRoomVirtualized, roomVirtualizer]);

    const nowForDay = new Date();
    const todayKey = `${nowForDay.getFullYear()}-${nowForDay.getMonth()}-${nowForDay.getDate()}`;
    const yest = new Date(nowForDay.getTime() - 86400000);
    const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;

    const renderRoomMsgEntry = (msg: Message, idx: number, resolvedMenuOpen?: boolean) => {
      const cleanSender = (msg.username || '').trim().toLowerCase();
      const companionGiftUrl =
        msg.giftBadges && msg.giftBadges.length > 0
          ? msg.giftBadges[0]
          : userGiftBadgesMap.get(cleanSender)?.[0];
      const senderBannerUrl = getUserBanner(msg.username, msg.nameBannerUrl);
      const senderDisplayName = getUserDisplayName(msg.username, msg.displayName);
      const replyBannerUrl = msg.replyTo ? getUserBanner(msg.replyTo.username) : undefined;
      const replyDisplayName = msg.replyTo
        ? getUserDisplayName(msg.replyTo.username, msg.replyTo.displayName)
        : undefined;
      const isRowEditing = editingMsgId === msg.id;
      const prevMsg = idx > 0 ? displayRoomMessages[idx - 1] : null;
      const curDate = msg.timestamp ? new Date(msg.timestamp) : null;
      const prevDate = prevMsg?.timestamp ? new Date(prevMsg.timestamp) : null;
      const curMsgKey = curDate ? `${curDate.getFullYear()}-${curDate.getMonth()}-${curDate.getDate()}` : '';
      const isTodayMsg = Boolean(curDate && curMsgKey === todayKey);
      const showDayDivider = Boolean(
        curDate &&
          ((prevDate &&
            (curDate.getFullYear() !== prevDate.getFullYear() ||
              curDate.getMonth() !== prevDate.getMonth() ||
              curDate.getDate() !== prevDate.getDate())) ||
            (!prevDate && !isTodayMsg))
      );
      const dayLabel = !curDate
        ? ''
        : curMsgKey === todayKey
        ? 'اليوم'
        : curMsgKey === yestKey
        ? 'أمس'
        : curDate.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
      const showUnreadSeparator = Boolean(firstUnreadRoomMsgId && msg.id === firstUnreadRoomMsgId);

      return (
        <>
          {showDayDivider && dayLabel && (
            <div className="flex items-center justify-center my-0.5">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                  isLightTheme
                    ? 'bg-white/90 text-slate-600 border-slate-300'
                    : 'bg-slate-900/80 text-amber-200/80 border-slate-700'
                }`}
              >
                {dayLabel}
              </span>
            </div>
          )}
          {showUnreadSeparator && (
            <div className="flex items-center gap-2 my-1 px-2">
              <div className="flex-1 h-px bg-rose-500/60" />
              <span className="text-[9.5px] font-black text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/40">
                رسائل جديدة غير مقروءة
              </span>
              <div className="flex-1 h-px bg-rose-500/60" />
            </div>
          )}
          <ChatRoomMessageRow
            msg={msg}
            formatMessageTime={formatMessageTime}
            currentUsername={currentUsername}
            currentUserRole={currentUserRole}
            userCanDeleteMessage={userCanDeleteMessage}
            canPinMessage={userCanPinMessage}
            canEditAnyMessage={canEditAnyMessage}
            isAdminViewer={isAdminViewer}
            isMenuOpen={resolvedMenuOpen !== undefined ? resolvedMenuOpen : activeMsgMenuId !== undefined ? activeMsgMenuId === msg.id : undefined}
            isEditing={isRowEditing}
            editingText={isRowEditing ? editingMsgText || '' : ''}
            isStarred={starredMessageIdsSet.has(msg.id)}
            companionGiftUrl={companionGiftUrl}
            senderBannerUrl={senderBannerUrl}
            senderDisplayName={senderDisplayName}
            replyBannerUrl={replyBannerUrl}
            replyDisplayName={replyDisplayName}
            activeWallpaper={activeWallpaper}
            bubbleStyle={bubbleStyle}
            isNightMode={isNightMode}
            isHighContrastMode={isHighContrastMode}
            chatFontSize={chatFontSize}
            curTheme={curTheme}
            falconIcon={falconIcon}
            allowBanners={bannersReady}
            memberBannerScale={memberBannerScale}
            memberAvatarScale={memberAvatarScale}
            onOpenUserProfileByName={onOpenUserProfileByName}
            onToggleMenu={onToggleMenu}
            onCloseMenu={onCloseMenu}
            onReact={onReact}
            onReply={onReply}
            onCopy={onCopy}
            onSpeak={onSpeak}
            onToggleStar={onToggleStar}
            onOpenPm={onOpenPm}
            onStartEdit={onStartEdit}
            onChangeEditingText={onChangeEditingText}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            onPin={onPin}
            onDelete={onDelete}
            onReport={onReport}
            onOpenMedia={onOpenMedia}
            onOpenThread={onOpenThread}
            onClickHashtag={onClickHashtag}
            onQuickWelcomeGreet={onQuickWelcomeGreet}
            onOpenGamesHub={onOpenGamesHub}
          />
        </>
      );
    };

    if (isRoomVirtualized) {
      return (
        <div
          style={{
            height: `${roomVirtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative'
          }}
        >
          {roomVirtualizer.getVirtualItems().map((vRow) => {
            const msg = displayRoomMessages[vRow.index];
            if (!msg) return null;
            const rowKey = msg.clientTempId ? `msg-${msg.clientTempId}` : msg.id ? `msg-${msg.id}` : `msg-idx-${vRow.index}`;
            return (
              <VirtualizedMsgSlot
                key={rowKey}
                msgId={msg.id}
                index={vRow.index}
                start={vRow.start}
                explicitOpen={activeMsgMenuId !== undefined ? activeMsgMenuId === msg.id : undefined}
                measureElement={roomVirtualizer.measureElement}
              >
                {(slotMenuOpen) => renderRoomMsgEntry(msg, vRow.index, slotMenuOpen)}
              </VirtualizedMsgSlot>
            );
          })}
        </div>
      );
    }

    return (
      <>
        {displayRoomMessages.map((msg, idx) => (
          <React.Fragment key={msg.clientTempId ? `msg-${msg.clientTempId}` : msg.id ? `msg-${msg.id}` : `msg-idx-${idx}`}>
            {renderRoomMsgEntry(msg, idx)}
          </React.Fragment>
        ))}
      </>
    );
  }
);

RoomMessageStream.displayName = 'RoomMessageStream';
