export type AdminNavTabId =
  | 'moderation'
  | 'roomControls'
  | 'security'
  | 'bans'
  | 'broadcast'
  | 'stats'
  | 'memos'
  | 'words'
  | 'shortcuts'
  | 'logs'
  | 'matrix'
  | 'welcome'
  | 'emblems'
  | 'colors'
  | 'bots'
  | 'quality';

export interface AdminNavWindowLike {
  innerWidth?: number;
  navigator?: { standalone?: boolean; userAgent?: string; maxTouchPoints?: number };
  matchMedia?: (query: string) => { matches: boolean };
  location?: {
    search?: string;
    href?: string;
    origin?: string;
    pathname?: string;
    hash?: string;
    assign?: (url: string) => void;
    replace?: (url: string) => void;
  };
  history?: {
    length?: number;
    state?: unknown;
    replaceState?: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
  opener?: unknown;
}

export interface AdminNavDocumentLike {
  referrer?: string;
}

export interface AdminReturnResolutionInput {
  isStandalone: boolean;
  isPwaParam: boolean;
  isOpenedFromChat: boolean;
  historyLength: number;
  hasOpener: boolean;
}

export type AdminReturnAction = 'navigate_chat' | 'close_tab_with_fallback';

export const ADMIN_RETURN_ROOM_KEY = 'hassan_admin_return_room';
export const ADMIN_SWITCH_ROOM_KEY = 'hassan_admin_switch_room';
export const ADMIN_INTERNAL_NAV_KEY = 'hassan_internal_admin_nav_ts';
export const ADMIN_RETURN_ROOM_TTL_MS = 4 * 60 * 60 * 1000;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

let suppressBeforeUnloadUntil = 0;

function getDefaultStorages(): StorageLike[] {
  const list: StorageLike[] = [];
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage) {
      list.push(sessionStorage);
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      list.push(localStorage);
    }
  } catch {}
  return list;
}

function resolveTargetStorages(storage?: StorageLike | null): StorageLike[] {
  if (storage === undefined) {
    return getDefaultStorages();
  }
  return storage ? [storage] : [];
}

function readTimedRoomValue(
  store: StorageLike,
  key: string,
  now: number,
  maxAgeMs: number
): string | null {
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { room?: unknown; ts?: unknown };
      if (parsed && typeof parsed === 'object') {
        const ts = typeof parsed.ts === 'number' ? parsed.ts : 0;
        const room = typeof parsed.room === 'string' ? parsed.room.trim() : '';
        if (!room || (ts > 0 && now - ts > maxAgeMs)) {
          store.removeItem(key);
          return null;
        }
        return room;
      }
    } catch {
      // Fall through to plain string handling
    }
    const plain = raw.trim();
    return plain || null;
  } catch {
    return null;
  }
}

export function markInternalAdminNavigation(
  ttlMs = 8000,
  now = Date.now(),
  storage?: StorageLike | null
): void {
  const expiresAt = now + Math.max(0, ttlMs);
  suppressBeforeUnloadUntil = Math.max(suppressBeforeUnloadUntil, expiresAt);
  const storages = resolveTargetStorages(storage);
  for (const store of storages) {
    try {
      store.setItem(ADMIN_INTERNAL_NAV_KEY, String(expiresAt));
    } catch {}
  }
}

export function shouldSuppressBeforeUnload(
  now = Date.now(),
  storage?: StorageLike | null
): boolean {
  if (now <= suppressBeforeUnloadUntil) {
    return true;
  }
  const storages = resolveTargetStorages(storage);
  for (const store of storages) {
    try {
      const raw = store.getItem(ADMIN_INTERNAL_NAV_KEY);
      if (!raw) continue;
      const expiresAt = Number(raw);
      if (Number.isFinite(expiresAt) && now <= expiresAt) {
        return true;
      }
      store.removeItem(ADMIN_INTERNAL_NAV_KEY);
    } catch {}
  }
  return false;
}

export function resetInternalAdminNavigationForTests(storage?: StorageLike | null): void {
  suppressBeforeUnloadUntil = 0;
  const storages = resolveTargetStorages(storage);
  for (const store of storages) {
    try {
      store.removeItem(ADMIN_INTERNAL_NAV_KEY);
    } catch {}
  }
}

