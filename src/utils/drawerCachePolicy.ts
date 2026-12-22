export type KeepAliveDrawerKey = 'rooms' | 'users' | 'wall' | 'pm' | 'settings';

export const KEEP_ALIVE_DRAWERS: readonly KeepAliveDrawerKey[] = [
  'rooms',
  'users',
  'wall',
  'pm',
  'settings'
] as const;

export const DRAWER_SKELETON_DELAY_MS = 150;
export const DRAWER_SYNC_COOLDOWN_MS = 25_000;
export const DRAWER_IDLE_PREFETCH_DELAY_MS = 600;
export const LOGIN_IDLE_PREFETCH_DELAY_MS = 1000;

export function isKeepAliveDrawer(
  drawer: string
): drawer is KeepAliveDrawerKey {
  return (KEEP_ALIVE_DRAWERS as readonly string[]).includes(drawer);
}

export function shouldPrefetchDrawers(
  effectiveMode?: string,
  conn?: { saveData?: boolean; effectiveType?: string } | null
): boolean {
  if (effectiveMode === 'weak') return false;
  if (conn?.saveData === true) return false;
  const effType = String(conn?.effectiveType || '').trim().toLowerCase();
  if (effType === 'slow-2g' || effType === '2g') return false;
  return true;
}

export function shouldSkipDrawerSync(params: {
  lastFetchedAt: number;
  now: number;
  hasCachedData: boolean;
  cooldownMs?: number;
  hasVersionMismatch?: boolean;
}): boolean {
  const {
    lastFetchedAt,
    now,
    hasCachedData,
    cooldownMs = DRAWER_SYNC_COOLDOWN_MS,
    hasVersionMismatch = false
  } = params;
  if (hasVersionMismatch) return false;
  if (!hasCachedData || lastFetchedAt <= 0) return false;
  return now - lastFetchedAt < cooldownMs;
}
