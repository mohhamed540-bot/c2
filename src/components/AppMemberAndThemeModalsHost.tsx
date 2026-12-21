import React, { Suspense } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  ChatRoom,
  FilterAlertItem,
  ProfileVisitorRecord,
  StoryItem,
  User
} from '../types/chat';
import type { CustomThemePreset, ThemeFullStyle } from '../constants/themeStyles';
import type { EmblemsConfig } from '../utils/emblemsSystem';
import {
  resolveMemberBgUrl,
  type MembershipDesignCatalog
} from '../constants/membershipDesigns';
import { seedBgAspect } from '../utils/bgDimensionsCache';
import {
  formatUploadDestinationNotice,
  uploadMediaWithProgress
} from '../utils/connectionKeepAlive';
import type { UploadImagePurpose } from '../utils/mediaCompressor';
import { sounds } from '../utils/soundEffects';
import { saveUserPrefs } from '../utils/userPrefsStorage';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { StoryUploadProgressOverlay } from './TransientUiWidgets';
import type { VoiceNoteData } from './VoiceNoteModule';
import type { GiftReceivedInfo } from './RoomAndMemberModals';

const ThemeAndWallpaperCenter = lazyWithRetry(() =>
  import('./ThemeAndWallpaperCenter').then((m) => ({ default: m.ThemeAndWallpaperCenter }))
);
const SystemDiagnosticsModal = lazyWithRetry(() =>
  import('./SystemDiagnosticsModal').then((m) => ({ default: m.SystemDiagnosticsModal }))
);
const FilterAlertsModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.FilterAlertsModal }))
);
const MembershipDesignModal = lazyWithRetry(() =>
  import('./MembershipDesignModal').then((m) => ({ default: m.MembershipDesignModal }))
);
const InRoomSettingsModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.InRoomSettingsModal }))
);
const ProfileVisitorsModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.ProfileVisitorsModal }))
);
const StartLiveConfirmModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.StartLiveConfirmModal }))
);
const BannerPickerModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.BannerPickerModal }))
);
const GiftSelectionModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.GiftSelectionModal }))
);
const GiftReceivedModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.GiftReceivedModal }))
);
const StoryCreationModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.StoryCreationModal }))
);
const InstagramStoryViewer = lazyWithRetry(() =>
  import('./InstagramStoryViewer').then((m) => ({ default: m.InstagramStoryViewer }))
);
const ConnectionDetailsModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.ConnectionDetailsModal }))
);
const ExitConfirmModal = lazyWithRetry(() =>
  import('./RoomAndMemberModals').then((m) => ({ default: m.ExitConfirmModal }))
);

