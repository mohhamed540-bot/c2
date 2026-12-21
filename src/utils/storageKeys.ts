export const APP_SESSION_KEYS = {
  SESSION_TOKEN: 'hassanpro_session_token',
  SESSION_USERNAME: 'hassanpro_session_username',
  CURRENT_USER: 'hassanpro_current_user',
  ROOM_MESSAGES: 'hassanpro_room_messages',
  PRIVATE_MESSAGES: 'hassanpro_private_messages',
  UNREAD_PM: 'hassanpro_unread_pm',
  NOTIF_BANNER_DISMISSED: 'hassanpro_notif_banner_dismissed',
  SYS_FONTS_V1: 'hassanpro_sys_fonts_v1',
  DEV_UID: 'hassanpro_dev_uid',
  ADMIN_INITIAL_TAB: 'hassan_admin_initial_tab',
  ADMIN_INITIAL_THEME: 'hassan_admin_initial_theme',
  CHUNK_RELOAD_AT: 'chathassan_chunk_reload_at'
} as const;

export const APP_LOCAL_KEYS = {
  LAST_SEEN_WALL: 'hassanpro_last_seen_wall',
  IGNORED_USERS: 'hassanpro_ignored_users',
  STARRED_MESSAGES: 'hassanpro_starred_messages',
  NOTIFICATIONS_GRANTED: 'hassanpro_notifications_granted',
  DEV_UID: 'hassanpro_dev_uid',
  PHONE_FP_ID: 'hassanpro_phone_fp_id',
  MASTER_VOLUME: 'hassanpro_master_volume',
  MSG_SOUND: 'hassanpro_msg_sound',
  JOIN_SOUND: 'hassanpro_join_sound',
  PRIVATE_SOUND: 'hassanpro_private_sound',
  MENTION_SOUND: 'hassanpro_mention_sound',
  ALERT_SOUND: 'hassanpro_alert_sound',
  SOUNDS_MUTED: 'hassanpro_sounds_muted',
  USER_FLAG_LEGACY: 'hassanpro_user_flag',
  MIC_CHECKED: 'ch_mic_checked',
  DRAWER_SNAPSHOT_CACHE: 'ch_drawer_snapshot_v1'
} as const;

function getStorageSafe(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readMigratedStorage(kind: 'local' | 'session', modernKey: string): string | null {
  const store = getStorageSafe(kind);
  if (!store) return null;
  try {
    return store.getItem(modernKey);
  } catch {
    return null;
  }
}

export function writeMigratedStorage(kind: 'local' | 'session', modernKey: string, value: string): void {
  const store = getStorageSafe(kind);
  if (!store) return;
  try {
    store.setItem(modernKey, value);
  } catch {}
}

export function removeMigratedStorage(kind: 'local' | 'session', modernKey: string): void {
  const store = getStorageSafe(kind);
  if (!store) return;
  try {
    store.removeItem(modernKey);
  } catch {}
}

export const ACCOUNT_SCOPED_LOCAL_KEYS = [
  APP_LOCAL_KEYS.IGNORED_USERS,
  APP_LOCAL_KEYS.STARRED_MESSAGES,
  'ch_pm_pinned',
  'ch_pm_muted',
  'ch_pm_archived',
  'ch_battery_saver',
  'ch_hide_typing_read',
  APP_LOCAL_KEYS.DRAWER_SNAPSHOT_CACHE
] as const;

export function clearAccountScopedLocalStorage(): void {
  const store = getStorageSafe('local');
  if (!store) return;
  for (const key of ACCOUNT_SCOPED_LOCAL_KEYS) {
    try {
      store.removeItem(key);
    } catch {}
  }
}

export function clearAppSessionStorage(): void {
  const store = getStorageSafe('session');
  if (!store) return;
  const knownKeys = new Set<string>(Object.values(APP_SESSION_KEYS));
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k) continue;
      if (knownKeys.has(k) || /^(hassanpro_|hassan_|chathassan_|ch_)/i.test(k)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      store.removeItem(k);
    }
  } catch {
    for (const k of knownKeys) {
      try {
        store.removeItem(k);
      } catch {}
    }
  }
}

export function cleanupLegacyStorageKeysOnce(): void {
  // All storage keys use the unified hassanpro_* namespace directly.
}