export function isStandaloneAppMode(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined,
  doc: AdminNavDocumentLike | null | undefined = typeof document !== 'undefined' ? document : undefined
): boolean {
  if (!win) return false;
  try {
    if (win.navigator?.standalone === true) {
      return true;
    }
    if (typeof win.matchMedia === 'function') {
      const displayModes = [
        '(display-mode: standalone)',
        '(display-mode: fullscreen)',
        '(display-mode: minimal-ui)',
        '(display-mode: window-controls-overlay)'
      ];
      for (const query of displayModes) {
        if (win.matchMedia(query)?.matches) {
          return true;
        }
      }
    }
    if (typeof doc?.referrer === 'string' && doc.referrer.startsWith('android-app://')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function isMobileClientEnvironment(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined
): boolean {
  if (!win) return false;
  try {
    const ua = typeof win.navigator?.userAgent === 'string' ? win.navigator.userAgent : '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
      return true;
    }
    const width = typeof win.innerWidth === 'number' && Number.isFinite(win.innerWidth) ? win.innerWidth : undefined;
    const coarsePointer =
      typeof win.matchMedia === 'function' ? Boolean(win.matchMedia('(pointer: coarse)')?.matches) : false;
    if (coarsePointer && (width === undefined || width <= 1024)) {
      return true;
    }
    const maxTouchPoints =
      typeof win.navigator?.maxTouchPoints === 'number' ? win.navigator.maxTouchPoints : 0;
    if (maxTouchPoints > 0 && width !== undefined && width <= 900) {
      return true;
    }
    if (width !== undefined && width <= 767) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function shouldOpenAdminAsInAppOverlay(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined,
  doc: AdminNavDocumentLike | null | undefined = typeof document !== 'undefined' ? document : undefined
): boolean {
  return isStandaloneAppMode(win, doc);
}

export function shouldOpenAdminInSameWindow(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined,
  doc: AdminNavDocumentLike | null | undefined = typeof document !== 'undefined' ? document : undefined
): boolean {
  return isStandaloneAppMode(win, doc);
}

export function buildStandaloneAdminPanelUrl(
  tab: AdminNavTabId = 'moderation',
  themeId?: string,
  options?: { standalone?: boolean }
): string {
  const params = new URLSearchParams();
  params.set('tab', tab);
  params.set('from', 'chat');
  const standalone =
    typeof options?.standalone === 'boolean' ? options.standalone : isStandaloneAppMode();
  if (standalone) {
    params.set('pwa', '1');
  }
  if (themeId) {
    params.set('theme', themeId);
  }
  return `/admin?${params.toString()}`;
}

export function buildReturnToChatUrl(options?: {
  fromAdmin?: boolean;
  switchRoom?: string;
}): string {
  const params = new URLSearchParams();
  if (options?.fromAdmin !== false) {
    params.set('from', 'admin');
  }
  const cleanSwitchRoom =
    typeof options?.switchRoom === 'string' ? options.switchRoom.trim() : '';
  if (cleanSwitchRoom) {
    params.set('switchRoom', cleanSwitchRoom);
  }
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

export function resolveAdminReturnAction(input: AdminReturnResolutionInput): AdminReturnAction {
  if (
    input.isStandalone ||
    input.isPwaParam ||
    !input.isOpenedFromChat ||
    (!input.hasOpener && input.historyLength > 1)
  ) {
    return 'navigate_chat';
  }
  return 'close_tab_with_fallback';
}

export function markPendingAdminReturnRoom(
  room?: string,
  storage?: StorageLike | null,
  now = Date.now()
): void {
  const storages = resolveTargetStorages(storage);
  if (storages.length === 0) return;
  const cleanRoom = (typeof room === 'string' && room.trim()) || 'الغرفة العامة';
  const serialized = JSON.stringify({ room: cleanRoom, ts: now });
  for (const store of storages) {
    try {
      store.setItem(ADMIN_RETURN_ROOM_KEY, serialized);
    } catch {}
  }
}

export function markPendingAdminSwitchRoom(
  room: string,
  storage?: StorageLike | null,
  now = Date.now()
): void {
  const cleanRoom = typeof room === 'string' ? room.trim() : '';
  if (!cleanRoom) return;
  const storages = resolveTargetStorages(storage);
  const serialized = JSON.stringify({ room: cleanRoom, ts: now });
  for (const store of storages) {
    try {
      store.setItem(ADMIN_SWITCH_ROOM_KEY, serialized);
    } catch {}
  }
  markPendingAdminReturnRoom(cleanRoom, storage, now);
}

export function consumePendingAdminSwitchRoom(
  storage?: StorageLike | null,
  now = Date.now(),
  maxAgeMs = ADMIN_RETURN_ROOM_TTL_MS
): string | null {
  const storages = resolveTargetStorages(storage);
  if (storages.length === 0) return null;
  let resolvedRoom: string | null = null;
  for (const store of storages) {
    const val = readTimedRoomValue(store, ADMIN_SWITCH_ROOM_KEY, now, maxAgeMs);
    if (val && !resolvedRoom) {
      resolvedRoom = val;
    }
    try {
      store.removeItem(ADMIN_SWITCH_ROOM_KEY);
    } catch {}
  }
  return resolvedRoom;
}

export function clearPendingAdminReturnRoom(storage?: StorageLike | null): void {
  suppressBeforeUnloadUntil = 0;
  const storages = resolveTargetStorages(storage);
  for (const store of storages) {
    try {
      store.removeItem(ADMIN_RETURN_ROOM_KEY);
      store.removeItem(ADMIN_SWITCH_ROOM_KEY);
      store.removeItem(ADMIN_INTERNAL_NAV_KEY);
    } catch {}
  }
}

export function peekPendingAdminReturnRoom(
  storage?: StorageLike | null,
  now = Date.now(),
  maxAgeMs = ADMIN_RETURN_ROOM_TTL_MS
): string | null {
  const storages = resolveTargetStorages(storage);
  if (storages.length === 0) return null;
  for (const store of storages) {
    const switchRoom = readTimedRoomValue(store, ADMIN_SWITCH_ROOM_KEY, now, maxAgeMs);
    if (switchRoom) return switchRoom;
  }
  for (const store of storages) {
    const returnRoom = readTimedRoomValue(store, ADMIN_RETURN_ROOM_KEY, now, maxAgeMs);
    if (returnRoom) return returnRoom;
  }
  return null;
}

export function hasPendingAdminReturnContext(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined,
  doc: AdminNavDocumentLike | null | undefined = typeof document !== 'undefined' ? document : undefined,
  storage?: StorageLike | null,
  now = Date.now(),
  maxAgeMs = ADMIN_RETURN_ROOM_TTL_MS
): boolean {
  try {
    const search = win?.location?.search || '';
    if (search) {
      const params = new URLSearchParams(search);
      if (params.get('from') === 'admin') return true;
      const switchRoom = params.get('switchRoom');
      if (switchRoom && switchRoom.trim()) return true;
    }
  } catch {}
  if (peekPendingAdminReturnRoom(storage, now, maxAgeMs)) {
    return true;
  }
  try {
    const ref = typeof doc?.referrer === 'string' ? doc.referrer.trim() : '';
    if (ref) {
      const parsedRef = new URL(ref, win?.location?.origin || 'http://localhost');
      const sameOrigin = !win?.location?.origin || parsedRef.origin === win.location.origin;
      if (sameOrigin && (parsedRef.pathname === '/admin' || parsedRef.pathname.startsWith('/admin/'))) {
        return true;
      }
    }
  } catch {}
  return false;
}

export function consumeAdminReturnUrlParams(
  win: AdminNavWindowLike | null | undefined = typeof window !== 'undefined'
    ? (window as unknown as AdminNavWindowLike)
    : undefined,
  storage?: StorageLike | null,
  now = Date.now()
): { fromAdmin: boolean; switchRoom: string | null } {
  if (!win?.location?.search) {
    return { fromAdmin: false, switchRoom: null };
  }
  try {
    const params = new URLSearchParams(win.location.search);
    const fromAdmin = params.get('from') === 'admin';
    const rawSwitchRoom = params.get('switchRoom');
    const switchRoom = rawSwitchRoom && rawSwitchRoom.trim() ? rawSwitchRoom.trim() : null;
    if (switchRoom) {
      markPendingAdminSwitchRoom(switchRoom, storage, now);
    } else if (fromAdmin && !peekPendingAdminReturnRoom(storage, now)) {
      markPendingAdminReturnRoom('الغرفة العامة', storage, now);
    }
    if (fromAdmin || rawSwitchRoom !== null) {
      if (fromAdmin) params.delete('from');
      if (rawSwitchRoom !== null) params.delete('switchRoom');
      const nextQs = params.toString();
      const basePath = win.location.pathname || '/';
      const hash = win.location.hash || '';
      const nextUrl = `${basePath}${nextQs ? `?${nextQs}` : ''}${hash}`;
      if (typeof win.history?.replaceState === 'function') {
        win.history.replaceState(win.history.state ?? null, '', nextUrl);
      }
    }
    return { fromAdmin, switchRoom };
  } catch {
    return { fromAdmin: false, switchRoom: null };
  }
}

export const ADMIN_CHAT_BRIDGE_CHANNEL = 'hassan-chat-admin-bridge';

export type AdminChatBridgeMessage =
  | { type: 'ping-chat-tab'; requestId: string }
  | { type: 'chat-tab-alive'; requestId: string; room?: string; username?: string }
  | { type: 'focus-chat-tab' }
  | { type: 'switch-room'; roomId: string };

export function postAdminChatBridgeMessage(message: AdminChatBridgeMessage): boolean {
  if (typeof BroadcastChannel === 'undefined') return false;
  try {
    const channel = new BroadcastChannel(ADMIN_CHAT_BRIDGE_CHANNEL);
    channel.postMessage(message);
    channel.close();
    return true;
  } catch {
    return false;
  }
}

export function probeLiveChatTab(
  timeoutMs = 180
): Promise<{ alive: boolean; room?: string; username?: string }> {
  if (typeof window === 'undefined') {
    return Promise.resolve({ alive: false });
  }
  let hasLiveOpener = false;
  try {
    hasLiveOpener = Boolean(window.opener && !window.opener.closed);
  } catch {
    hasLiveOpener = false;
  }
  if (typeof BroadcastChannel === 'undefined') {
    return Promise.resolve({ alive: hasLiveOpener });
  }
  return new Promise((resolve) => {
    let settled = false;
    let channel: BroadcastChannel | null = null;
    const requestId = `probe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const finish = (result: { alive: boolean; room?: string; username?: string }) => {
      if (settled) return;
      settled = true;
      try {
        channel?.close();
      } catch {}
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({ alive: hasLiveOpener });
    }, Math.max(40, timeoutMs));
    try {
      channel = new BroadcastChannel(ADMIN_CHAT_BRIDGE_CHANNEL);
      channel.onmessage = (ev: MessageEvent<AdminChatBridgeMessage>) => {
        const msg = ev?.data;
        if (msg && msg.type === 'chat-tab-alive' && msg.requestId === requestId) {
          clearTimeout(timer);
          finish({ alive: true, room: msg.room, username: msg.username });
        }
      };
      channel.postMessage({ type: 'ping-chat-tab', requestId } satisfies AdminChatBridgeMessage);
    } catch {
      clearTimeout(timer);
      finish({ alive: hasLiveOpener });
    }
  });
}

export function navigateToAdminFromChat(adminUrl: string, currentRoom?: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (shouldOpenAdminInSameWindow()) {
    markPendingAdminReturnRoom(currentRoom);
    markInternalAdminNavigation(10000);
    window.location.assign(adminUrl);
    return;
  }
  const link = document.createElement('a');
  link.href = adminUrl;
  link.target = '_blank';
  link.rel = 'opener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function navigateToChatFromAdmin(options?: {
  room?: string;
  switchRoom?: string;
}): void {
  if (typeof window === 'undefined') return;
  const targetSwitchRoom =
    typeof options?.switchRoom === 'string' && options.switchRoom.trim()
      ? options.switchRoom.trim()
      : undefined;
  const targetRoom = targetSwitchRoom || options?.room;
  if (targetSwitchRoom) {
    markPendingAdminSwitchRoom(targetSwitchRoom);
  } else {
    markPendingAdminReturnRoom(targetRoom);
  }
  markInternalAdminNavigation(10000);
  const url = buildReturnToChatUrl({
    fromAdmin: true,
    switchRoom: targetSwitchRoom
  });
  window.location.replace(url);
}