export interface AppMemberAndThemeModalsHostProps {
  ModalErrorBoundary: React.ComponentType<{ children: React.ReactNode }>;
  socket: Socket | null;
  isConnected: boolean;
  connectionState: 'connected' | 'reconnecting' | 'disconnected';
  currentUser: User;
  falconIcon: string;
  allConnectedUsers: User[];
  rosterUsers: User[];
  roomsList: ChatRoom[];
  roomSettings: {
    isChatLocked: boolean;
    slowModeSeconds: number;
    isVoiceLocked: boolean;
    showDeletedNotice?: boolean;
    pinnedTopic?: string;
    welcomeMessage?: string;
    welcomeEnabled?: boolean;
  };
  pinnedTopic: string;
  setPinnedTopic: React.Dispatch<React.SetStateAction<string>>;
  curTheme: ThemeFullStyle;
  onlineCount: number;
  bannersReady: boolean;
  getUserBanner: (username: string, fallback?: string) => string | undefined;
  getUserDisplayName: (username: string, fallback?: string) => string;
  openUserProfile: (u: User) => void;
  setSelectedPmUser: React.Dispatch<React.SetStateAction<User | null>>;
  setActiveDrawer: React.Dispatch<
    React.SetStateAction<'none' | 'users' | 'rooms' | 'pm' | 'wall' | 'settings' | 'profile'>
  >;
  setProfileTargetUser: React.Dispatch<React.SetStateAction<User | null>>;
  hasUserPermission: (user: User | null | undefined, permKey: string) => boolean;
  canBroadcastGlobalAppearance: (user: User | null | undefined) => boolean;
  userCanManageRoomSettings: boolean;
  userCanEditRoomBanner: boolean;
  userCanLockRoom: boolean;
  userCanLockVoice: boolean;
  userCanUseAvatarFrame: boolean;
  userCanUseMemberBg: boolean;
  userCanManageMembershipCatalog: boolean;
  // Themes & appearance
  showThemesModal: boolean;
  setShowThemesModal: React.Dispatch<React.SetStateAction<boolean>>;
  activeTheme: string;
  customThemes: CustomThemePreset[];
  handleUpdateTheme: (t: string) => void;
  activeWallpaper: string;
  handleUpdateWallpaper: (w: string) => void;
  fontFamily: string;
  handleUpdateFontFamily: (f: string) => void;
  chatFontSize: 'sm' | 'base' | 'lg' | 'xl';
  handleUpdateFontSize: (size: 'sm' | 'base' | 'lg' | 'xl') => void;
  chatFontWeight: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  handleUpdateFontWeight: (w: 'thin' | 'normal' | 'default' | 'bold' | 'black') => void;
  bubbleStyle: string;
  handleUpdateBubbleStyle: (b: string) => void;
  settingAvatar: string;
  settingNameColor: string;
  handleUpdateNameColor: (c: string) => void;
  settingTextColor: string;
  handleUpdateTextColor: (c: string) => void;
  settingStatusColor: string;
  handleUpdateStatusColor: (c: string) => void;
  eyeComfort: boolean;
  setEyeComfort: React.Dispatch<React.SetStateAction<boolean>>;
  isNightMode: boolean;
  toggleNightMode: () => void;
  isHighContrastMode: boolean;
  toggleHighContrastMode: () => void;
  soundVolume: number;
  setSoundVolume: React.Dispatch<React.SetStateAction<number>>;
  particlesEnabled: boolean;
  setParticlesEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  handleOpenColorStudioWithTheme: (themeId: string) => void;
  handleApplyGlobalAppearance: (args: {
    theme?: string;
    fontFamily?: string;
    fontWeight?: 'thin' | 'normal' | 'default' | 'bold' | 'black';
    wallpaper?: string;
    bubbleStyle?: string;
  }) => void;
  handleApplyThemeBundle: (args: {
    theme: string;
    fontFamily?: string;
    wallpaper?: string;
    bubbleStyle?: string;
    textColor?: string;
    nameColor?: string;
    toastMsg?: string;
  }) => void;
  // Diagnostics, filter alerts, membership, room settings
  showDiagnosticsModal: boolean;
  setShowDiagnosticsModal: React.Dispatch<React.SetStateAction<boolean>>;
  showFilterAlertsModal: boolean;
  setShowFilterAlertsModal: React.Dispatch<React.SetStateAction<boolean>>;
  filterAlertsList: FilterAlertItem[];
  setFilterAlertsList: React.Dispatch<React.SetStateAction<FilterAlertItem[]>>;
  setFilterAlertsCount: React.Dispatch<React.SetStateAction<number>>;
  showMembershipDesignModal: boolean;
  setShowMembershipDesignModal: React.Dispatch<React.SetStateAction<boolean>>;
  membershipDesignCatalog: MembershipDesignCatalog;
  isRoomSettingsModalOpen: boolean;
  setIsRoomSettingsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  // Visitors, live confirm, banner picker, gifts
  showProfileVisitorsModal: boolean;
  setShowProfileVisitorsModal: React.Dispatch<React.SetStateAction<boolean>>;
  profileVisitorsList: ProfileVisitorRecord[];
  showStartLiveConfirm: boolean;
  setShowStartLiveConfirm: React.Dispatch<React.SetStateAction<boolean>>;
  liveFacingMode: 'user' | 'environment';
  setLiveFacingMode: React.Dispatch<React.SetStateAction<'user' | 'environment'>>;
  handleStartLiveBroadcast: () => void;
  showBannerPickerModal: boolean;
  setShowBannerPickerModal: React.Dispatch<React.SetStateAction<boolean>>;
  bannerPickerTargetUser: User | null;
  setBannerPickerTargetUser: React.Dispatch<React.SetStateAction<User | null>>;
  emblemsConfig: EmblemsConfig;
  customBannerUrlInput: string;
  setCustomBannerUrlInput: React.Dispatch<React.SetStateAction<string>>;
  handleFileUpload: (
    e: React.ChangeEvent<HTMLInputElement>,
    callback: (url: string) => void,
    compressionOptions?: { purpose?: UploadImagePurpose }
  ) => Promise<void>;
  giftModalTarget: User | null;
  setGiftModalTarget: React.Dispatch<React.SetStateAction<User | null>>;
  selectedGiftId: string;
  setSelectedGiftId: React.Dispatch<React.SetStateAction<string>>;
  giftDedicationMessage: string;
  setGiftDedicationMessage: React.Dispatch<React.SetStateAction<string>>;
  giftReceivedAlert: GiftReceivedInfo | null;
  setGiftReceivedAlert: React.Dispatch<React.SetStateAction<GiftReceivedInfo | null>>;
  // Stories
  isStoryUploading: boolean;
  setIsStoryUploading: React.Dispatch<React.SetStateAction<boolean>>;
  storyUploadAbortRef: React.MutableRefObject<AbortController | null>;
  isCreatingStory: boolean;
  setIsCreatingStory: React.Dispatch<React.SetStateAction<boolean>>;
  storyMediaUrl: string;
  setStoryMediaUrl: React.Dispatch<React.SetStateAction<string>>;
  storyMediaType: 'image' | 'video';
  storyCaption: string;
  setStoryCaption: React.Dispatch<React.SetStateAction<string>>;
  handlePublishStory: () => void;
  storiesList: StoryItem[];
  activeStoryViewer: StoryItem | null;
  setActiveStoryViewer: React.Dispatch<React.SetStateAction<StoryItem | null>>;
  setShowStoryComments: React.Dispatch<React.SetStateAction<boolean>>;
  sendPrivateMessageResilient: (
    targetUser: User,
    opts: {
      text?: string;
      mediaUrl?: string;
      voiceNote?: VoiceNoteData;
      replyTo?: { id: string; username: string; text: string };
      selfDestructSeconds?: number;
      shortcutsExpanded?: boolean;
    }
  ) => void;
  openAppConfirm: (title: string, message: string, onConfirm: () => void) => void;
  handleDownloadMedia: (url: string, filename?: string) => void;
  // Connection & Exit
  showConnectionDetailsModal: boolean;
  setShowConnectionDetailsModal: React.Dispatch<React.SetStateAction<boolean>>;
  requestExitConfirmation: () => void;
  showExitConfirmModal: boolean;
  setShowExitConfirmModal: React.Dispatch<React.SetStateAction<boolean>>;
  exitConfirmSource: 'back' | 'manual';
  handleExitChat: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AppMemberAndThemeModalsHost: React.FC<AppMemberAndThemeModalsHostProps> = (props) => {
  const {
    ModalErrorBoundary,
    socket,
    isConnected,
    connectionState,
    currentUser,
    falconIcon,
    allConnectedUsers,
    rosterUsers,
    roomsList,
    roomSettings,
    pinnedTopic,
    setPinnedTopic,
    curTheme,
    onlineCount,
    bannersReady,
    getUserBanner,
    getUserDisplayName,
    openUserProfile,
    setSelectedPmUser,
    setActiveDrawer,
    setProfileTargetUser,
    hasUserPermission,
    canBroadcastGlobalAppearance,
    userCanManageRoomSettings,
    userCanEditRoomBanner,
    userCanLockRoom,
    userCanLockVoice,
    userCanUseAvatarFrame,
    userCanUseMemberBg,
    userCanManageMembershipCatalog,
    showThemesModal,
    setShowThemesModal,
    activeTheme,
    customThemes,
    handleUpdateTheme,
    activeWallpaper,
    handleUpdateWallpaper,
    fontFamily,
    handleUpdateFontFamily,
    chatFontSize,
    handleUpdateFontSize,
    chatFontWeight,
    handleUpdateFontWeight,
    bubbleStyle,
    handleUpdateBubbleStyle,
    settingAvatar,
    settingNameColor,
    handleUpdateNameColor,
    settingTextColor,
    handleUpdateTextColor,
    settingStatusColor,
    handleUpdateStatusColor,
    eyeComfort,
    setEyeComfort,
    isNightMode,
    toggleNightMode,
    isHighContrastMode,
    toggleHighContrastMode,
    soundVolume,
    setSoundVolume,
    particlesEnabled,
    setParticlesEnabled,
    handleOpenColorStudioWithTheme,
    handleApplyGlobalAppearance,
    handleApplyThemeBundle,
    showDiagnosticsModal,
    setShowDiagnosticsModal,
    showFilterAlertsModal,
    setShowFilterAlertsModal,
    filterAlertsList,
    setFilterAlertsList,
    setFilterAlertsCount,
    showMembershipDesignModal,
    setShowMembershipDesignModal,
    membershipDesignCatalog,
    isRoomSettingsModalOpen,
    setIsRoomSettingsModalOpen,
    showProfileVisitorsModal,
    setShowProfileVisitorsModal,
    profileVisitorsList,
    showStartLiveConfirm,
    setShowStartLiveConfirm,
    liveFacingMode,
    setLiveFacingMode,
    handleStartLiveBroadcast,
    showBannerPickerModal,
    setShowBannerPickerModal,
    bannerPickerTargetUser,
    setBannerPickerTargetUser,
    emblemsConfig,
    customBannerUrlInput,
    setCustomBannerUrlInput,
    handleFileUpload,
    giftModalTarget,
    setGiftModalTarget,
    selectedGiftId,
    setSelectedGiftId,
    giftDedicationMessage,
    setGiftDedicationMessage,
    giftReceivedAlert,
    setGiftReceivedAlert,
    isStoryUploading,
    setIsStoryUploading,
    storyUploadAbortRef,
    isCreatingStory,
    setIsCreatingStory,
    storyMediaUrl,
    setStoryMediaUrl,
    storyMediaType,
    storyCaption,
    setStoryCaption,
    handlePublishStory,
    storiesList,
    activeStoryViewer,
    setActiveStoryViewer,
    setShowStoryComments,
    sendPrivateMessageResilient,
    openAppConfirm,
    handleDownloadMedia,
    showConnectionDetailsModal,
    setShowConnectionDetailsModal,
    requestExitConfirmation,
    showExitConfirmModal,
    setShowExitConfirmModal,
    exitConfirmSource,
    handleExitChat,
    showToast
  } = props;

  return (
    <>
      {showThemesModal && (
        <ModalErrorBoundary>
          <Suspense
            fallback={
              <div
                className="fixed inset-0 z-[9985] flex items-center justify-center bg-black/70 text-amber-300 text-xs font-bold"
                dir="rtl"
              >
                جاري فتح الثيمات والخلفيات... 🎨
              </div>
            }
          >
            <ThemeAndWallpaperCenter
              isOpen={showThemesModal}
              onClose={() => setShowThemesModal(false)}
              activeTheme={activeTheme}
              customThemes={customThemes}
              onChangeTheme={handleUpdateTheme}
              activeWallpaper={activeWallpaper}
              onChangeWallpaper={handleUpdateWallpaper}
              fontFamily={fontFamily}
              onChangeFontFamily={handleUpdateFontFamily}
              chatFontSize={chatFontSize}
              onChangeFontSize={handleUpdateFontSize}
              chatFontWeight={chatFontWeight}
              onChangeFontWeight={handleUpdateFontWeight}
              bubbleStyle={bubbleStyle}
              onChangeBubbleStyle={handleUpdateBubbleStyle}
              nameColor={settingNameColor}
              onChangeNameColor={handleUpdateNameColor}
              textColor={settingTextColor}
              onChangeTextColor={handleUpdateTextColor}
              statusColor={settingStatusColor}
              onChangeStatusColor={handleUpdateStatusColor}
              eyeComfort={eyeComfort}
              onToggleEyeComfort={() => {
                const next = !eyeComfort;
                setEyeComfort(next);
                saveUserPrefs({ eyeComfort: next });
              }}
              isNightMode={isNightMode}
              onToggleNightMode={toggleNightMode}
              isHighContrastMode={isHighContrastMode}
              onToggleHighContrastMode={toggleHighContrastMode}
              soundVolume={soundVolume}
              onChangeSoundVolume={(v) => {
                setSoundVolume(v);
                sounds.setMasterVolume(v / 100);
                saveUserPrefs({ soundVolume: v });
              }}
              particlesEnabled={particlesEnabled}
              onToggleParticles={() => {
                const next = !particlesEnabled;
                setParticlesEnabled(next);
                saveUserPrefs({ particles: next });
              }}
              currentUserRole={currentUser?.role}
              canBroadcastGlobal={canBroadcastGlobalAppearance(currentUser)}
              canManageColorStudio={Boolean(
                currentUser && (currentUser.role === 'hassan' || hasUserPermission(currentUser, 'canManageColors'))
              )}
              onEditThemeInStudio={handleOpenColorStudioWithTheme}
              onApplyGlobalAppearance={handleApplyGlobalAppearance}
              onApplyThemeBundle={handleApplyThemeBundle}
              onShowToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showDiagnosticsModal && (
        <ModalErrorBoundary>
          <Suspense
            fallback={
              <div
                className="fixed inset-0 z-[9985] flex items-center justify-center bg-black/70 text-amber-300 text-xs font-bold"
                dir="rtl"
              >
                جاري فحص مؤشرات النظام... 📊
              </div>
            }
          >
            <SystemDiagnosticsModal
              isOpen={showDiagnosticsModal}
              onClose={() => setShowDiagnosticsModal(false)}
              onlineCount={onlineCount}
              currentRoom={currentUser?.room || 'الغرفة العامة'}
              socketConnected={isConnected}
              onShowToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showFilterAlertsModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <FilterAlertsModal
              onClose={() => setShowFilterAlertsModal(false)}
              filterAlertsList={filterAlertsList}
              setFilterAlertsList={setFilterAlertsList}
              setFilterAlertsCount={setFilterAlertsCount}
              socket={socket}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {currentUser && showMembershipDesignModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <MembershipDesignModal
              isOpen={showMembershipDesignModal}
              onClose={() => setShowMembershipDesignModal(false)}
              username={currentUser.username}
              displayName={currentUser.displayName}
              avatarUrl={settingAvatar || currentUser.avatarUrl || falconIcon}
              statusQuote={currentUser.statusQuote}
              statusColor={settingStatusColor}
              flag={currentUser.flag}
              currentFrame={currentUser.avatarFrame || ''}
              currentBg={currentUser.memberBg || currentUser.profileBg || ''}
              canUseAvatarFrame={userCanUseAvatarFrame}
              canUseMemberBg={userCanUseMemberBg}
              canManageCatalog={userCanManageMembershipCatalog}
              catalog={membershipDesignCatalog}
              userPoints={currentUser.points || 0}
              userRole={currentUser.role}
              onUploadImage={async (file, options) => {
                try {
                  const purpose = options?.purpose || 'avatar';
                  const res = await uploadMediaWithProgress(file, undefined, { purpose }, options?.signal);
                  if (res?.url && !options?.silent) {
                    const label =
                      purpose === 'frame' ? 'الإطار' : purpose === 'memberBg' ? 'الخلفية' : 'الصورة';
                    const notice = formatUploadDestinationNotice(res, label);
                    showToast(notice.text, notice.type);
                  }
                  return res?.url
                    ? {
                        url: res.url,
                        originalSize: res.originalSize,
                        size: res.size,
                        wasCompressed: res.wasCompressed
                      }
                    : null;
                } catch (err: unknown) {
                  if (err instanceof Error && err.name === 'AbortError') {
                    throw err;
                  }
                  if (!options?.silent) {
                    showToast(
                      err instanceof Error && err.message ? err.message : 'فشل الرفع، حاول بعد قليل',
                      'error'
                    );
                  }
                  return null;
                }
              }}
              onSaveFrame={(frameValue) => {
                if (!userCanUseAvatarFrame) {
                  showToast('ليس لديك صلاحية استخدام أو تغيير إطار الصورة الشخصية 🔒', 'error');
                  return;
                }
                socket?.emit('updateMembershipDesign', { avatarFrame: frameValue });
              }}
              onSaveBg={(bgValue, aspectRatio) => {
                if (!userCanUseMemberBg) {
                  showToast('ليس لديك صلاحية تغيير خلفية العضوية والبروفايل 🔒', 'error');
                  return;
                }
                const resolved = resolveMemberBgUrl(bgValue);
                if (resolved && typeof aspectRatio === 'number') {
                  seedBgAspect(resolved, aspectRatio);
                }
                socket?.emit('updateMembershipDesign', { memberBg: bgValue, memberBgAspect: aspectRatio });
              }}
              onAddCatalogFrame={(name, imageUrl, applyToSelf) => {
                socket?.emit('addCatalogFrame', { name, imageUrl, applyToSelf });
              }}
              onAddCatalogFramesBatch={(items, applyToSelf) => {
                socket?.emit('addCatalogFramesBatch', { items, applyToSelf });
              }}
              onAddCatalogBg={(name, imageUrl, applyToSelf, aspectRatio) => {
                if (imageUrl && typeof aspectRatio === 'number') {
                  seedBgAspect(imageUrl, aspectRatio);
                }
                socket?.emit('addCatalogBg', { name, imageUrl, applyToSelf, aspectRatio });
              }}
              onAddCatalogBgsBatch={(items, applyToSelf) => {
                items.forEach((it) => {
                  if (it.imageUrl && typeof it.aspectRatio === 'number') {
                    seedBgAspect(it.imageUrl, it.aspectRatio);
                  }
                });
                socket?.emit('addCatalogBgsBatch', { items, applyToSelf });
              }}
              onDeleteCatalogFrame={(id) => {
                socket?.emit('deleteCatalogFrame', { id });
              }}
              onDeleteCatalogBg={(id) => {
                socket?.emit('deleteCatalogBg', { id });
              }}
              onRestoreDefaultPresets={(kind) => {
                socket?.emit('restoreDefaultCatalogPresets', { kind });
              }}
              onShowToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {isRoomSettingsModalOpen &&
        (userCanManageRoomSettings ||
          userCanEditRoomBanner ||
          userCanLockRoom ||
          userCanLockVoice ||
          hasUserPermission(currentUser, 'canSetSlowMode')) && (
          <ModalErrorBoundary>
            <Suspense fallback={null}>
              <InRoomSettingsModal
                onClose={() => setIsRoomSettingsModalOpen(false)}
                currentUser={currentUser}
                roomsList={roomsList}
                roomSettings={roomSettings}
                pinnedTopic={pinnedTopic}
                userCanManageRoomSettings={userCanManageRoomSettings}
                userCanEditRoomBanner={userCanEditRoomBanner}
                canLockChat={userCanLockRoom}
                canLockVoice={userCanLockVoice}
                canSetSlowMode={hasUserPermission(currentUser, 'canSetSlowMode')}
                socket={socket}
                setPinnedTopic={setPinnedTopic}
                showToast={showToast}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

      {showProfileVisitorsModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <ProfileVisitorsModal
              onClose={() => setShowProfileVisitorsModal(false)}
              curTheme={curTheme}
              profileVisitorsList={profileVisitorsList}
              allConnectedUsers={allConnectedUsers}
              rosterUsers={rosterUsers}
              bannersReady={bannersReady}
              getUserBanner={getUserBanner}
              getUserDisplayName={getUserDisplayName}
              openUserProfile={openUserProfile}
              onOpenPm={(visitorUser) => {
                setSelectedPmUser(visitorUser);
                setActiveDrawer('pm');
              }}
              socket={socket}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showStartLiveConfirm && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <StartLiveConfirmModal
              onClose={() => setShowStartLiveConfirm(false)}
              curTheme={curTheme}
              currentRoom={currentUser?.room}
              liveFacingMode={liveFacingMode}
              setLiveFacingMode={setLiveFacingMode}
              handleStartLiveBroadcast={handleStartLiveBroadcast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showBannerPickerModal && bannerPickerTargetUser && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <BannerPickerModal
              onClose={() => setShowBannerPickerModal(false)}
              curTheme={curTheme}
              targetUser={bannerPickerTargetUser}
              setBannerPickerTargetUser={setBannerPickerTargetUser}
              setProfileTargetUser={setProfileTargetUser}
              emblemsConfig={emblemsConfig}
              customBannerUrlInput={customBannerUrlInput}
              setCustomBannerUrlInput={setCustomBannerUrlInput}
              handleFileUpload={handleFileUpload}
              socket={socket}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {giftModalTarget && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <GiftSelectionModal
              onClose={() => setGiftModalTarget(null)}
              curTheme={curTheme}
              giftModalTarget={giftModalTarget}
              emblemsConfig={emblemsConfig}
              selectedGiftId={selectedGiftId}
              setSelectedGiftId={setSelectedGiftId}
              giftDedicationMessage={giftDedicationMessage}
              setGiftDedicationMessage={setGiftDedicationMessage}
              socket={socket}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {giftReceivedAlert && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <GiftReceivedModal
              giftReceivedAlert={giftReceivedAlert}
              onClose={() => setGiftReceivedAlert(null)}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {isStoryUploading && (
        <StoryUploadProgressOverlay
          onCancel={() => {
            storyUploadAbortRef.current?.abort();
            setIsStoryUploading(false);
          }}
        />
      )}

      {isCreatingStory && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <StoryCreationModal
              storyMediaUrl={storyMediaUrl}
              storyMediaType={storyMediaType}
              storyCaption={storyCaption}
              setStoryCaption={setStoryCaption}
              onCancel={() => {
                setIsCreatingStory(false);
                setStoryMediaUrl('');
                setStoryCaption('');
              }}
              onPublish={handlePublishStory}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {Boolean(activeStoryViewer) && (
        <Suspense fallback={null}>
          <InstagramStoryViewer
            isOpen={true}
            stories={storiesList}
            initialStoryId={activeStoryViewer?.id || null}
            currentUsername={currentUser.username}
            onClose={() => {
              setActiveStoryViewer(null);
              setShowStoryComments(false);
            }}
            onLikeStory={(storyId) => socket?.emit('likeStory', { storyId })}
            onMarkViewed={(storyId) => socket?.emit('markStoryViewed', { storyId })}
            onSaveHighlight={(storyId, title) => {
              socket?.emit('saveStoryHighlight', { storyId, title });
              showToast('تم حفظ الخاطرة في الأرشيف المميز ⭐', 'success');
            }}
            onQuickReplyPm={(targetUsername, text, story) => {
              const target =
                rosterUsers.find((u) => u.username.toLowerCase() === targetUsername.toLowerCase()) ||
                allConnectedUsers.find((u) => u.username.toLowerCase() === targetUsername.toLowerCase()) || {
                  id: `story-${targetUsername}`,
                  username: targetUsername,
                  displayName: story.displayName || targetUsername,
                  room: currentUser.room,
                  avatarSeed: targetUsername,
                  statusQuote: '',
                  flag: story.flag || '🇸🇦',
                  role: 'member' as const,
                  likes: 0,
                  points: 0,
                  isVoice: false,
                  micSlot: null,
                  isMuted: false,
                  isTextMuted: false,
                  isSpeaking: false,
                  joinedAt: Date.now()
                };
              sendPrivateMessageResilient(target, { text: `[رد على قصتك]: ${text}` });
              showToast('تم إرسال الرد السريع للخاص ✅', 'success');
            }}
            canModerate={Boolean(
              currentUser &&
                (currentUser.role === 'hassan' || hasUserPermission(currentUser, 'canDeleteWallPost'))
            )}
            onDeleteStory={(storyId) => {
              openAppConfirm('حذف الخاطرة', 'هل أنت متأكد من حذف هذه الخاطرة نهائياً؟', () => {
                socket?.emit('deleteStory', { storyId });
                setActiveStoryViewer(null);
                showToast('تم حذف الخاطرة بنجاح 🗑️', 'info');
              });
            }}
            onDownloadStory={(st) =>
              handleDownloadMedia(
                st.mediaUrl,
                `story-${st.username}-${st.mediaType === 'video' ? 'video.mp4' : 'image.jpg'}`
              )
            }
          />
        </Suspense>
      )}

      {showConnectionDetailsModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <ConnectionDetailsModal
              onClose={() => setShowConnectionDetailsModal(false)}
              connectionState={connectionState}
              currentUser={currentUser}
              socket={socket}
              onExitChat={() => {
                setShowConnectionDetailsModal(false);
                requestExitConfirmation();
              }}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showExitConfirmModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <ExitConfirmModal
              triggerSource={exitConfirmSource}
              onStay={() => setShowExitConfirmModal(false)}
              onConfirmExit={() => {
                setShowExitConfirmModal(false);
                handleExitChat();
              }}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}
    </>
  );
};
