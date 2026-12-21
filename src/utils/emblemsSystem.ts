import React from 'react';
import { optimizeCloudinaryImageUrl } from './mediaUrl';
import { escapeXml } from './sharedHelpers';

export type EmblemType = 'banner' | 'gift' | 'sticker' | 'emoji';

export interface EmblemItem {
  id: string;
  type: EmblemType;
  title: string;
  imageUrl: string;
  shortcut?: string; // e.g. "ف1", "ف2", "ف3"
  codeNumber?: number;
  targetMember?: string;
  requiredRole?: string;
  createdAt: number;
  createdBy?: string;
}

export type EmojiSizeSetting = 'small' | 'default' | 'large';

export interface EmblemsConfig {
  items: EmblemItem[];
  emojiSize: EmojiSizeSetting;
  falconChatBanner?: string;
  falconAvatarIcon?: string;
  appIconUrl?: string;
}

// Helper to generate compact high-contrast SVG Data URIs for 500x50 Name Logos / Banners
export function createBannerSvgDataUri(
  title: string,
  gradientFrom: string,
  gradientTo: string,
  accentColor: string,
  iconSymbol: string
): string {
  const safeTitle = escapeXml(title);
  const safeFrom = escapeXml(gradientFrom);
  const safeTo = escapeXml(gradientTo);
  const safeAccent = escapeXml(accentColor);
  const safeIcon = escapeXml(iconSymbol);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 50" width="500" height="50"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${safeFrom}" stop-opacity=".95"/><stop offset=".5" stop-color="#0a0a14" stop-opacity=".98"/><stop offset="1" stop-color="${safeTo}" stop-opacity=".95"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fef08a"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#fef08a"/></linearGradient></defs><rect x="2" y="2" width="496" height="46" rx="10" fill="url(#b)" stroke="${safeAccent}" stroke-width="2"/><rect x="6" y="6" width="488" height="38" rx="8" fill="none" stroke="${safeAccent}" stroke-width=".8" stroke-dasharray="6,4" opacity=".6"/><circle cx="28" cy="25" r="14" fill="${safeFrom}" stroke="${safeAccent}" stroke-width="1.5"/><text x="28" y="30" font-size="14" text-anchor="middle" dominant-baseline="central">${safeIcon}</text><circle cx="472" cy="25" r="14" fill="${safeTo}" stroke="${safeAccent}" stroke-width="1.5"/><text x="472" y="30" font-size="14" text-anchor="middle" dominant-baseline="central">${safeIcon}</text><text x="250" y="32" font-family="sans-serif" font-weight="900" font-size="21" text-anchor="middle" fill="url(#g)">${safeTitle}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Helper to generate compact 48x48 icon SVG Data URIs for Gifts & Badges
export function createGiftSvgDataUri(symbol: string, bgColor: string, borderColor: string): string {
  const safeSymbol = escapeXml(symbol);
  const safeBg = escapeXml(bgColor);
  const safeBorder = escapeXml(borderColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60" width="48" height="48"><defs><radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${safeBg}"/><stop offset="1" stop-color="#020617" stop-opacity=".9"/></radialGradient></defs><circle cx="30" cy="30" r="26" fill="url(#g)" stroke="${safeBorder}" stroke-width="2.5"/><circle cx="30" cy="30" r="22" fill="none" stroke="${safeBorder}" stroke-width="1" stroke-dasharray="3,3" opacity=".7"/><text x="30" y="38" font-size="26" text-anchor="middle" dominant-baseline="central">${safeSymbol}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Helper to generate compact expressive 64x64 custom emoji faces
export function createCustomEmojiSvgDataUri(emojiFace: string, bgGradientStart: string, bgGradientEnd: string): string {
  const safeFace = escapeXml(emojiFace);
  const safeStart = escapeXml(bgGradientStart);
  const safeEnd = escapeXml(bgGradientEnd);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="64" height="64"><defs><radialGradient id="f" cx="40%" cy="40%" r="60%"><stop offset="0" stop-color="${safeStart}"/><stop offset="1" stop-color="${safeEnd}"/></radialGradient></defs><circle cx="40" cy="40" r="36" fill="url(#f)" stroke="#fef08a" stroke-width="2"/><text x="40" y="50" font-size="44" text-anchor="middle" dominant-baseline="central">${safeFace}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Pre-seeded Default Emblems Library (cleared so custom replacements can be uploaded)
export const DEFAULT_EMBLEMS: EmblemItem[] = [];

export function getEmojiSizeClass(size: EmojiSizeSetting): string {
  switch (size) {
    case 'small':
      return 'w-6 h-6 max-w-[24px] max-h-[24px]';
    case 'large':
      return 'w-11 h-11 max-w-[44px] max-h-[44px]';
    case 'default':
    default:
      return 'w-8 h-8 max-w-[32px] max-h-[32px]';
  }
}

const customEmojiMapCache = new WeakMap<EmblemItem[], Map<string, EmblemItem>>();

function getCustomEmojiLookupMap(emojisList: EmblemItem[]): Map<string, EmblemItem> {
  const cached = customEmojiMapCache.get(emojisList);
  if (cached) return cached;
  const map = new Map<string, EmblemItem>();
  for (let i = 0; i < emojisList.length; i++) {
    const e = emojisList[i];
    if (e.type === 'emoji' && e.shortcut) {
      map.set(e.shortcut.trim(), e);
    }
  }
  customEmojiMapCache.set(emojisList, map);
  return map;
}

/**
 * نظام الاستبدال الآلي للوجوه التعبيرية (Emoji Parser):
 * يبحث في النص عن الأكواد التسلسلية مثل "ف1"، "ف2"، "ف3"... ويستبدلها بعنصر صورة <img>
 * بحجم العرض المحدد، مع الحفاظ على سلامة بقية النص والمسافات.
 */
export function parseCustomEmojisInText(
  text: string,
  emojisList: EmblemItem[],
  emojiSize: EmojiSizeSetting = 'default'
): React.ReactNode {
  if (!text || !text.includes('ف') || !Array.isArray(emojisList) || emojisList.length === 0) {
    return text;
  }

  const map = getCustomEmojiLookupMap(emojisList);
  if (map.size === 0) return text;

  // Regex pattern matching "ف" followed by one or more digits: e.g. ف1, ف2, ف10
  const tokenRegex = /(ف\d+)/g;
  const parts = text.split(tokenRegex);

  if (parts.length <= 1) return text;

  const sizeClass = getEmojiSizeClass(emojiSize);

  return parts.map((part, idx) => {
    const matched = map.get(part);
    const matchedUrl = matched?.imageUrl?.trim();
    if (matched && matchedUrl) {
      return React.createElement('img', {
        key: `emoji-token-${idx}-${part}`,
        src: optimizeCloudinaryImageUrl(matchedUrl, { maxWidth: 44, quality: 'low' }) || matchedUrl,
        alt: matched.shortcut || part,
        title: `${matched.shortcut}: ${matched.title}`,
        className: `${sizeClass} inline-block align-middle mx-1 object-contain select-none transition-transform hover:scale-125`,
        loading: 'lazy',
        decoding: 'async'
      });
    }
    return part;
  });
}

// Helper to generate compact responsive chat header banners for falcon_chat_banner
export function createFalconChatBannerSvg(
  title: string,
  subtitle: string,
  gradientFrom: string,
  gradientTo: string,
  accentColor: string
): string {
  const safeTitle = escapeXml(title);
  const safeSubtitle = escapeXml(subtitle);
  const safeFrom = escapeXml(gradientFrom);
  const safeTo = escapeXml(gradientTo);
  const safeAccent = escapeXml(accentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 570" width="600" height="285"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${safeFrom}"/><stop offset=".5" stop-color="#070a13"/><stop offset="1" stop-color="${safeTo}"/></linearGradient><linearGradient id="gt" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fef08a"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#d97706"/></linearGradient></defs><rect width="1200" height="570" fill="url(#bg)"/><circle cx="600" cy="210" r="140" fill="none" stroke="${safeAccent}" stroke-width="2.5" stroke-dasharray="8,6" opacity=".6"/><circle cx="600" cy="210" r="120" fill="#0d111e" stroke="${safeAccent}" stroke-width="3"/><text x="600" y="240" font-size="100" text-anchor="middle" dominant-baseline="central">🦅</text><text x="600" y="380" font-family="sans-serif" font-weight="900" font-size="54" text-anchor="middle" fill="url(#gt)">${safeTitle}</text><text x="600" y="445" font-family="sans-serif" font-weight="700" font-size="26" text-anchor="middle" fill="#e2e8f0" opacity=".9">${safeSubtitle}</text><rect x="20" y="20" width="1160" height="530" rx="24" fill="none" stroke="${safeAccent}" stroke-width="2" opacity=".5"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Helper to generate compact Falcon Avatar Icons (falcon_avatar_icon)
export function createFalconAvatarSvg(
  symbol: string = '🦅',
  bgColor1: string = '#78350f',
  bgColor2: string = '#1e1b4b',
  borderColor: string = '#f59e0b'
): string {
  const safeSymbol = escapeXml(symbol);
  const safeColor1 = escapeXml(bgColor1);
  const safeColor2 = escapeXml(bgColor2);
  const safeBorder = escapeXml(borderColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="96" height="96"><defs><radialGradient id="a" cx="35%" cy="35%" r="65%"><stop offset="0" stop-color="${safeColor1}"/><stop offset="1" stop-color="${safeColor2}"/></radialGradient></defs><circle cx="100" cy="100" r="92" fill="url(#a)" stroke="${safeBorder}" stroke-width="6"/><circle cx="100" cy="100" r="82" fill="none" stroke="${safeBorder}" stroke-width="1.8" stroke-dasharray="6,4" opacity=".8"/><text x="100" y="118" font-size="94" text-anchor="middle" dominant-baseline="central">${safeSymbol}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Helper to generate compact squircle App / PWA Icons (app_icon)
export function createAppIconSvg(
  symbol: string = '🦅',
  bgColor1: string = '#0f172a',
  bgColor2: string = '#020617',
  accentColor: string = '#f59e0b'
): string {
  const safeSymbol = escapeXml(symbol);
  const safeBg1 = escapeXml(bgColor1);
  const safeBg2 = escapeXml(bgColor2);
  const safeAccent = escapeXml(accentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="abg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${safeBg1}"/><stop offset="100%" stop-color="${safeBg2}"/></linearGradient></defs><rect width="100" height="100" rx="24" fill="url(#abg)" stroke="${safeAccent}" stroke-width="3"/><circle cx="50" cy="50" r="36" fill="none" stroke="${safeAccent}" stroke-width="1.4" stroke-dasharray="4,3" opacity=".55"/><text x="50" y="54" font-size="48" text-anchor="middle" dominant-baseline="central">${safeSymbol}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEFAULT_FALCON_CHAT_BANNER = '';

export const DEFAULT_FALCON_AVATAR_ICON = '';

export const DEFAULT_APP_ICON = '';

export const DEFAULT_EMBLEMS_CONFIG: EmblemsConfig = {
  items: DEFAULT_EMBLEMS,
  emojiSize: 'default',
  falconChatBanner: DEFAULT_FALCON_CHAT_BANNER,
  falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON,
  appIconUrl: DEFAULT_APP_ICON
};

export const createGiftBadgeSvgDataUri = createGiftSvgDataUri;
export const createStickerSvgDataUri = createBannerSvgDataUri;

