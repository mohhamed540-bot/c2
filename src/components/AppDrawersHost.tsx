import React, {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode
} from 'react';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import {
  DRAWER_IDLE_PREFETCH_DELAY_MS,
  isKeepAliveDrawer,
  shouldPrefetchDrawers,
  type KeepAliveDrawerKey
} from '../utils/drawerCachePolicy';
import { getEffectiveQualityProfile } from '../utils/networkQualityEngine';
import type { NavigatorWithExtensions } from '../types/domExtensions';
import type { RoomsDrawerPanel as RoomsDrawerPanelType } from './RoomsDrawerPanel';
import type { MembersRosterDrawer as MembersRosterDrawerType } from './MembersRosterDrawer';
import type { WallDrawerPanel as WallDrawerPanelType } from './WallDrawerPanel';
import type { PrivateChatDrawerPanel as PrivateChatDrawerPanelType } from './PrivateChatDrawerPanel';
import type { SettingsDrawer as SettingsDrawerType } from './SettingsDrawer';
import type { MemberProfileDrawer as MemberProfileDrawerType } from './MemberProfileDrawer';
import type { User } from '../types/chat';

const loadRoomsDrawer = () =>
  import('./RoomsDrawerPanel').then((m) => ({ default: m.RoomsDrawerPanel }));
const loadUsersDrawer = () =>
  import('./MembersRosterDrawer').then((m) => ({ default: m.MembersRosterDrawer }));
const loadWallDrawer = () =>
  import('./WallDrawerPanel').then((m) => ({ default: m.WallDrawerPanel }));
const loadPmDrawer = () =>
  import('./PrivateChatDrawerPanel').then((m) => ({ default: m.PrivateChatDrawerPanel }));
const loadSettingsDrawer = () =>
  import('./SettingsDrawer').then((m) => ({ default: m.SettingsDrawer }));
const loadProfileDrawer = () =>
  import('./MemberProfileDrawer').then((m) => ({ default: m.MemberProfileDrawer }));

const RoomsDrawerPanel = lazyWithRetry(loadRoomsDrawer);
const MembersRosterDrawer = lazyWithRetry(loadUsersDrawer);
const WallDrawerPanel = lazyWithRetry(loadWallDrawer);
const PrivateChatDrawerPanel = lazyWithRetry(loadPmDrawer);
const SettingsDrawer = lazyWithRetry(loadSettingsDrawer);
const MemberProfileDrawer = lazyWithRetry(loadProfileDrawer);

export type AppActiveDrawer = 'none' | 'rooms' | 'users' | 'wall' | 'pm' | 'settings' | 'profile';

export interface AppDrawersHostProps {
  activeDrawer: AppActiveDrawer;
  isLightTheme?: boolean;
  onCloseDrawer: () => void;
  selectedPmUser: User | null;
  pmWindowMode: 'split' | 'full';
  hasProfileTargetUser: boolean;
  ModalErrorBoundary: ComponentType<{ children: ReactNode }>;
  roomsProps?: ComponentProps<typeof RoomsDrawerPanelType>;
  usersProps?: ComponentProps<typeof MembersRosterDrawerType>;
  wallProps?: ComponentProps<typeof WallDrawerPanelType>;
  pmProps?: ComponentProps<typeof PrivateChatDrawerPanelType>;
  settingsProps?: ComponentProps<typeof SettingsDrawerType>;
  profileProps?: ComponentProps<typeof MemberProfileDrawerType> | null;
}

