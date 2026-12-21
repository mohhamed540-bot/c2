import React, { useCallback, useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import { ArrowRight, Shield } from 'lucide-react';
import { AdminControlSuite } from './AdminControlSuite';
import '../admin.css';
import type { AdminTabId, User as AdminSuiteUser } from './admin/adminTypes';
import { getRoleBadge } from './admin/adminUtils';
import { resetConfetti } from '../utils/confetti';
import { setServerChatQualitySettings } from '../utils/networkQualityEngine';
import type { CustomThemePreset } from '../constants/themeStyles';
import type { ChatShortcut } from '../utils/chatShortcuts';
import type { EmblemsConfig } from '../utils/emblemsSystem';
import type {
  BannedRecord,
  ChatQualitySettings,
  ChatRoom,
  FilterAlertItem,
  LikesThresholdSettings,
  MessageRetentionLimits,
  MonitorEvent,
  MutedRecord,
  RegisteredMemberItem,
  RoleDefinition,
  RolePermissions,
  RoomStatData,
  ServerSecuritySettings,
  StaffMemo,
  User,
  WaitingRoomUserItem
} from '../types/chat';

export interface InAppAdminOverlayProps {
  socket: Socket | null;
  isConnected: boolean;
  currentUser: User;
  initialTab: AdminTabId;
  initialThemeToEdit?: string;
  rosterUsers: User[];
  allRegisteredMembers: RegisteredMemberItem[];
  registeredMembersCount: number;
  regMembersVersionRef: React.MutableRefObject<string | undefined>;
  roomsList: ChatRoom[];
  roomStatsData: RoomStatData[];
  bannedList: BannedRecord[];
  mutedList: MutedRecord[];
  roomSettings: {
    isChatLocked: boolean;
    slowModeSeconds: number;
    isVoiceLocked: boolean;
    showDeletedNotice?: boolean;
    pinnedTopic?: string;
    welcomeMessage?: string;
    welcomeEnabled?: boolean;
  };
  serverSecurity: ServerSecuritySettings;
  likesSettings: LikesThresholdSettings;
  setLikesSettings: React.Dispatch<React.SetStateAction<LikesThresholdSettings>>;
  messageRetentionLimits: MessageRetentionLimits;
  setMessageRetentionLimits: React.Dispatch<React.SetStateAction<MessageRetentionLimits>>;
  generalWelcome: { enabled: boolean; message: string; title: string };
  setGeneralWelcome: React.Dispatch<React.SetStateAction<{ enabled: boolean; message: string; title: string }>>;
  staffMemos: StaffMemo[];
  monitorLogs: MonitorEvent[];
  monitoredWordsList: string[];
  filterAlertsList: FilterAlertItem[];
  setFilterAlertsList: React.Dispatch<React.SetStateAction<FilterAlertItem[]>>;
  setFilterAlertsCount: React.Dispatch<React.SetStateAction<number>>;
  shortcuts: ChatShortcut[];
  customThemes: CustomThemePreset[];
  chatFontWeight: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  setChatFontWeight: React.Dispatch<React.SetStateAction<'thin' | 'normal' | 'default' | 'bold' | 'black'>>;
  memberBannerScale: number;
  setMemberBannerScale: React.Dispatch<React.SetStateAction<number>>;
  memberAvatarScale: number;
  setMemberAvatarScale: React.Dispatch<React.SetStateAction<number>>;
  rolesConfig: RoleDefinition[];
  rolePermissions: Record<string, RolePermissions>;
  setRolePermissions: React.Dispatch<React.SetStateAction<Record<string, RolePermissions>>>;
  emblemsConfig: EmblemsConfig;
  falconChatBanner: string;
  falconAvatarIcon: string;
  appIconUrl: string;
  chatQualitySettings: ChatQualitySettings;
  setChatQualitySettings: React.Dispatch<React.SetStateAction<ChatQualitySettings>>;
  waitingRoomUsers: WaitingRoomUserItem[];
  onSwitchRoom: (roomId: string) => void;
  onClose: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const InAppAdminOverlay: React.FC<InAppAdminOverlayProps> = ({
  socket,
  isConnected,
  currentUser,
  initialTab,
  initialThemeToEdit,
  rosterUsers,
  allRegisteredMembers,
  registeredMembersCount,
  regMembersVersionRef,
  roomsList,
  roomStatsData,
  bannedList,
  mutedList,
  roomSettings,
  serverSecurity,
  likesSettings,
  setLikesSettings,
  messageRetentionLimits,
  setMessageRetentionLimits,
  generalWelcome,
  setGeneralWelcome,
  staffMemos,
  monitorLogs,
  monitoredWordsList,
  filterAlertsList,
  setFilterAlertsList,
  setFilterAlertsCount,
  shortcuts,
  customThemes,
  chatFontWeight,
  setChatFontWeight,
  memberBannerScale,
  setMemberBannerScale,
  memberAvatarScale,
  setMemberAvatarScale,
  rolesConfig,
  rolePermissions,
  setRolePermissions,
  emblemsConfig,
  falconChatBanner,
  falconAvatarIcon,
  appIconUrl,
  chatQualitySettings,
  setChatQualitySettings,
  waitingRoomUsers,
  onSwitchRoom,
  onClose,
  showToast
}) => {
  const activeTabRef = useRef<AdminTabId>(initialTab);
  const loadedTabsRef = useRef<Set<string>>(new Set());

  const requestAdminTabData = useCallback(
    (s: Socket | null, tab: AdminTabId) => {
      activeTabRef.current = tab;
      if (!s || !s.connected) return;
      if (tab === 'logs' && !loadedTabsRef.current.has('logs')) {
        loadedTabsRef.current.add('logs');
        s.emit('getMonitorLogs', { limit: 200 });
      } else if (tab === 'words' && !loadedTabsRef.current.has('words')) {
        loadedTabsRef.current.add('words');
        s.emit('getMonitoredWords');
        s.emit('getFilterAlerts');
      } else if (tab === 'stats' && !loadedTabsRef.current.has('stats')) {
        loadedTabsRef.current.add('stats');
        s.emit('getRoomStats');
      } else if (tab === 'emblems') {
        s.emit('getRegisteredMembers', { version: regMembersVersionRef.current });
      } else if (tab === 'security') {
        s.emit('getWaitingRoomList');
      }
    },
    [regMembersVersionRef]
  );

  useEffect(() => {
    resetConfetti();
  }, []);

  useEffect(() => {
    if (!socket || !isConnected) return;
    loadedTabsRef.current.clear();
    socket.emit('getAdminData');
    socket.emit('getMessageRetentionLimits');
    socket.emit('getChatQualitySettings');
    socket.emit('getWaitingRoomList');
    requestAdminTabData(socket, activeTabRef.current);
  }, [socket, isConnected, requestAdminTabData]);

  const handleAdminAction = useCallback(
    (action: string, targetUsername?: string, value?: unknown, reason?: string) => {
      if (!socket || !currentUser) return;
      if (!socket.connected) {
        showToast('الاتصال بالخادم غير متاح حالياً لتنفيذ الإجراء.', 'error');
        return;
      }
      if (action === 'revealNicks') {
        socket.emit('revealNicks', { targetUsername: targetUsername || '' });
        return;
      }
      socket.emit(
        'adminAction',
        {
          action,
          targetUsername: targetUsername || '',
          value,
          reason
        },
        (res?: { ok?: boolean; error?: string }) => {
          if (res && res.ok === false && res.error) {
            showToast(res.error, 'error');
          }
        }
      );
    },
    [socket, currentUser, showToast]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="لوحة التحكم والإدارة"
      data-testid="in-app-admin-overlay"
      className="fixed inset-0 z-[9940] flex flex-col bg-white text-black overflow-hidden admin-light-surface font-sans"
      dir="rtl"
    >
      {/* Top Bar */}
      <header className="shrink-0 bg-white border-b border-slate-200 px-2.5 sm:px-3 pt-[max(0.375rem,env(safe-area-inset-top))] pb-1.5 flex items-center justify-between gap-2 text-black shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-black shrink-0">
            <Shield className="w-3.5 h-3.5 text-amber-700" />
            <span>لوحة التحكم المباشرة</span>
          </span>
          <span className={`text-[10px] font-bold truncate ${isConnected ? 'text-emerald-700' : 'text-rose-700'}`}>
            {isConnected ? '● الشات متصل في الخلفية' : '○ جاري إعادة الاتصال...'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 active:scale-95 text-black font-black text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
            title="العودة إلى غرفة الشات فوراً"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة للشات</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 min-h-0 overflow-hidden max-w-7xl w-full mx-auto md:border-x border-slate-200 bg-white text-black">
        <AdminControlSuite
          currentUser={currentUser as AdminSuiteUser}
          initialTab={initialTab}
          initialThemeToEdit={initialThemeToEdit}
          onTabChange={(tab) => {
            requestAdminTabData(socket, tab);
          }}
          onRequestRegisteredMembers={() => {
            socket?.emit('getRegisteredMembers', { version: regMembersVersionRef.current });
          }}
          registeredMembersCount={registeredMembersCount || allRegisteredMembers.length}
          onLoadMoreLogs={() => {
            socket?.emit('getMonitorLogs', { limit: 1000 });
          }}
          rosterUsers={rosterUsers as AdminSuiteUser[]}
          allRegisteredMembers={allRegisteredMembers}
          roomsList={roomsList}
          roomStatsData={roomStatsData}
          bannedList={bannedList}
          mutedList={mutedList}
          roomSettings={roomSettings}
          serverSecurity={serverSecurity}
          likesSettings={likesSettings}
          staffMemos={staffMemos}
          monitorLogs={monitorLogs}
          monitoredWordsList={monitoredWordsList}
          filterAlerts={filterAlertsList}
          shortcuts={shortcuts}
          onUpdateLikesSettings={(newLikes) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً لحفظ الإعدادات.', 'error');
              return;
            }
            const prevLikes = likesSettings;
            setLikesSettings((prev) => ({ ...prev, ...newLikes }));
            socket.emit('updateLikesSettings', newLikes, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false) {
                setLikesSettings(prevLikes);
                if (res.error) showToast(res.error, 'error');
              }
            });
          }}
          onAdminAction={(action, targetUsername, value, reason) => {
            handleAdminAction(action, targetUsername || '', value, reason);
          }}
          onManualBan={(username, ip, reason) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً لتنفيذ الحظر.', 'error');
              return;
            }
            socket.emit('manualBan', { username, ip, reason }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onUpdateSecurity={(newSettings) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً لحفظ الأمان.', 'error');
              return;
            }
            socket.emit('updateServerSecurity', newSettings, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onUpdateRoomDetails={(data) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً لتحديث الغرفة.', 'error');
              return;
            }
            socket.emit('updateRoomDetails', data, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAddStaffMemo={(text, priority) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('addStaffMemo', { text, priority }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onDeleteStaffMemo={(memoId) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('deleteStaffMemo', { memoId }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAddMonitoredWord={(word) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('addMonitoredWord', { word }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onRemoveMonitoredWord={(word) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('removeMonitoredWord', { word }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAddShortcut={(trigger, replacement) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('addShortcut', { trigger, replacement }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onDeleteShortcut={(shortcutId) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('deleteShortcut', { shortcutId }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onUpdateShortcut={(id, trigger, replacement) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('updateShortcut', { id, trigger, replacement }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onClearMonitorLogs={() => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('clearMonitorLogs', (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onClearFilterAlerts={() => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('clearFilterAlerts', (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) {
                showToast(res.error, 'error');
                return;
              }
              setFilterAlertsList([]);
              setFilterAlertsCount(0);
            });
          }}
          onRefreshRoomStats={() => {
            socket?.emit('getRoomStats');
          }}
          onOpenUserProfile={(user) => {
            showToast(
              `تم تحديد [${user.username}] (${getRoleBadge(user.role, rolesConfig).short}) • ${user.room || 'بهو الغرف'}`,
              'info'
            );
          }}
          onSwitchRoom={(roomId) => {
            onSwitchRoom(roomId);
          }}
          onApplyGlobalAppearance={(theme, fontFamily, wallpaper, bubbleStyle) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const payload: Record<string, string> = { theme };
            if (fontFamily) payload.fontFamily = fontFamily;
            if (wallpaper) payload.wallpaper = wallpaper;
            if (bubbleStyle) payload.bubbleStyle = bubbleStyle;
            socket.emit('updateGlobalAppearance', payload, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          customThemes={customThemes}
          chatFontWeight={chatFontWeight}
          onChangeFontWeight={(weight) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const prevWeight = chatFontWeight;
            setChatFontWeight(weight);
            socket.emit('updateGlobalAppearance', { fontWeight: weight }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false) {
                setChatFontWeight(prevWeight);
                if (res.error) showToast(res.error, 'error');
              }
            });
          }}
          memberBannerScale={memberBannerScale}
          memberAvatarScale={memberAvatarScale}
          onChangeMemberMediaScale={(next) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const prevBannerScale = memberBannerScale;
            const prevAvatarScale = memberAvatarScale;
            const payload: { memberBannerScale?: number; memberAvatarScale?: number } = {};
            if (typeof next.memberBannerScale === 'number' && Number.isFinite(next.memberBannerScale)) {
              const clampedBanner = Math.min(240, Math.max(60, Math.round(next.memberBannerScale)));
              setMemberBannerScale(clampedBanner);
              payload.memberBannerScale = clampedBanner;
            }
            if (typeof next.memberAvatarScale === 'number' && Number.isFinite(next.memberAvatarScale)) {
              const clampedAvatar = Math.min(240, Math.max(60, Math.round(next.memberAvatarScale)));
              setMemberAvatarScale(clampedAvatar);
              payload.memberAvatarScale = clampedAvatar;
            }
            if (Object.keys(payload).length > 0) {
              socket.emit('updateGlobalAppearance', payload, (res?: { ok?: boolean; error?: string }) => {
                if (res && res.ok === false) {
                  setMemberBannerScale(prevBannerScale);
                  setMemberAvatarScale(prevAvatarScale);
                  if (res.error) showToast(res.error, 'error');
                }
              });
            }
          }}
          onSaveCustomTheme={(preset) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('saveCustomTheme', preset, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onDeleteCustomTheme={(themeId) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('deleteCustomTheme', { themeId }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          rolesConfig={rolesConfig}
          onSaveRole={(role, permissions) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('saveRole', { role, permissions }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onDeleteRole={(roleId) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('deleteRole', { roleId }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          rolePermissions={rolePermissions}
          onUpdateRolePermissions={(role, permissions) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const prevPermissions = rolePermissions;
            setRolePermissions((prev) => ({
              ...prev,
              [role]: { ...(prev?.[role] || {}), ...permissions }
            }));
            socket.emit('updateRolePermissions', { role, permissions }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false) {
                setRolePermissions(prevPermissions);
                if (res.error) showToast(res.error, 'error');
              }
            });
          }}
          generalWelcome={generalWelcome}
          onUpdateGeneralWelcome={(settings) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const prevWelcome = generalWelcome;
            setGeneralWelcome((prev) => ({ ...prev, ...settings }));
            socket.emit('updateGeneralWelcome', settings, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false) {
                setGeneralWelcome(prevWelcome);
                if (res.error) showToast(res.error, 'error');
              }
            });
          }}
          emblemsConfig={emblemsConfig}
          messageLimits={messageRetentionLimits}
          onUpdateMessageLimits={(limits) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            const prevLimits = messageRetentionLimits;
            setMessageRetentionLimits((prev) => ({ ...prev, ...limits }));
            socket.emit('updateMessageRetentionLimits', limits, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false) {
                setMessageRetentionLimits(prevLimits);
                if (res.error) showToast(res.error, 'error');
              }
            });
          }}
          falconChatBanner={falconChatBanner}
          falconAvatarIcon={falconAvatarIcon}
          appIconUrl={appIconUrl}
          onUpdateFalconAssets={(assets) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('updateFalconAssets', assets, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAddEmblem={(data) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('addEmblem', data, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAddEmblemsBatch={(items) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('addEmblemsBatch', { items }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onDeleteEmblem={(id) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('deleteEmblem', { id }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onUpdateEmojiSize={(emojiSize) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('updateEmblemEmojiSize', { emojiSize }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onAssignMemberBanner={(username, bannerUrl) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('assignMemberBanner', { username, bannerUrl }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onGrantMemberGift={(username, giftUrl, giftTitle) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('grantMemberGift', { username, giftUrl, giftTitle }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onRemoveMemberGift={(username, giftUrl) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('removeMemberGift', { username, giftUrl }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          chatQualitySettings={chatQualitySettings}
          onUpdateChatQuality={(next) =>
            new Promise<{ ok: boolean; error?: string; settings?: ChatQualitySettings }>((resolve) => {
              if (!socket || !socket.connected) {
                resolve({ ok: false, error: 'الاتصال بالخادم غير متاح حالياً. يرجى المحاولة بعد إعادة الاتصال.' });
                return;
              }
              let settled = false;
              const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                resolve({ ok: false, error: 'انتهت مهلة تأكيد الحفظ من الخادم، تحقق من الاتصال.' });
              }, 6000);
              socket.emit(
                'updateChatQualitySettings',
                next,
                (res?: { ok?: boolean; error?: string; settings?: ChatQualitySettings }) => {
                  if (settled) return;
                  settled = true;
                  clearTimeout(timer);
                  if (res?.ok && res.settings) {
                    setChatQualitySettings(res.settings);
                    setServerChatQualitySettings(res.settings);
                  }
                  resolve({
                    ok: Boolean(res?.ok),
                    error: res?.error,
                    settings: res?.settings
                  });
                }
              );
            })
          }
          waitingRoomUsers={waitingRoomUsers}
          onApproveWaitingUser={(username, targetRoom) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('approveWaitingRoomUser', { username, targetRoom }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onApproveAllWaiting={() => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('approveAllWaitingRoom', (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          onRejectWaitingUser={(username, ban, reason) => {
            if (!socket?.connected) {
              showToast('الاتصال بالخادم غير متاح حالياً.', 'error');
              return;
            }
            socket.emit('rejectWaitingRoomUser', { username, ban, reason }, (res?: { ok?: boolean; error?: string }) => {
              if (res && res.ok === false && res.error) showToast(res.error, 'error');
            });
          }}
          socket={socket}
          hideHeaderCloseButton
          onClose={onClose}
          showToast={showToast}
        />
      </main>
    </div>
  );
};
