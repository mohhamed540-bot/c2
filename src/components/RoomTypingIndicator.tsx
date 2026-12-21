import React, { useSyncExternalStore } from 'react';
import { SafeAvatarImg } from './SafeAvatarImg';
import { Edit3 } from 'lucide-react';
import { resolveReadableNameColor } from '../constants/themeStyles';
import { optimizeCloudinaryImageUrl } from '../utils/mediaUrl';
import {
  getEmptyRoomTypingSnapshot,
  getRoomTypingSnapshot,
  subscribeRoomTyping
} from '../utils/typingStore';

export interface RoomTypingIndicatorProps {
  isLightTheme: boolean;
  bannersReady: boolean;
  falconIcon: string;
  getUserBanner: (username: string) => string | undefined;
  getUserDisplayName: (username: string, fallbackDisplayName?: string) => string;
}

export const RoomTypingIndicator = React.memo<RoomTypingIndicatorProps>(({
  isLightTheme,
  bannersReady,
  falconIcon,
  getUserBanner,
  getUserDisplayName
}) => {
  const typingUsers = useSyncExternalStore(
    subscribeRoomTyping,
    getRoomTypingSnapshot,
    getEmptyRoomTypingSnapshot
  );

  if (typingUsers.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-1 px-2 py-1 rounded-xl flex items-center justify-between text-[11px] shadow-sm animate-typing-bubble transition-opacity select-none border ${
        isLightTheme
          ? 'bg-gradient-to-r from-amber-500/15 via-amber-100/95 to-amber-500/15 border-amber-400/50 text-amber-950'
          : 'bg-gradient-to-r from-amber-950/90 via-slate-900/95 to-amber-950/90 border-amber-500/40 text-amber-200'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative flex items-center justify-center shrink-0">
          <div
            className={`w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center border border-amber-400/50 ${
              isLightTheme ? 'text-amber-700' : 'text-amber-300'
            }`}
          >
            <Edit3 className="w-2.5 h-2.5" />
          </div>
        </div>

        {/* Overlapping member avatars */}
        <div className="flex items-center -space-x-1.5 rtl:space-x-reverse shrink-0">
          {typingUsers.slice(0, 3).map((u) => (
            <SafeAvatarImg
              key={u.userId}
              src={optimizeCloudinaryImageUrl(u.avatarUrl, { isAvatar: true }) || u.avatarUrl || falconIcon}
              alt={u.username}
              loading="eager"
              decoding="sync"
              className="w-4.5 h-4.5 rounded-full object-cover border border-amber-300/80 shadow-2xs"
            />
          ))}
        </div>

        {/* Member names + text */}
        <div
          className={`truncate text-xs font-semibold flex items-center gap-1 ${
            isLightTheme ? 'text-slate-800' : 'text-amber-100'
          }`}
        >
          {typingUsers.length === 1 ? (
            <>
              <span className="shrink-0">{typingUsers[0].flag || '🇸🇦'}</span>
              {(() => {
                const tBanner = bannersReady ? getUserBanner(typingUsers[0].username) : undefined;
                if (tBanner) {
                  return (
                    <img
                      src={optimizeCloudinaryImageUrl(tBanner, { maxWidth: 130, quality: 'low' }) || tBanner}
                      alt={typingUsers[0].username}
                      loading="eager"
                      decoding="sync"
                      className="h-4 max-h-[18px] max-w-[120px] object-contain rounded inline-block"
                    />
                  );
                }
                const readableColor = resolveReadableNameColor(typingUsers[0].nameColor, isLightTheme);
                return (
                  <span
                    className={`font-bold truncate max-w-[130px] sm:max-w-[200px] ${
                      isLightTheme ? 'text-amber-900' : 'text-amber-300'
                    }`}
                    style={readableColor ? { color: readableColor } : undefined}
                  >
                    {getUserDisplayName(typingUsers[0].username, typingUsers[0].displayName)}
                  </span>
                );
              })()}
              <span className={`font-normal text-[11px] sm:text-xs ${isLightTheme ? 'text-slate-600' : 'text-slate-300'}`}>
                يكتب الآن
              </span>
            </>
          ) : typingUsers.length === 2 ? (
            <>
              {(() => {
                const b1 = bannersReady ? getUserBanner(typingUsers[0].username) : undefined;
                const c1 = resolveReadableNameColor(typingUsers[0].nameColor, isLightTheme);
                return b1 ? (
                  <img
                    src={optimizeCloudinaryImageUrl(b1, { maxWidth: 96, quality: 'low' }) || b1}
                    alt={typingUsers[0].username}
                    loading="eager"
                    decoding="sync"
                    className="h-3.5 max-h-[16px] max-w-[80px] object-contain rounded inline-block"
                  />
                ) : (
                  <span
                    className={`font-bold truncate max-w-[90px] ${isLightTheme ? 'text-amber-900' : 'text-amber-300'}`}
                    style={c1 ? { color: c1 } : undefined}
                  >
                    {getUserDisplayName(typingUsers[0].username, typingUsers[0].displayName)}
                  </span>
                );
              })()}
              <span className={`text-[11px] ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>و</span>
              {(() => {
                const b2 = bannersReady ? getUserBanner(typingUsers[1].username) : undefined;
                const c2 = resolveReadableNameColor(typingUsers[1].nameColor, isLightTheme);
                return b2 ? (
                  <img
                    src={optimizeCloudinaryImageUrl(b2, { maxWidth: 96, quality: 'low' }) || b2}
                    alt={typingUsers[1].username}
                    loading="eager"
                    decoding="sync"
                    className="h-3.5 max-h-[16px] max-w-[80px] object-contain rounded inline-block"
                  />
                ) : (
                  <span
                    className={`font-bold truncate max-w-[90px] ${isLightTheme ? 'text-amber-900' : 'text-amber-300'}`}
                    style={c2 ? { color: c2 } : undefined}
                  >
                    {getUserDisplayName(typingUsers[1].username, typingUsers[1].displayName)}
                  </span>
                );
              })()}
              <span className={`font-normal text-[11px] sm:text-xs ${isLightTheme ? 'text-slate-600' : 'text-slate-300'}`}>
                يكتبان الآن
              </span>
            </>
          ) : (
            <>
              {(() => {
                const b1 = bannersReady ? getUserBanner(typingUsers[0].username) : undefined;
                const c1 = resolveReadableNameColor(typingUsers[0].nameColor, isLightTheme);
                return b1 ? (
                  <img
                    src={optimizeCloudinaryImageUrl(b1, { maxWidth: 96, quality: 'low' }) || b1}
                    alt={typingUsers[0].username}
                    loading="eager"
                    decoding="sync"
                    className="h-3.5 max-h-[16px] max-w-[80px] object-contain rounded inline-block"
                  />
                ) : (
                  <span
                    className={`font-bold truncate max-w-[80px] ${isLightTheme ? 'text-amber-900' : 'text-amber-300'}`}
                    style={c1 ? { color: c1 } : undefined}
                  >
                    {getUserDisplayName(typingUsers[0].username, typingUsers[0].displayName)}
                  </span>
                );
              })()}
              <span className={`text-[11px] ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>و</span>
              <span className={`font-normal text-[11px] sm:text-xs ${isLightTheme ? 'text-slate-600' : 'text-slate-300'}`}>
                {typingUsers.length - 1} آخرون يكتبون الآن
              </span>
            </>
          )}
        </div>
      </div>

      {/* 3 bouncing wave dots */}
      <div
        className={`flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-400/40 shrink-0 ${
          isLightTheme ? 'bg-amber-500/15' : 'bg-amber-400/10'
        }`}
      >
        <span className={`w-1.5 h-1.5 rounded-full typing-dot-1 ${isLightTheme ? 'bg-amber-600' : 'bg-amber-400'}`} />
        <span className={`w-1.5 h-1.5 rounded-full typing-dot-2 ${isLightTheme ? 'bg-amber-600' : 'bg-amber-400'}`} />
        <span className={`w-1.5 h-1.5 rounded-full typing-dot-3 ${isLightTheme ? 'bg-amber-600' : 'bg-amber-400'}`} />
      </div>
    </div>
  );
});

RoomTypingIndicator.displayName = 'RoomTypingIndicator';
