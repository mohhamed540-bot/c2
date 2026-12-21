export const DEFAULT_APP_ICON_URL = '/favicon.svg';
export const DEFAULT_APPLE_TOUCH_ICON_URL = '/apple-touch-icon.png';
export const DEFAULT_PWA_ICON_192_URL = '/pwa-192x192.png';
export const DEFAULT_PWA_ICON_512_URL = '/pwa-512x512.png';
export const DEFAULT_PWA_ICON_MASKABLE_URL = '/pwa-maskable-512x512.png';

export function isCustomAppIconUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return trimmed !== DEFAULT_APP_ICON_URL && trimmed !== DEFAULT_PWA_ICON_192_URL;
}

export function computeAppIconCacheVersion(url?: string | null): string {
  if (!isCustomAppIconUrl(url)) return '';
  const input = String(url).trim();
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isSvgAppIconUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/svg+xml')) return true;
  const cleanPath = trimmed.split('?')[0].split('#')[0];
  return cleanPath.endsWith('.svg');
}

export interface ResolvedHeadIconLinks {
  iconHref: string;
  iconType: string;
  appleTouchHref: string;
  manifestHref: string;
  version: string;
}

export function resolveHeadIconLinks(
  appIconUrl?: string | null,
  explicitVersion?: string | null
): ResolvedHeadIconLinks {
  if (!isCustomAppIconUrl(appIconUrl)) {
    return {
      iconHref: DEFAULT_APP_ICON_URL,
      iconType: 'image/svg+xml',
      appleTouchHref: DEFAULT_APPLE_TOUCH_ICON_URL,
      manifestHref: '/manifest.webmanifest',
      version: ''
    };
  }
  const ver = (explicitVersion && explicitVersion.trim()) || computeAppIconCacheVersion(appIconUrl) || 'custom';
  const isSvg = isSvgAppIconUrl(appIconUrl);
  return {
    iconHref: isSvg ? `/favicon.svg?v=${ver}` : `/pwa-192x192.png?v=${ver}`,
    iconType: isSvg ? 'image/svg+xml' : 'image/png',
    appleTouchHref: `/apple-touch-icon.png?v=${ver}`,
    manifestHref: `/manifest.webmanifest?v=${ver}`,
    version: ver
  };
}

let activeAppIconVersion = '';
let activeAppIconSourceUrl = '';
const appIconChangeListeners = new Set<() => void>();

export function registerAppIconChangeListener(listener: () => void): () => void {
  appIconChangeListeners.add(listener);
  return () => {
    appIconChangeListeners.delete(listener);
  };
}

/**
 * Returns the uploaded custom `app_icon` URL to use as the default member avatar.
 * Returns `''` when no custom `app_icon` is set (never returns the 204 `/favicon.svg` placeholder).
 */
export function getDefaultAppAvatarUrl(): string {
  return activeAppIconSourceUrl;
}

export function subscribeDefaultAppAvatar(listener: () => void): () => void {
  return registerAppIconChangeListener(listener);
}

function readVersionFromDocumentManifestLink(): string {
  if (typeof document === 'undefined') return '';
  try {
    const manifestEl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const href = manifestEl?.getAttribute('href') || '';
    const match = href.match(/[?&]v=([^&#]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  } catch {
    return '';
  }
}

export function getActivePwaIconUrl(size: '192' | '512' = '192'): string {
  const base = size === '512' ? DEFAULT_PWA_ICON_512_URL : DEFAULT_PWA_ICON_192_URL;
  const ver = activeAppIconVersion || readVersionFromDocumentManifestLink();
  return ver ? `${base}?v=${encodeURIComponent(ver)}` : base;
}

export function applyLiveDocumentAppIcon(
  appIconUrl?: string | null,
  explicitVersion?: string | null
): void {
  const links = resolveHeadIconLinks(appIconUrl, explicitVersion);
  const nextVersion = links.version || '';
  const nextSourceUrl = isCustomAppIconUrl(appIconUrl) ? String(appIconUrl).trim() : '';
  const changed = nextVersion !== activeAppIconVersion || nextSourceUrl !== activeAppIconSourceUrl;
  activeAppIconVersion = nextVersion;
  activeAppIconSourceUrl = nextSourceUrl;

  if (typeof document !== 'undefined' && document.head) {
    const iconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconEl) {
      iconEl.setAttribute('href', links.iconHref);
      iconEl.setAttribute('type', links.iconType);
    }

    const appleEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleEl) {
      appleEl.setAttribute('href', links.appleTouchHref);
    }

    const manifestEl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestEl) {
      const isAdminPortal = document.documentElement?.dataset?.portal === 'admin';
      const targetManifestHref = isAdminPortal
        ? links.version
          ? `/admin.webmanifest?v=${links.version}`
          : '/admin.webmanifest'
        : links.manifestHref;
      manifestEl.setAttribute('href', targetManifestHref);
    }
  }

  if (changed) {
    appIconChangeListeners.forEach((listener) => {
      try {
        listener();
      } catch {}
    });
  }
}
