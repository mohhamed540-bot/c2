import React, { useMemo } from 'react';
import { Hash, MessageCircle, Settings, Users } from 'lucide-react';
import type { ThemeFullStyle } from '../constants/themeStyles';
import type { User } from '../types/chat';
import {
  loadPmDrawer,
  loadRoomsDrawer,
  loadSettingsDrawer,
  loadUsersDrawer,
  loadWallDrawer
} from '../utils/drawerChunkLoaders';

export type ChatDrawerId = 'none' | 'users' | 'rooms' | 'pm' | 'wall' | 'settings' | 'profile';

export interface RoomBottomNavBarProps {
  activeDrawer: ChatDrawerId;
  setActiveDrawer: React.Dispatch<React.SetStateAction<ChatDrawerId>>;
  setSelectedPmUser: React.Dispatch<React.SetStateAction<User | null>>;
  curTheme: Pick<ThemeFullStyle, 'bottomBarBg' | 'bottomBarText' | 'bottomBarBorder'>;
  isLightTheme: boolean;
  unreadWallCount: number;
  unreadPerUser: Record<string, number>;
  allConnectedUsers: User[];
  rosterUsers: User[];
  currentUser: User | null;
  onlineCount: number;
}

export const RoomBottomNavBar = React.memo(function RoomBottomNavBar({
  activeDrawer,
  setActiveDrawer,
  setSelectedPmUser,
  curTheme,
  isLightTheme,
  unreadWallCount,
  unreadPerUser,
  allConnectedUsers,
  rosterUsers,
  currentUser,
  onlineCount
}: RoomBottomNavBarProps) {
  const inactiveFrameClass = isLightTheme
    ? 'border border-slate-400/80 bg-white/80 text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.85)] hover:bg-white hover:border-amber-600/80 hover:text-slate-950'
    : 'border border-white/25 bg-white/[0.06] text-slate-200 shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-white/[0.12] hover:border-amber-300/60 hover:text-white';
  const activeFrameClass = isLightTheme
    ? 'border-2 border-amber-600 bg-amber-500/20 text-slate-950 font-black shadow-[0_0_6px_rgba(217,119,6,0.28),inset_0_0_6px_rgba(217,119,6,0.16)]'
    : 'border-2 border-amber-400 bg-amber-500/22 text-amber-200 font-black shadow-[0_0_8px_rgba(251,191,36,0.35),inset_0_0_6px_rgba(251,191,36,0.2)]';

  const { totalUnreadPmCount, unreadSendersCount } = useMemo(() => {
    let total = 0;
    let senders = 0;
    for (const userKey of Object.keys(unreadPerUser)) {
      const count = unreadPerUser[userKey] || 0;
      if (count > 0) {
        total += count;
        senders += 1;
      }
    }
    return { totalUnreadPmCount: total, unreadSendersCount: senders };
  }, [unreadPerUser]);
  const hasUnreadPm = totalUnreadPmCount > 0;

  const realOnlineCount = useMemo(() => {
    const uniqueOnlineNames = new Set<string>();
    if (Array.isArray(allConnectedUsers)) {
      allConnectedUsers.forEach((u) => {
        if (u?.username && u.presenceState !== 'offline') uniqueOnlineNames.add(u.username.toLowerCase());
      });
    }
    if (Array.isArray(rosterUsers)) {
      rosterUsers.forEach((u) => {
        if (u?.username && u.presenceState !== 'offline') uniqueOnlineNames.add(u.username.toLowerCase());
      });
    }
    if (currentUser?.username) {
      uniqueOnlineNames.add(currentUser.username.toLowerCase());
    }
    return uniqueOnlineNames.size > 0 ? uniqueOnlineNames.size : (onlineCount || 1);
  }, [allConnectedUsers, rosterUsers, currentUser?.username, onlineCount]);

  return (
    <nav
      aria-label="التنقل السفلي"
      className={`flex-shrink-0 relative z-50 ${curTheme.bottomBarBg} ${curTheme.bottomBarText} border-t ${curTheme.bottomBarBorder} px-1 py-0.5 text-center text-[9.5px] sm:text-[10.5px] leading-none font-bold grid grid-cols-5 gap-1 overflow-visible shadow-2xl`}
    >
      <button
        type="button"
        onPointerDown={() => {
          void loadSettingsDrawer().catch(() => {});
        }}
        onTouchStart={() => {
          void loadSettingsDrawer().catch(() => {});
        }}
        onClick={() => setActiveDrawer(activeDrawer === 'settings' ? 'none' : 'settings')}
        className={`h-[24px] min-h-0 px-0.5 sm:px-1.5 py-0 rounded-md flex flex-row items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap overflow-visible transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          activeDrawer === 'settings' ? activeFrameClass : inactiveFrameClass
        }`}
      >
        <Settings className="w-3 h-3 shrink-0" />
        <span>الضبط</span>
      </button>

      <button
        type="button"
        onPointerDown={() => {
          void loadWallDrawer().catch(() => {});
        }}
        onTouchStart={() => {
          void loadWallDrawer().catch(() => {});
        }}
        onClick={() => {
          const next = activeDrawer === 'wall' ? 'none' : 'wall';
          setActiveDrawer(next);
        }}
        className={`h-[24px] min-h-0 px-0.5 sm:px-1.5 py-0 rounded-md flex flex-row items-center justify-center gap-0.5 sm:gap-1 relative whitespace-nowrap overflow-visible transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          activeDrawer === 'wall' ? activeFrameClass : inactiveFrameClass
        }`}
      >
        <div className="relative shrink-0">
          {unreadWallCount > 0 && (
            <span className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-emerald-400 via-amber-500 to-emerald-400 opacity-80 blur-xs animate-pulse" />
          )}
          <MessageCircle
            className={`w-3 h-3 relative z-10 transition-transform ${
              unreadWallCount > 0
                ? `${isLightTheme ? 'text-emerald-600' : 'text-emerald-300'} animate-pulse scale-105`
                : ''
            }`}
          />
          {unreadWallCount > 0 && (
            <span
              title={`منشورات ورسائل حائط جديدة: ${unreadWallCount}`}
              className="absolute -top-2 -right-2 z-20 min-w-[13px] h-[13px] px-0.5 rounded-full bg-emerald-600 text-white text-[8px] font-black flex items-center justify-center border border-emerald-300 shadow-sm tabular-nums"
            >
              {unreadWallCount > 99 ? '99+' : unreadWallCount}
            </span>
          )}
        </div>
        <span
          className={`relative z-10 flex items-center ${
            unreadWallCount > 0
              ? `${isLightTheme ? 'text-emerald-700' : 'text-emerald-300'} font-black`
              : ''
          }`}
        >
          <span>الحائط</span>
        </span>
      </button>

      <button
        type="button"
        onPointerDown={() => {
          void loadRoomsDrawer().catch(() => {});
        }}
        onTouchStart={() => {
          void loadRoomsDrawer().catch(() => {});
        }}
        onClick={() => setActiveDrawer(activeDrawer === 'rooms' ? 'none' : 'rooms')}
        className={`h-[24px] min-h-0 px-0.5 sm:px-1.5 py-0 rounded-md flex flex-row items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap overflow-visible transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          activeDrawer === 'rooms' ? activeFrameClass : inactiveFrameClass
        }`}
      >
        <Hash className="w-3 h-3 shrink-0" />
        <span>الغرف</span>
      </button>

      <button
        type="button"
        onPointerDown={() => {
          void loadPmDrawer().catch(() => {});
        }}
        onTouchStart={() => {
          void loadPmDrawer().catch(() => {});
        }}
        onClick={() => {
          if (activeDrawer === 'pm') {
            setActiveDrawer('none');
          } else {
            setSelectedPmUser(null);
            setActiveDrawer('pm');
          }
        }}
        className={`h-[24px] min-h-0 px-0.5 sm:px-1.5 py-0 rounded-md flex flex-row items-center justify-center gap-0.5 sm:gap-1 relative whitespace-nowrap overflow-visible transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          activeDrawer === 'pm' ? activeFrameClass : inactiveFrameClass
        }`}
      >
        <div className="relative shrink-0">
          {hasUnreadPm && (
            <span className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-rose-500 opacity-90 blur-xs animate-pulse" />
          )}
          <MessageCircle
            className={`w-3 h-3 relative z-10 transition-transform ${
              hasUnreadPm
                ? `${isLightTheme ? 'text-rose-600' : 'text-rose-400'} animate-pulse scale-105`
                : ''
            }`}
          />
          {hasUnreadPm && (
            <span
              title={`رسائل خاصة غير مقروءة: ${totalUnreadPmCount} (من ${unreadSendersCount} شخص)`}
              className="absolute -top-2 -right-2 z-20 min-w-[13px] h-[13px] px-0.5 rounded-full bg-rose-600 text-white text-[8px] font-black flex items-center justify-center border border-amber-300 shadow-sm tabular-nums"
            >
              {totalUnreadPmCount > 99 ? '99+' : totalUnreadPmCount}
            </span>
          )}
        </div>
        <span
          className={`relative z-10 flex items-center justify-center ${
            hasUnreadPm
              ? `${isLightTheme ? 'text-rose-700' : 'text-rose-300'} font-black`
              : ''
          }`}
        >
          <span>خاص</span>
        </span>
      </button>

      <button
        type="button"
        onPointerDown={() => {
          void loadUsersDrawer().catch(() => {});
        }}
        onTouchStart={() => {
          void loadUsersDrawer().catch(() => {});
        }}
        onClick={() => setActiveDrawer(activeDrawer === 'users' ? 'none' : 'users')}
        className={`h-[24px] min-h-0 px-0.5 sm:px-1.5 py-0 rounded-md flex flex-row items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap overflow-visible transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          activeDrawer === 'users' ? activeFrameClass : inactiveFrameClass
        }`}
        title={`المتصلون حالياً: ${realOnlineCount} عضو`}
      >
        <Users className="w-3 h-3 shrink-0" />
        <span className="tabular-nums">{realOnlineCount}</span>
      </button>
    </nav>
  );
});
