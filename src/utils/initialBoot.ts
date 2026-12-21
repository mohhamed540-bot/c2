import { getApiBaseUrl } from './apiBase';
import {
  readDeltaCache,
  rehydrateEmblemsConfigFromIdb,
  saveDeltaCachePatch,
  type PersistedEmblemsConfig
} from './clientDeltaCache';
import { ensureFontLoaded } from './fontLoader';
import { applyLiveDocumentAppIcon } from './appIconSync';
import { setServerChatQualitySettings } from './networkQualityEngine';
import {
  registerThemeStyle,
  type CustomThemePreset,
  type ThemeFullStyle
} from '../constants/themeStyles';
import type {
  ChatQualitySettings,
  LikesThresholdSettings,
  RoleDefinition,
  RolePermissions
} from '../types/chat';
import type { EmblemsConfig } from './emblemsSystem';

export interface InitialBootAppearancePayload {
  success?: boolean;
  appearanceVersion?: string;
  emblemsVersion?: string;
  rolesVersion?: string;
  qualityVersion?: string;
  bannerUrl?: string;
  logoUrl?: string;
  appIconUrl?: string;
  appIconVersion?: string;
  theme?: string;
  activeThemeStyle?: ThemeFullStyle;
  fontFamily?: string;
  fontWeight?: 'thin' | 'normal' | 'default' | 'bold' | 'black';
  wallpaper?: string;
  bubbleStyle?: string;
  customThemes?: CustomThemePreset[];
  memberBannerScale?: number;
  memberAvatarScale?: number;
  generalWelcome?: { enabled: boolean; message: string; title: string };
  marqueeTicker?: string;
  rolesConfig?: RoleDefinition[];
  rolePermissions?: Record<string, RolePermissions>;
  likesSettings?: Partial<LikesThresholdSettings>;
  chatQualitySettings?: ChatQualitySettings;
  dehydratedEmblems?: PersistedEmblemsConfig;
  emblemsConfig?: EmblemsConfig;
  bootBgHex?: string;
  isDarkBoot?: boolean;
}

let resolvedBootPayload: InitialBootAppearancePayload | null = null;
let didResolveInitialAppearance = false;

export function readWindowBootAppearance(): InitialBootAppearancePayload | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { __CHATHASSAN_BOOT__?: InitialBootAppearancePayload };
  let raw = win.__CHATHASSAN_BOOT__;
  if ((!raw || typeof raw !== 'object') && typeof document !== 'undefined') {
    try {
      const el = document.getElementById('__chathassan_boot__');
      if (el?.textContent) {
        const parsed = JSON.parse(el.textContent) as InitialBootAppearancePayload;
        if (parsed && typeof parsed === 'object') {
          raw = parsed;
          win.__CHATHASSAN_BOOT__ = parsed;
        }
      }
    } catch {
      // Ignore malformed boot JSON
    }
  }
  if (!raw || typeof raw !== 'object') return null;
  if (raw.dehydratedEmblems && !raw.emblemsConfig) {
    raw.emblemsConfig = rehydrateEmblemsConfigFromIdb(raw.dehydratedEmblems);
  }
  if (raw.theme && raw.activeThemeStyle) {
    registerThemeStyle(raw.theme, raw.activeThemeStyle);
  }
  return raw;
}

export function getResolvedBootAppearance(): InitialBootAppearancePayload | null {
  return resolvedBootPayload || readWindowBootAppearance();
}

export function hasResolvedInitialAppearance(): boolean {
  return didResolveInitialAppearance || Boolean(readWindowBootAppearance()?.success);
}

