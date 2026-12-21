import React from 'react';
import type { FloatingMediaItem } from './FloatingMediaPlayer';
import { normalizePlayableVideoUrl } from '../utils/mediaUrl';
import { mediaSessionManager } from '../utils/mediaSessionManager';
import type { DocumentWithPictureInPicture } from '../types/domExtensions';

export interface PersistentBackgroundAudioEngineProps {
  floatingAudioRef: React.RefObject<HTMLAudioElement | null>;
  floatingVideoRef: React.RefObject<HTMLVideoElement | null>;
  floatingVideoStateRef: React.MutableRefObject<FloatingMediaItem | null>;
  isFloatingVideoMinimizedRef: React.MutableRefObject<boolean>;
  isSyncingMediaRef: React.MutableRefObject<boolean>;
  suppressVisualSyncUntilRef: React.MutableRefObject<number>;
  isFloatingManualPauseRef: React.MutableRefObject<boolean>;
  isFloatingVideoPlayingRef: React.MutableRefObject<boolean>;
  bgAudioFallbackTriedRef: React.MutableRefObject<boolean>;
  floatingSilentVideoModeRef: React.MutableRefObject<boolean>;
  isFloatingVideoMuted: boolean;
  setFloatingProgress: React.Dispatch<React.SetStateAction<{ currentTime: number; duration: number }>>;
  setIsFloatingVideoPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setFloatingAudioBlocked: React.Dispatch<React.SetStateAction<boolean>>;
  setFloatingSilentVideoMode: React.Dispatch<React.SetStateAction<boolean>>;
  setFloatingVideoError: React.Dispatch<React.SetStateAction<boolean>>;
  playAdjacentWallMedia: (direction: 'prev' | 'next' | 'auto-next') => boolean;
  handleStopFloatingVideo: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const PersistentBackgroundAudioEngine = React.memo<PersistentBackgroundAudioEngineProps>(
  ({
    floatingAudioRef,
    floatingVideoRef,
    floatingVideoStateRef,
    isFloatingVideoMinimizedRef,
    isSyncingMediaRef,
    suppressVisualSyncUntilRef,
    isFloatingManualPauseRef,
    isFloatingVideoPlayingRef,
    bgAudioFallbackTriedRef,
    floatingSilentVideoModeRef,
    isFloatingVideoMuted,
    setFloatingProgress,
    setIsFloatingVideoPlaying,
    setFloatingAudioBlocked,
    setFloatingSilentVideoMode,
    setFloatingVideoError,
    playAdjacentWallMedia,
    handleStopFloatingVideo,
    showToast
  }) => {
    return (
      <audio
        ref={floatingAudioRef}
        id="persistent-wall-audio"
        playsInline
        preload="metadata"
        muted={isFloatingVideoMuted}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const cur = floatingVideoStateRef.current;
          if (cur && el.duration && isFinite(el.duration)) {
            const mediaId = `floating-${cur.postId || cur.youtubeId || 'video'}`;
            setFloatingProgress({ currentTime: el.currentTime || 0, duration: el.duration });
            mediaSessionManager.updateMediaState(mediaId, { duration: el.duration });
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const cur = floatingVideoStateRef.current;
          if (cur) {
            const dur = el.duration && isFinite(el.duration) ? el.duration : 0;
            setFloatingProgress({ currentTime: el.currentTime, duration: dur });
            if (dur > 0) {
              const mediaId = `floating-${cur.postId || cur.youtubeId || 'video'}`;
              mediaSessionManager.updateMediaState(mediaId, {
                currentTime: el.currentTime,
                duration: dur,
                playbackRate: el.playbackRate || 1
              });
            }
            // Audio is Master Clock: sync visible <video> smoothly only if visible or in PiP
            if (
              cur.type === 'video' &&
              floatingVideoRef.current &&
              (!isFloatingVideoMinimizedRef.current ||
                Boolean((document as DocumentWithPictureInPicture).pictureInPictureElement))
            ) {
              const diff = Math.abs(floatingVideoRef.current.currentTime - el.currentTime);
              if (diff > 0.45) {
                isSyncingMediaRef.current = true;
                suppressVisualSyncUntilRef.current = Date.now() + 300;
                floatingVideoRef.current.currentTime = el.currentTime;
                setTimeout(() => {
                  isSyncingMediaRef.current = false;
                }, 120);
              }
            }
          }
        }}
        onPlay={() => {
          isFloatingManualPauseRef.current = false;
          isFloatingVideoPlayingRef.current = true;
          setIsFloatingVideoPlaying(true);
          setFloatingAudioBlocked(false);
          const cur = floatingVideoStateRef.current;
          if (cur) {
            const mediaId = `floating-${cur.postId || cur.youtubeId || 'video'}`;
            mediaSessionManager.updateMediaState(mediaId, { isPlaying: true });
          }
        }}
        onPause={(e) => {
          const el = e.currentTarget;
          isFloatingVideoPlayingRef.current = false;
          setIsFloatingVideoPlaying(false);
          const cur = floatingVideoStateRef.current;
          if (cur && !isFloatingManualPauseRef.current && !el.ended) {
            const mediaId = `floating-${cur.postId || cur.youtubeId || 'video'}`;
            mediaSessionManager.notifyUnexpectedElementPause(mediaId);
          }
          isFloatingManualPauseRef.current = false;
        }}
        onStalled={(e) => {
          const el = e.currentTarget;
          if (
            floatingVideoStateRef.current &&
            isFloatingVideoPlayingRef.current &&
            !isFloatingManualPauseRef.current &&
            el.paused &&
            !el.ended
          ) {
            setTimeout(() => {
              if (
                floatingVideoStateRef.current &&
                !isFloatingManualPauseRef.current &&
                el.paused &&
                !el.ended
              ) {
                el.play().catch(() => {});
              }
            }, 800);
          }
        }}
        onEnded={() => {
          if (playAdjacentWallMedia('auto-next')) {
            return;
          }
          const endedType = floatingVideoStateRef.current?.type;
          showToast(endedType === 'audio' ? 'انتهى تشغيل المقطع الصوتي 🎧' : 'انتهى تشغيل الفيديو 🎬', 'info');
          handleStopFloatingVideo();
        }}
        onError={(e) => {
          const el = e.currentTarget;
          const cur = floatingVideoStateRef.current;
          if (cur?.type === 'video' && !bgAudioFallbackTriedRef.current && cur.url) {
            const rawFallback = normalizePlayableVideoUrl(cur.url);
            if (rawFallback && el.src !== rawFallback) {
              bgAudioFallbackTriedRef.current = true;
              el.src = rawFallback;
              el.play().catch(() => {});
              return;
            }
          }
          if (cur?.type === 'video') {
            // Video may be silent (no audio track) — keep <video> playing directly instead of failing the player
            floatingSilentVideoModeRef.current = true;
            setFloatingSilentVideoMode(true);
            setFloatingAudioBlocked(false);
            el.pause();
            el.removeAttribute('src');
            if (floatingVideoRef.current) {
              floatingVideoRef.current.muted = isFloatingVideoMuted;
              if (isFloatingVideoPlayingRef.current && floatingVideoRef.current.paused) {
                floatingVideoRef.current.play().catch(() => {});
              }
            }
            return;
          }
          if (cur?.type === 'audio' && el.getAttribute('src')) {
            setFloatingVideoError(true);
          }
        }}
        className="fixed w-[2px] h-[2px] bottom-0 right-0 opacity-[0.01] pointer-events-none -z-[1]"
      />
    );
  }
);
PersistentBackgroundAudioEngine.displayName = 'PersistentBackgroundAudioEngine';
