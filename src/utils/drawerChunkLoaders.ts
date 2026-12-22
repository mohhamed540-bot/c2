import { shouldPrefetchDrawers } from './drawerCachePolicy';
import { getEffectiveQualityProfile } from './networkQualityEngine';
import type { NavigatorWithExtensions } from '../types/domExtensions';

export const loadRoomsDrawer = () =>
  import('../components/RoomsDrawerPanel').then((m) => ({ default: m.RoomsDrawerPanel }));
export const loadUsersDrawer = () =>
  import('../components/MembersRosterDrawer').then((m) => ({ default: m.MembersRosterDrawer }));
export const loadWallDrawer = () =>
  import('../components/WallDrawerPanel').then((m) => ({ default: m.WallDrawerPanel }));
export const loadPmDrawer = () =>
  import('../components/PrivateChatDrawerPanel').then((m) => ({ default: m.PrivateChatDrawerPanel }));
export const loadSettingsDrawer = () =>
  import('../components/SettingsDrawer').then((m) => ({ default: m.SettingsDrawer }));
export const loadProfileDrawer = () =>
  import('../components/MemberProfileDrawer').then((m) => ({ default: m.MemberProfileDrawer }));

let mainDrawerChunksPrefetched = false;

/**
 * Schedules a single idempotent idle prefetch of all 5 primary drawer chunks
 * strictly on healthy networks (skips weak mode, Data Saver, slow-2g, and 2g).
 */
export function scheduleMainDrawerPrefetch(delayMs: number): () => void {
  if (mainDrawerChunksPrefetched || typeof window === 'undefined') {
    return () => {};
  }

  const getConn = () =>
    typeof navigator !== 'undefined' ? (navigator as NavigatorWithExtensions).connection || null : null;

  if (!shouldPrefetchDrawers(getEffectiveQualityProfile().effectiveMode, getConn())) {
    return () => {};
  }

  let cancelled = false;
  let idleId: number | null = null;
  let timeoutId: number | null = null;

  const runPrefetch = () => {
    if (cancelled || mainDrawerChunksPrefetched) return;
    if (!shouldPrefetchDrawers(getEffectiveQualityProfile().effectiveMode, getConn())) {
      return;
    }
    mainDrawerChunksPrefetched = true;
    void loadRoomsDrawer().catch(() => {});
    void loadUsersDrawer().catch(() => {});
    void loadWallDrawer().catch(() => {});
    void loadPmDrawer().catch(() => {});
    void loadSettingsDrawer().catch(() => {});
  };

  const winWithIdle = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  timeoutId = window.setTimeout(() => {
    if (typeof winWithIdle.requestIdleCallback === 'function') {
      idleId = winWithIdle.requestIdleCallback(runPrefetch, { timeout: 1000 });
    } else {
      runPrefetch();
    }
  }, Math.max(0, delayMs));

  return () => {
    cancelled = true;
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    if (idleId !== null && typeof winWithIdle.cancelIdleCallback === 'function') {
      winWithIdle.cancelIdleCallback(idleId);
    }
  };
}