export function applyBootPayloadToClientState(data: InitialBootAppearancePayload): InitialBootAppearancePayload {
  if (data.dehydratedEmblems && !data.emblemsConfig) {
    data.emblemsConfig = rehydrateEmblemsConfigFromIdb(data.dehydratedEmblems);
  }
  if (data.theme && data.activeThemeStyle) {
    registerThemeStyle(data.theme, data.activeThemeStyle);
  }
  if (data.fontFamily) {
    ensureFontLoaded(data.fontFamily);
  }
  const effectiveAppIconUrl = data.appIconUrl ?? data.emblemsConfig?.appIconUrl;
  if (effectiveAppIconUrl !== undefined) {
    applyLiveDocumentAppIcon(effectiveAppIconUrl, data.appIconVersion);
  }
  if (data.chatQualitySettings) {
    setServerChatQualitySettings(data.chatQualitySettings);
  }

  const currentCache = readDeltaCache();
  saveDeltaCachePatch({
    versions: {
      ...(data.appearanceVersion ? { appearance: data.appearanceVersion } : {}),
      ...(data.emblemsVersion && data.emblemsConfig ? { emblems: data.emblemsVersion } : {}),
      ...(data.rolesVersion && data.rolesConfig ? { roles: data.rolesVersion } : {}),
      ...(data.qualityVersion && data.chatQualitySettings ? { quality: data.qualityVersion } : {})
    },
    data: {
      globalAppearance: {
        ...(data.theme ? { theme: data.theme } : {}),
        ...(data.theme && data.activeThemeStyle
          ? { activeThemeId: data.theme, activeThemeStyle: data.activeThemeStyle }
          : {}),
        ...(data.fontFamily ? { fontFamily: data.fontFamily } : {}),
        ...(data.fontWeight ? { fontWeight: data.fontWeight } : {}),
        ...(data.wallpaper ? { wallpaper: data.wallpaper } : {}),
        ...(data.bubbleStyle ? { bubbleStyle: data.bubbleStyle } : {}),
        ...(data.bannerUrl !== undefined ? { bannerUrl: data.bannerUrl } : {}),
        ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl } : {}),
        ...(data.appIconUrl !== undefined ? { appIconUrl: data.appIconUrl } : {}),
        ...(data.appIconVersion !== undefined ? { appIconVersion: data.appIconVersion } : {}),
        ...(Array.isArray(data.customThemes) ? { customThemes: data.customThemes } : {}),
        ...(typeof data.memberBannerScale === 'number' ? { memberBannerScale: data.memberBannerScale } : {}),
        ...(typeof data.memberAvatarScale === 'number' ? { memberAvatarScale: data.memberAvatarScale } : {})
      },
      ...(data.emblemsConfig ? { emblemsConfig: data.emblemsConfig } : {}),
      ...(Array.isArray(data.rolesConfig) ? { rolesConfig: data.rolesConfig } : {}),
      ...(data.rolePermissions ? { rolePermissions: data.rolePermissions } : {}),
      ...(data.generalWelcome ? { generalWelcome: data.generalWelcome } : {}),
      ...(data.likesSettings ? { likesSettings: data.likesSettings } : {}),
      ...(data.chatQualitySettings ? { chatQualitySettings: data.chatQualitySettings } : {}),
      ...(typeof data.marqueeTicker === 'string'
        ? {
            serverSecurity: {
              ...(currentCache.data.serverSecurity || {}),
              marqueeTicker: data.marqueeTicker
            }
          }
        : {})
    }
  });

  resolvedBootPayload = data;
  didResolveInitialAppearance = true;
  return data;
}

/**
 * Resolves live appearance before React mounts:
 * 1) Reads synchronous server-injected window.__CHATHASSAN_BOOT__ (0ms, zero flash).
 * 2) Otherwise fetches /api/initial-appearance (when deltaCache is unpopulated) prior to first paint.
 */
export async function ensureInitialBootAppearance(timeoutMs = 1500): Promise<InitialBootAppearancePayload | null> {
  if (typeof window === 'undefined') return null;

  const windowBoot = readWindowBootAppearance();
  if (windowBoot && windowBoot.success) {
    return applyBootPayloadToClientState(windowBoot);
  }

  if (readDeltaCache().versions.appearance) {
    didResolveInitialAppearance = true;
    return null;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/initial-appearance`, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res.ok) return null;
    const data = (await res.json()) as InitialBootAppearancePayload;
    if (data && data.success) {
      return applyBootPayloadToClientState(data);
    }
  } catch {
    // Offline or network timeout fallback: App proceeds with cached/default values gracefully
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
  return null;
}
