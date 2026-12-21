import React, { Suspense } from 'react';
import type { Socket } from 'socket.io-client';
import type { User } from '../types/chat';
import type { AudioMeshManager, SharedMusicState, SmartIsolationStatus } from '../utils/audioMesh';
import type {
  AlertSoundId,
  JoinSoundId,
  MentionSoundId,
  MessageSoundId,
  PrivateSoundId
} from '../utils/soundEffects';
import type { RevealedNicksInfo } from './AudioAlertsAndRevealModals';
import type { FloatingMediaItem } from './FloatingMediaPlayer';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const SoundAlertsModal = lazyWithRetry(() =>
  import('./AudioAlertsAndRevealModals').then((m) => ({ default: m.SoundAlertsModal }))
);
const BroadcastAlertModal = lazyWithRetry(() =>
  import('./AudioAlertsAndRevealModals').then((m) => ({ default: m.BroadcastAlertModal }))
);
const RevealedNicksModal = lazyWithRetry(() =>
  import('./AudioAlertsAndRevealModals').then((m) => ({ default: m.RevealedNicksModal }))
);
const MicActionModal = lazyWithRetry(() =>
  import('./AudioAlertsAndRevealModals').then((m) => ({ default: m.MicActionModal }))
);
const MediaLightboxModal = lazyWithRetry(() =>
  import('./AudioAlertsAndRevealModals').then((m) => ({ default: m.MediaLightboxModal }))
);

