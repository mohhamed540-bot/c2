import React, { Suspense } from 'react';
import { BarChart3, Gamepad2, Hand, Search, Shield, ShieldCheck, Tv } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type {
  Message,
  PrivateMessage,
  RaiseHandEntry,
  RoomPoll,
  User,
  WatchTogetherState
} from '../types/chat';
import { APP_LOCAL_KEYS } from '../utils/storageKeys';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import type { BottomSheetActionItem } from './MobileBottomSheet';
import type { GamesHubTab } from './GamesAndEconomyHub';

const MobileBottomSheet = lazyWithRetry(() =>
  import('./MobileBottomSheet').then((m) => ({ default: m.MobileBottomSheet }))
);
const RoomSearchModal = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.RoomSearchModal }))
);
const RoomThreadDrawer = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.RoomThreadDrawer }))
);
const RoomPollsModal = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.RoomPollsModal }))
);
const RaiseHandQueueModal = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.RaiseHandQueueModal }))
);
const WatchTogetherModal = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.WatchTogetherModal }))
);
const PreFlightMicCheckModal = lazyWithRetry(() =>
  import('./RoomEnhancementsModals').then((m) => ({ default: m.PreFlightMicCheckModal }))
);
const PmMediaVaultModal = lazyWithRetry(() =>
  import('./PmEnhancementsSuite').then((m) => ({ default: m.PmMediaVaultModal }))
);
const PmPrivacyAndLockModal = lazyWithRetry(() =>
  import('./PmEnhancementsSuite').then((m) => ({ default: m.PmPrivacyAndLockModal }))
);
const PmDeleteChoiceModal = lazyWithRetry(() =>
  import('./PmEnhancementsSuite').then((m) => ({ default: m.PmDeleteChoiceModal }))
);
const PerChatPmPinModal = lazyWithRetry(() =>
  import('./PmEnhancementsSuite').then((m) => ({ default: m.PerChatPmPinModal }))
);
const GamesAndEconomyHub = lazyWithRetry(() =>
  import('./GamesAndEconomyHub').then((m) => ({ default: m.GamesAndEconomyHub }))
);
const AccountSecurityModal = lazyWithRetry(() =>
  import('./AccountSecurityModal').then((m) => ({ default: m.AccountSecurityModal }))
);