const FreezeWhenHidden = React.memo(
  function FreezeWhenHidden({ children }: { active: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_prev, next) => !next.active
);

const DrawerLoadingSkeleton: React.FC<{
  variant: Exclude<AppActiveDrawer, 'none'>;
  isLightTheme?: boolean;
}> = ({ variant, isLightTheme = true }) => {
  const isProfile = variant === 'profile';
  const rowsCount = variant === 'wall' ? 3 : variant === 'settings' ? 5 : 6;
  const labels: Record<Exclude<AppActiveDrawer, 'none'>, string> = {
    rooms: 'جاري تحميل الغرف...',
    users: 'جاري تحميل قائمة الأعضاء...',
    wall: 'جاري تحميل الحائط...',
    pm: 'جاري تحميل المحادثات الخاصة...',
    settings: 'جاري تحميل الإعدادات...',
    profile: 'جاري تحميل الملف الشخصي...'
  };

  const surfaceCls = isLightTheme
    ? 'border-slate-200 bg-white text-slate-700'
    : 'border-slate-700/60 bg-slate-900 text-slate-200';
  const dividerCls = isLightTheme ? 'border-slate-200/80' : 'border-slate-800';
  const cardCls = isLightTheme
    ? 'border-slate-200/70 bg-slate-50/90'
    : 'border-slate-800 bg-slate-800/45';
  const blockStrongCls = isLightTheme ? 'bg-slate-200/80' : 'bg-slate-700/75';
  const blockSoftCls = isLightTheme ? 'bg-slate-100' : 'bg-slate-800';

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={labels[variant]}
      className={
        isProfile
          ? `fixed inset-x-3 top-1/2 -translate-y-1/2 mx-auto max-w-sm rounded-2xl border ${surfaceCls} shadow-2xl z-40 p-4 overflow-hidden`
          : `absolute top-0 right-0 bottom-0 w-[92vw] max-w-[420px] border-l ${surfaceCls} shadow-2xl z-40 flex flex-col overflow-hidden`
      }
    >
      <div className={`flex items-center justify-between px-3 py-2.5 border-b ${dividerCls} shrink-0`}>
        <div className={`h-4 w-28 rounded ${blockStrongCls}`} />
        <div className={`h-6 w-6 rounded-md ${blockSoftCls}`} />
      </div>
      <div className="p-3 space-y-2.5 flex-1 overflow-hidden">
        {isProfile && (
          <div className="flex flex-col items-center gap-2 pb-2">
            <div className={`w-20 h-20 rounded-full ${blockStrongCls}`} />
            <div className={`h-4 w-32 rounded ${blockStrongCls}`} />
            <div className={`h-3 w-24 rounded ${blockSoftCls}`} />
          </div>
        )}
        {variant === 'wall' && (
          <div className="flex items-center gap-2 pb-1 overflow-hidden">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className={`w-9 h-9 rounded-full ${blockStrongCls} shrink-0`} />
            ))}
          </div>
        )}
        {Array.from({ length: rowsCount }).map((_, idx) => (
          <div key={idx} className={`p-2.5 rounded-xl border ${cardCls} space-y-2`}>
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-full ${blockStrongCls} shrink-0`} />
              <div className="flex-1 space-y-1.5">
                <div className={`h-3 w-28 rounded ${blockStrongCls}`} />
                <div className={`h-2.5 w-44 max-w-full rounded ${blockSoftCls}`} />
              </div>
            </div>
            {variant === 'wall' && (
              <div className={`h-24 w-full rounded-lg ${blockSoftCls}`} />
            )}
          </div>
        ))}
      </div>
      <span className="sr-only">{labels[variant]}</span>
    </div>
  );
};

let drawerChunksPrefetched = false;

export const AppDrawersHost: React.FC<AppDrawersHostProps> = React.memo(function AppDrawersHost({
  activeDrawer,
  isLightTheme = true,
  onCloseDrawer,
  selectedPmUser,
  pmWindowMode,
  hasProfileTargetUser,
  ModalErrorBoundary,
  roomsProps,
  usersProps,
  wallProps,
  pmProps,
  settingsProps,
  profileProps
}) {
  const [mountedMap, setMountedMap] = useState<Partial<Record<KeepAliveDrawerKey, boolean>>>({});
  const wallContainerRef = useRef<HTMLDivElement | null>(null);
  const isPmDrawerVisible = activeDrawer === 'pm' && !(selectedPmUser && pmWindowMode === 'split');

  // Persist opened keep-alive drawers so subsequent opens are instant without losing scroll or drafts
  useEffect(() => {
    if (!isKeepAliveDrawer(activeDrawer)) return;
    if (activeDrawer === 'pm' && !isPmDrawerVisible) return;
    const key = activeDrawer;
    queueMicrotask(() => {
      setMountedMap((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    });
  }, [activeDrawer, isPmDrawerVisible]);

  // Pause any active Wall video elements whenever the Wall drawer is hidden
  useEffect(() => {
    if (activeDrawer === 'wall') return;
    const el = wallContainerRef.current;
    if (!el) return;
    el.querySelectorAll('video').forEach((v) => {
      try {
        if (!v.paused) v.pause();
      } catch {}
    });
  }, [activeDrawer]);

  // Idle-prefetch the most-used drawer chunks strictly on healthy networks (skip weak / Data Saver)
  useEffect(() => {
    if (drawerChunksPrefetched || typeof window === 'undefined') return;
    const navConn =
      typeof navigator !== 'undefined' ? (navigator as NavigatorWithExtensions).connection || null : null;
    if (!shouldPrefetchDrawers(getEffectiveQualityProfile().effectiveMode, navConn)) {
      return;
    }

    let cancelled = false;
    let idleId: number | null = null;
    let timeoutId: number | null = null;

    const runPrefetch = () => {
      if (cancelled || drawerChunksPrefetched) return;
      const liveConn =
        typeof navigator !== 'undefined' ? (navigator as NavigatorWithExtensions).connection || null : null;
      if (!shouldPrefetchDrawers(getEffectiveQualityProfile().effectiveMode, liveConn)) {
        return;
      }
      drawerChunksPrefetched = true;
      void loadRoomsDrawer().catch(() => {});
      void loadUsersDrawer().catch(() => {});
      void loadPmDrawer().catch(() => {});
      void loadWallDrawer().catch(() => {});
    };

    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    timeoutId = window.setTimeout(() => {
      if (typeof winWithIdle.requestIdleCallback === 'function') {
        idleId = winWithIdle.requestIdleCallback(runPrefetch, { timeout: 1500 });
      } else {
        runPrefetch();
      }
    }, DRAWER_IDLE_PREFETCH_DELAY_MS);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (idleId !== null && typeof winWithIdle.cancelIdleCallback === 'function') {
        winWithIdle.cancelIdleCallback(idleId);
      }
    };
  }, []);

  const showRooms = activeDrawer === 'rooms' && Boolean(roomsProps);
  const showUsers = activeDrawer === 'users' && Boolean(usersProps);
  const showWall = activeDrawer === 'wall' && Boolean(wallProps);
  const showPm = isPmDrawerVisible && Boolean(pmProps);
  const showSettings = activeDrawer === 'settings' && Boolean(settingsProps);
  const showProfile = activeDrawer === 'profile' && hasProfileTargetUser && Boolean(profileProps);

  const mountRooms = showRooms || Boolean(mountedMap.rooms);
  const mountUsers = showUsers || Boolean(mountedMap.users);
  const mountWall = showWall || Boolean(mountedMap.wall);
  const mountPm = showPm || Boolean(mountedMap.pm);
  const mountSettings = showSettings || Boolean(mountedMap.settings);

  if (
    activeDrawer === 'none' &&
    !mountRooms &&
    !mountUsers &&
    !mountWall &&
    !mountPm &&
    !mountSettings
  ) {
    return null;
  }

  const showBackdrop =
    activeDrawer !== 'none' && !(activeDrawer === 'pm' && selectedPmUser && pmWindowMode === 'split');

  return (
    <>
      {/* Semi-transparent backdrop overlay: reveals the chat underneath and closes on click */}
      {showBackdrop && (
        <div
          onClick={onCloseDrawer}
          className="absolute inset-0 bg-black/50 z-30 cursor-pointer"
          title="انقر هنا لإغلاق النافذة والعودة للشات"
        />
      )}

      {/* 1. ROOMS DRAWER (Keep-Alive after first open) */}
      {mountRooms && (
        <div className={showRooms ? undefined : 'hidden'} aria-hidden={showRooms ? undefined : true}>
          <ModalErrorBoundary>
            <Suspense fallback={<DrawerLoadingSkeleton variant="rooms" isLightTheme={isLightTheme} />}>
              <FreezeWhenHidden active={showRooms}>
                {roomsProps ? <RoomsDrawerPanel {...roomsProps} /> : null}
              </FreezeWhenHidden>
            </Suspense>
          </ModalErrorBoundary>
        </div>
      )}

      {/* 2. USERS DRAWER (Keep-Alive after first open) */}
      {mountUsers && (
        <div className={showUsers ? undefined : 'hidden'} aria-hidden={showUsers ? undefined : true}>
          <Suspense fallback={<DrawerLoadingSkeleton variant="users" isLightTheme={isLightTheme} />}>
            <FreezeWhenHidden active={showUsers}>
              {usersProps ? <MembersRosterDrawer {...usersProps} /> : null}
            </FreezeWhenHidden>
          </Suspense>
        </div>
      )}

      {/* 3. WALL / الحائط DRAWER (Keep-Alive after first open; videos auto-paused when hidden) */}
      {mountWall && (
        <div
          ref={wallContainerRef}
          className={showWall ? undefined : 'hidden'}
          aria-hidden={showWall ? undefined : true}
        >
          <ModalErrorBoundary>
            <Suspense fallback={<DrawerLoadingSkeleton variant="wall" isLightTheme={isLightTheme} />}>
              <FreezeWhenHidden active={showWall}>
                {wallProps ? <WallDrawerPanel {...wallProps} /> : null}
              </FreezeWhenHidden>
            </Suspense>
          </ModalErrorBoundary>
        </div>
      )}

      {/* 4. PRIVATE MESSAGES / المحادثات الخاصة (Keep-Alive after first open) */}
      {mountPm && (
        <div className={showPm ? undefined : 'hidden'} aria-hidden={showPm ? undefined : true}>
          <ModalErrorBoundary>
            <Suspense fallback={<DrawerLoadingSkeleton variant="pm" isLightTheme={isLightTheme} />}>
              <FreezeWhenHidden active={showPm}>
                {pmProps ? <PrivateChatDrawerPanel {...pmProps} /> : null}
              </FreezeWhenHidden>
            </Suspense>
          </ModalErrorBoundary>
        </div>
      )}

      {/* 6. SETTINGS DRAWER / الإعدادات (Keep-Alive after first open) */}
      {mountSettings && (
        <div className={showSettings ? undefined : 'hidden'} aria-hidden={showSettings ? undefined : true}>
          <Suspense fallback={<DrawerLoadingSkeleton variant="settings" isLightTheme={isLightTheme} />}>
            <FreezeWhenHidden active={showSettings}>
              {settingsProps ? <SettingsDrawer {...settingsProps} isOpen={showSettings} /> : null}
            </FreezeWhenHidden>
          </Suspense>
        </div>
      )}

      {/* 7. MEMBER PROFILE MODAL (Always fresh per target user; unmounted on close) */}
      {showProfile && profileProps && (
        <ModalErrorBoundary>
          <Suspense fallback={<DrawerLoadingSkeleton variant="profile" isLightTheme={isLightTheme} />}>
            <MemberProfileDrawer {...profileProps} />
          </Suspense>
        </ModalErrorBoundary>
      )}
    </>
  );
});