export interface AppAudioAndMediaModalsHostProps {
  ModalErrorBoundary: React.ComponentType<{ children: React.ReactNode }>;
  socket: Socket | null;
  currentUser: User;
  audioManager: AudioMeshManager | null;
  smartIsolationStatus: SmartIsolationStatus;
  sharedMusicState: SharedMusicState;
  userCanPullMic: boolean;
  hasUserPermission: (user: User | null | undefined, permKey: string) => boolean;
  showSoundModal: boolean;
  setShowSoundModal: React.Dispatch<React.SetStateAction<boolean>>;
  soundsMuted: boolean;
  setSoundsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  testingSequence: boolean;
  handlePlayToneSequence: () => void;
  activePlayingSound: 'alert' | 'private' | 'mention' | 'msg' | 'join' | null;
  setActivePlayingSound: React.Dispatch<
    React.SetStateAction<'alert' | 'private' | 'mention' | 'msg' | 'join' | null>
  >;
  selectedAlertSound: AlertSoundId;
  setSelectedAlertSound: React.Dispatch<React.SetStateAction<AlertSoundId>>;
  selectedPrivateSound: PrivateSoundId;
  setSelectedPrivateSound: React.Dispatch<React.SetStateAction<PrivateSoundId>>;
  selectedMentionSound: MentionSoundId;
  setSelectedMentionSound: React.Dispatch<React.SetStateAction<MentionSoundId>>;
  selectedMsgSound: MessageSoundId;
  setSelectedMsgSound: React.Dispatch<React.SetStateAction<MessageSoundId>>;
  selectedJoinSound: JoinSoundId;
  setSelectedJoinSound: React.Dispatch<React.SetStateAction<JoinSoundId>>;
  notificationPermission: NotificationPermission | 'unsupported';
  setNotificationPermission: React.Dispatch<React.SetStateAction<NotificationPermission | 'unsupported'>>;
  showBroadcastModal: boolean;
  setShowBroadcastModal: React.Dispatch<React.SetStateAction<boolean>>;
  broadcastAlertText: string;
  setBroadcastAlertText: React.Dispatch<React.SetStateAction<string>>;
  handleSendBroadcastAlert: () => void;
  showRevealedNicksModal: boolean;
  setShowRevealedNicksModal: React.Dispatch<React.SetStateAction<boolean>>;
  revealedNicksData: RevealedNicksInfo | null;
  handleAdminAction: (action: string, targetUsername: string, value?: unknown, reason?: string) => void;
  micActionSlot: { slotNumber: number; slotUser: User | null } | null;
  setMicActionSlot: React.Dispatch<React.SetStateAction<{ slotNumber: number; slotUser: User | null } | null>>;
  handleDropMic: () => void;
  handleToggleMicMuteUnified: () => void;
  handleToggleSmartEchoIsolation: () => void;
  handleOpenMusicPicker: () => void;
  openUserProfile: (u: User) => void;
  activeMediaViewer: { url: string; type: 'image' | 'video'; title?: string } | null;
  setActiveMediaViewer: React.Dispatch<
    React.SetStateAction<{ url: string; type: 'image' | 'video'; title?: string } | null>
  >;
  isFullscreenMedia: boolean;
  setIsFullscreenMedia: React.Dispatch<React.SetStateAction<boolean>>;
  lightboxMediaError: boolean;
  setLightboxMediaError: (hasError: boolean) => void;
  handleStartFloatingVideo: (videoData: FloatingMediaItem) => void;
  handleDownloadMedia: (url: string, filename?: string) => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AppAudioAndMediaModalsHost: React.FC<AppAudioAndMediaModalsHostProps> = ({
  ModalErrorBoundary,
  socket,
  currentUser,
  audioManager,
  smartIsolationStatus,
  sharedMusicState,
  userCanPullMic,
  hasUserPermission,
  showSoundModal,
  setShowSoundModal,
  soundsMuted,
  setSoundsMuted,
  testingSequence,
  handlePlayToneSequence,
  activePlayingSound,
  setActivePlayingSound,
  selectedAlertSound,
  setSelectedAlertSound,
  selectedPrivateSound,
  setSelectedPrivateSound,
  selectedMentionSound,
  setSelectedMentionSound,
  selectedMsgSound,
  setSelectedMsgSound,
  selectedJoinSound,
  setSelectedJoinSound,
  notificationPermission,
  setNotificationPermission,
  showBroadcastModal,
  setShowBroadcastModal,
  broadcastAlertText,
  setBroadcastAlertText,
  handleSendBroadcastAlert,
  showRevealedNicksModal,
  setShowRevealedNicksModal,
  revealedNicksData,
  handleAdminAction,
  micActionSlot,
  setMicActionSlot,
  handleDropMic,
  handleToggleMicMuteUnified,
  handleToggleSmartEchoIsolation,
  handleOpenMusicPicker,
  openUserProfile,
  activeMediaViewer,
  setActiveMediaViewer,
  isFullscreenMedia,
  setIsFullscreenMedia,
  lightboxMediaError,
  setLightboxMediaError,
  handleStartFloatingVideo,
  handleDownloadMedia,
  showToast
}) => {
  return (
    <>
      {showSoundModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <SoundAlertsModal
              onClose={() => setShowSoundModal(false)}
              soundsMuted={soundsMuted}
              setSoundsMuted={setSoundsMuted}
              testingSequence={testingSequence}
              handlePlayToneSequence={handlePlayToneSequence}
              activePlayingSound={activePlayingSound}
              setActivePlayingSound={setActivePlayingSound}
              selectedAlertSound={selectedAlertSound}
              setSelectedAlertSound={setSelectedAlertSound}
              selectedPrivateSound={selectedPrivateSound}
              setSelectedPrivateSound={setSelectedPrivateSound}
              selectedMentionSound={selectedMentionSound}
              setSelectedMentionSound={setSelectedMentionSound}
              selectedMsgSound={selectedMsgSound}
              setSelectedMsgSound={setSelectedMsgSound}
              selectedJoinSound={selectedJoinSound}
              setSelectedJoinSound={setSelectedJoinSound}
              notificationPermission={notificationPermission}
              setNotificationPermission={setNotificationPermission}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showBroadcastModal && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <BroadcastAlertModal
              onClose={() => {
                setShowBroadcastModal(false);
                setBroadcastAlertText('');
              }}
              broadcastAlertText={broadcastAlertText}
              setBroadcastAlertText={setBroadcastAlertText}
              handleSendBroadcastAlert={handleSendBroadcastAlert}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {showRevealedNicksModal && revealedNicksData && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <RevealedNicksModal
              data={revealedNicksData}
              onClose={() => setShowRevealedNicksModal(false)}
              onRevealTarget={(targetUsername) => socket?.emit('revealNicks', { targetUsername })}
              onAdminAction={(action, targetUsername, reason) => {
                if (action === 'kick') {
                  handleAdminAction('kick', targetUsername, undefined, reason);
                } else {
                  handleAdminAction('ban', targetUsername, undefined, reason);
                }
              }}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {micActionSlot && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <MicActionModal
              micActionSlot={micActionSlot}
              currentUser={currentUser}
              audioManager={audioManager}
              smartIsolationStatus={smartIsolationStatus}
              sharedMusicState={sharedMusicState}
              canPullMic={Boolean(currentUser.role === 'hassan' || userCanPullMic)}
              canMuteVoice={Boolean(
                currentUser.role === 'hassan' || hasUserPermission(currentUser, 'canMuteVoice')
              )}
              onClose={() => setMicActionSlot(null)}
              onDropMic={handleDropMic}
              onAdminAction={(action, targetUsername) => handleAdminAction(action, targetUsername)}
              onToggleMicMuteUnified={handleToggleMicMuteUnified}
              onToggleSmartEchoIsolation={handleToggleSmartEchoIsolation}
              onOpenMusicPicker={handleOpenMusicPicker}
              onOpenUserProfile={openUserProfile}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {activeMediaViewer && (
        <ModalErrorBoundary>
          <Suspense fallback={null}>
            <MediaLightboxModal
              activeMediaViewer={activeMediaViewer}
              isFullscreenMedia={isFullscreenMedia}
              setIsFullscreenMedia={setIsFullscreenMedia}
              lightboxMediaError={lightboxMediaError}
              setLightboxMediaError={setLightboxMediaError}
              onClose={() => setActiveMediaViewer(null)}
              onStartFloatingVideo={handleStartFloatingVideo}
              onDownloadMedia={(url, filename) => handleDownloadMedia(url, filename)}
              showToast={showToast}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}
    </>
  );
};