export interface AppRoomEnhancementsHostProps {
  socket: Socket | null;
  currentUser: User;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  allConnectedUsers: User[];
  rosterUsers: User[];
  messages: Message[];
  displayRoomMessages: Message[];
  activePmThreadMessages: PrivateMessage[];
  selectedPmUser: User | null;
  setSelectedPmUser: React.Dispatch<React.SetStateAction<User | null>>;
  getUserDisplayName: (username: string, fallback?: string) => string;
  getRoleLevel: (role: string) => number;
  hasUserPermission: (user: User | null | undefined, permKey: string) => boolean;
  userCanPinMessage: boolean;
  userCanLockVoice: boolean;
  userCanPullMic: boolean;
  showRoomSearchModal: boolean;
  setShowRoomSearchModal: React.Dispatch<React.SetStateAction<boolean>>;
  jumpToMessageById: (id: string) => void;
  activeThreadRoot: Message | null;
  setActiveThreadRoot: React.Dispatch<React.SetStateAction<Message | null>>;
  generateClientTempId: (prefix: 'msg' | 'pm' | 'post') => string;
  emitResilientEvent: (
    event: 'chatMessage' | 'privateMessage' | 'newWallPost',
    payload: Record<string, unknown>,
    clientTempId: string,
    targetSocket?: Socket | null
  ) => boolean;
  showRoomPollsModal: boolean;
  setShowRoomPollsModal: React.Dispatch<React.SetStateAction<boolean>>;
  roomPolls: RoomPoll[];
  showRaiseHandModal: boolean;
  setShowRaiseHandModal: React.Dispatch<React.SetStateAction<boolean>>;
  raiseHandQueue: RaiseHandEntry[];
  showWatchTogetherModal: boolean;
  setShowWatchTogetherModal: React.Dispatch<React.SetStateAction<boolean>>;
  watchTogetherState: WatchTogetherState | null;
  watchTogetherFolded: boolean;
  setWatchTogetherFolded: React.Dispatch<React.SetStateAction<boolean>>;
  showPreFlightMicModal: boolean;
  setShowPreFlightMicModal: React.Dispatch<React.SetStateAction<boolean>>;
  pendingMicSlotForCheck: number | null;
  setPendingMicSlotForCheck: React.Dispatch<React.SetStateAction<number | null>>;
  handleTakeMic: (slotNumber: number, skipPreFlight?: boolean) => void;
  showMobileBottomSheet: boolean;
  setShowMobileBottomSheet: React.Dispatch<React.SetStateAction<boolean>>;
  batterySaver: boolean;
  handleToggleBatterySaver: () => void;
  showPmMediaVaultModal: boolean;
  setShowPmMediaVaultModal: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveMediaViewer: React.Dispatch<
    React.SetStateAction<{ url: string; type: 'image' | 'video'; title?: string } | null>
  >;
  showPmPrivacyModal: boolean;
  setShowPmPrivacyModal: React.Dispatch<React.SetStateAction<boolean>>;
  pmPrivacyMode: 'all' | 'friends' | 'none';
  setPmPrivacyMode: React.Dispatch<React.SetStateAction<'all' | 'friends' | 'none'>>;
  setIsPmDisabled: React.Dispatch<React.SetStateAction<boolean>>;
  hideTypingAndRead: boolean;
  setHideTypingAndRead: (val: boolean) => void;
  pmChatPinModal: { mode: 'set' | 'unlock' | 'manage'; partner: User } | null;
  setPmChatPinModal: React.Dispatch<
    React.SetStateAction<{ mode: 'set' | 'unlock' | 'manage'; partner: User } | null>
  >;
  setUnlockedPmChats: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  clearUnreadForPartner: (partnerUsername: string) => void;
  setPmPinVersion: React.Dispatch<React.SetStateAction<number>>;
  pendingPmDeleteMsg: PrivateMessage | null;
  setPendingPmDeleteMsg: React.Dispatch<React.SetStateAction<PrivateMessage | null>>;
  executeDeletePrivateMessage: (msg: PrivateMessage, deleteForSelfOnly: boolean) => void;
  showGamesEconomyHub: boolean;
  setShowGamesEconomyHub: React.Dispatch<React.SetStateAction<boolean>>;
  gamesHubInitialTab: GamesHubTab;
  starredMessages: Array<{ id: string; username: string; displayName?: string; text: string; time: string }>;
  toggleStarMessage: (msg: { id: string; username: string; displayName?: string; text: string; time: string }) => void;
  handleClearLocalChat: () => void;
  handleExportChat: () => void;
  showAccountSecurityModal: boolean;
  setShowAccountSecurityModal: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AppRoomEnhancementsHost: React.FC<AppRoomEnhancementsHostProps> = ({
  socket,
  currentUser,
  setCurrentUser,
  allConnectedUsers,
  rosterUsers,
  messages,
  displayRoomMessages,
  activePmThreadMessages,
  selectedPmUser,
  setSelectedPmUser,
  getUserDisplayName,
  getRoleLevel,
  hasUserPermission,
  userCanPinMessage,
  userCanLockVoice,
  userCanPullMic,
  showRoomSearchModal,
  setShowRoomSearchModal,
  jumpToMessageById,
  activeThreadRoot,
  setActiveThreadRoot,
  generateClientTempId,
  emitResilientEvent,
  showRoomPollsModal,
  setShowRoomPollsModal,
  roomPolls,
  showRaiseHandModal,
  setShowRaiseHandModal,
  raiseHandQueue,
  showWatchTogetherModal,
  setShowWatchTogetherModal,
  watchTogetherState,
  watchTogetherFolded,
  setWatchTogetherFolded,
  showPreFlightMicModal,
  setShowPreFlightMicModal,
  pendingMicSlotForCheck,
  setPendingMicSlotForCheck,
  handleTakeMic,
  showMobileBottomSheet,
  setShowMobileBottomSheet,
  batterySaver,
  handleToggleBatterySaver,
  showPmMediaVaultModal,
  setShowPmMediaVaultModal,
  setActiveMediaViewer,
  showPmPrivacyModal,
  setShowPmPrivacyModal,
  pmPrivacyMode,
  setPmPrivacyMode,
  setIsPmDisabled,
  hideTypingAndRead,
  setHideTypingAndRead,
  pmChatPinModal,
  setPmChatPinModal,
  setUnlockedPmChats,
  clearUnreadForPartner,
  setPmPinVersion,
  pendingPmDeleteMsg,
  setPendingPmDeleteMsg,
  executeDeletePrivateMessage,
  showGamesEconomyHub,
  setShowGamesEconomyHub,
  gamesHubInitialTab,
  starredMessages,
  toggleStarMessage,
  handleClearLocalChat,
  handleExportChat,
  showAccountSecurityModal,
  setShowAccountSecurityModal,
  showToast
}) => {
  return (
    <>
      <Suspense fallback={null}>
        {showRoomSearchModal && (
          <RoomSearchModal
            isOpen={showRoomSearchModal}
            onClose={() => setShowRoomSearchModal(false)}
            messages={displayRoomMessages}
            onSelectMessage={(m) => jumpToMessageById(m.id)}
          />
        )}

        {Boolean(activeThreadRoot) && (
          <RoomThreadDrawer
            rootMessage={activeThreadRoot}
            allMessages={messages}
            onClose={() => setActiveThreadRoot(null)}
            onSendThreadReply={(text, root) => {
              const clientTempId = generateClientTempId('msg');
              const replyObj = {
                id: root.id,
                username: root.username,
                displayName: root.displayName,
                text: root.text
              };
              emitResilientEvent(
                'chatMessage',
                { text, replyTo: replyObj, replyThreadId: root.id, clientTempId },
                clientTempId
              );
            }}
          />
        )}

        {showRoomPollsModal && (
          <RoomPollsModal
            isOpen={showRoomPollsModal}
            onClose={() => setShowRoomPollsModal(false)}
            polls={roomPolls}
            currentUsername={currentUser.username}
            canCreate={Boolean(currentUser.role === 'hassan' || userCanPinMessage)}
            canCloseAny={Boolean(
              currentUser.role === 'hassan' ||
                userCanPinMessage ||
                hasUserPermission(currentUser, 'canChangeRoomSettings')
            )}
            onCreatePoll={(question, options) => socket?.emit('createRoomPoll', { question, options })}
            onVote={(pollId, optionId) => socket?.emit('voteRoomPoll', { pollId, optionId })}
            onClosePoll={(pollId) => socket?.emit('closeRoomPoll', { pollId })}
          />
        )}

        {showRaiseHandModal && (
          <RaiseHandQueueModal
            isOpen={showRaiseHandModal}
            onClose={() => setShowRaiseHandModal(false)}
            queue={raiseHandQueue}
            myUsername={currentUser.username}
            canApprove={Boolean(currentUser.role === 'hassan' || userCanLockVoice || userCanPullMic)}
            onRequestHand={() => socket?.emit('requestMicRaiseHand')}
            onCancelHand={() => socket?.emit('cancelMicRaiseHand')}
            onApprove={(targetUsername) => socket?.emit('approveRaiseHand', { targetUsername })}
            onDismiss={(targetUsername) => socket?.emit('dismissRaiseHand', { targetUsername })}
          />
        )}

        {showWatchTogetherModal &&
          (() => {
            const canStartWatch = Boolean(
              currentUser.role === 'hassan' || hasUserPermission(currentUser, 'canWatchTogether')
            );
            const wtHostLower = (watchTogetherState?.hostUsername || watchTogetherState?.updatedBy || '')
              .trim()
              .toLowerCase();
            const wtHostOnline = wtHostLower
              ? allConnectedUsers.find((u) => u.username.toLowerCase() === wtHostLower) ||
                rosterUsers.find((u) => u.username.toLowerCase() === wtHostLower)
              : undefined;
            const canPullWatch = Boolean(
              watchTogetherState?.videoId &&
                wtHostLower !== currentUser.username.trim().toLowerCase() &&
                (currentUser.role === 'hassan' ||
                  (hasUserPermission(currentUser, 'canPullWatchTogether') &&
                    (!wtHostOnline || getRoleLevel(currentUser.role) > getRoleLevel(wtHostOnline.role))))
            );
            return (
              <WatchTogetherModal
                isOpen={showWatchTogetherModal}
                onClose={() => {
                  setShowWatchTogetherModal(false);
                  setWatchTogetherFolded(false);
                }}
                state={watchTogetherState}
                currentUsername={currentUser.username}
                canStart={canStartWatch}
                canPull={canPullWatch}
                isFolded={watchTogetherFolded}
                onSetFolded={setWatchTogetherFolded}
                onSync={(payload) => socket?.emit('syncWatchTogether', payload)}
                onPullBroadcast={() => socket?.emit('pullWatchTogether')}
              />
            );
          })()}

        {showPreFlightMicModal && (
          <PreFlightMicCheckModal
            isOpen={showPreFlightMicModal}
            onClose={() => {
              setShowPreFlightMicModal(false);
              setPendingMicSlotForCheck(null);
            }}
            onProceedToMic={() => {
              try {
                localStorage.setItem(APP_LOCAL_KEYS.MIC_CHECKED, '1');
                sessionStorage.removeItem(APP_LOCAL_KEYS.MIC_CHECKED);
              } catch {}
              const slot = pendingMicSlotForCheck;
              setPendingMicSlotForCheck(null);
              if (slot) handleTakeMic(slot, true);
            }}
          />
        )}

        {showMobileBottomSheet && (
          <MobileBottomSheet
            isOpen={showMobileBottomSheet}
            onClose={() => setShowMobileBottomSheet(false)}
            batterySaver={batterySaver}
            onToggleBatterySaver={handleToggleBatterySaver}
            actions={
              [
                {
                  id: 'room-search',
                  label: 'البحث في الغرفة',
                  subtitle: 'ابحث بالكلمة أو باسم العضو',
                  icon: <Search className="w-4 h-4 text-sky-400" />,
                  tone: 'indigo',
                  onClick: () => setShowRoomSearchModal(true)
                },
                {
                  id: 'room-polls',
                  label: 'استطلاعات الغرفة',
                  subtitle: 'تصويت مباشر للأعضاء',
                  icon: <BarChart3 className="w-4 h-4 text-indigo-400" />,
                  badge: roomPolls.filter((p) => !p.isClosed).length || undefined,
                  tone: 'indigo',
                  onClick: () => setShowRoomPollsModal(true)
                },
                {
                  id: 'raise-hand',
                  label: 'طابور طلب المايك',
                  subtitle: 'ارفع يدك أو أدر المتحدثين',
                  icon: <Hand className="w-4 h-4 text-amber-400" />,
                  badge: raiseHandQueue.length || undefined,
                  tone: 'amber',
                  onClick: () => setShowRaiseHandModal(true)
                },
                ...(Boolean(watchTogetherState?.videoId) ||
                currentUser.role === 'hassan' ||
                hasUserPermission(currentUser, 'canWatchTogether')
                  ? [
                      {
                        id: 'watch-together',
                        label: 'المشاهدة الجماعية',
                        subtitle: watchTogetherState?.videoId
                          ? 'فتح البث المتزامن الحالي'
                          : 'مزامنة فيديو يوتيوب للغرفة',
                        icon: <Tv className="w-4 h-4 text-rose-400" />,
                        tone: 'rose' as const,
                        onClick: () => {
                          setWatchTogetherFolded(false);
                          setShowWatchTogetherModal(true);
                        }
                      }
                    ]
                  : []),
                {
                  id: 'games-economy',
                  label: 'الألعاب والاقتصاد',
                  subtitle: 'المهام، العجلة، المتجر واللوحة',
                  icon: <Gamepad2 className="w-4 h-4 text-emerald-400" />,
                  tone: 'emerald',
                  onClick: () => setShowGamesEconomyHub(true)
                },
                {
                  id: 'pm-privacy',
                  label: 'خصوصية الخاص وPIN',
                  subtitle: 'قفل الرسائل وإخفاء القراءة',
                  icon: <Shield className="w-4 h-4 text-amber-300" />,
                  tone: 'default',
                  onClick: () => setShowPmPrivacyModal(true)
                },
                {
                  id: 'account-security',
                  label: 'أمان الحساب والجلسات',
                  subtitle: 'الجلسات النشطة وسؤال الأمان',
                  icon: <ShieldCheck className="w-4 h-4 text-emerald-300" />,
                  tone: 'emerald',
                  onClick: () => setShowAccountSecurityModal(true)
                }
              ] satisfies BottomSheetActionItem[]
            }
          />
        )}

        {showPmMediaVaultModal && (
          <PmMediaVaultModal
            isOpen={showPmMediaVaultModal}
            onClose={() => setShowPmMediaVaultModal(false)}
            partnerName={
              selectedPmUser ? getUserDisplayName(selectedPmUser.username, selectedPmUser.displayName) : ''
            }
            messages={activePmThreadMessages}
            onPreviewMedia={(url, type) =>
              setActiveMediaViewer({
                url,
                type,
                title: selectedPmUser?.username || 'الخاص'
              })
            }
          />
        )}

        {showPmPrivacyModal && (
          <PmPrivacyAndLockModal
            isOpen={showPmPrivacyModal}
            onClose={() => setShowPmPrivacyModal(false)}
            username={currentUser.username}
            pmPrivacyMode={pmPrivacyMode}
            hideTypingAndRead={hideTypingAndRead}
            onSavePreferences={({ pmPrivacyMode: nextMode, hideTypingAndRead: nextHide }) => {
              const nextDisabled = nextMode === 'none';
              setPmPrivacyMode(nextMode);
              setIsPmDisabled(nextDisabled);
              setHideTypingAndRead(nextHide);
              setCurrentUser((prev) =>
                prev ? { ...prev, isPmDisabled: nextDisabled, pmPrivacyMode: nextMode } : prev
              );
              socket?.emit('updateUserPreferences', {
                pmPrivacyMode: nextMode,
                hideTypingAndRead: nextHide
              });
              showToast('تم حفظ إعدادات خصوصية الخاص 🔒', 'success');
            }}
          />
        )}

        {pmChatPinModal && (
          <PerChatPmPinModal
            isOpen={true}
            mode={pmChatPinModal.mode}
            myUsername={currentUser.username}
            partnerUsername={pmChatPinModal.partner.username}
            partnerDisplayName={getUserDisplayName(
              pmChatPinModal.partner.username,
              pmChatPinModal.partner.displayName
            )}
            onUnlocked={() => {
              const partner = pmChatPinModal.partner;
              const lowKey = partner.username.trim().toLowerCase();
              setUnlockedPmChats((prev) => ({ ...prev, [lowKey]: true }));
              setSelectedPmUser(partner);
              clearUnreadForPartner(partner.username);
            }}
            onPinChanged={() => {
              setPmPinVersion((v) => v + 1);
              showToast('تم تحديث قفل المحادثة بنجاح 🔒', 'success');
            }}
            onClose={() => setPmChatPinModal(null)}
          />
        )}

        {Boolean(pendingPmDeleteMsg) && (
          <PmDeleteChoiceModal
            isOpen={true}
            canDeleteForEveryone={Boolean(
              pendingPmDeleteMsg &&
                (pendingPmDeleteMsg.fromUsername.toLowerCase() === currentUser.username.toLowerCase() ||
                  currentUser.role === 'hassan')
            )}
            onClose={() => setPendingPmDeleteMsg(null)}
            onDeleteForSelf={() =>
              pendingPmDeleteMsg && executeDeletePrivateMessage(pendingPmDeleteMsg, true)
            }
            onDeleteForEveryone={() =>
              pendingPmDeleteMsg && executeDeletePrivateMessage(pendingPmDeleteMsg, false)
            }
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {showGamesEconomyHub && (
          <GamesAndEconomyHub
            isOpen={showGamesEconomyHub}
            onClose={() => setShowGamesEconomyHub(false)}
            socket={socket}
            currentUser={currentUser}
            roomUsers={rosterUsers}
            initialTab={gamesHubInitialTab}
            starredMessages={starredMessages}
            onToggleStarMessage={toggleStarMessage}
            onSendChatMessage={(text) => {
              if (!socket?.connected) {
                showToast('الاتصال بالخادم غير متاح حالياً لإرسال الرسالة.', 'error');
                return;
              }
              socket.emit('chatMessage', { text });
            }}
            onClearLocalChat={handleClearLocalChat}
            onExportChat={handleExportChat}
            onShowToast={showToast}
          />
        )}
        {showAccountSecurityModal && (
          <AccountSecurityModal
            isOpen={showAccountSecurityModal}
            onClose={() => setShowAccountSecurityModal(false)}
            socket={socket}
            username={currentUser.username}
          />
        )}
      </Suspense>
    </>
  );
};
