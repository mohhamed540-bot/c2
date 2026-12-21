import type { ThemeDefinition } from '../components/ThemeAndWallpaperCenter';
import { getApiBaseUrl } from '../utils/apiBase';

// Multi-color Visual Themes Comprehensive Styling Presets (تطبيق كامل للثيم على كافة أجزاء الشات)
export type ThemeId = ThemeDefinition['id'];

export interface ThemeFullStyle {
  headerBg: string;
  headerBorder: string;
  headerAccent: string;
  subHeaderBg: string;
  subHeaderBorder: string;
  subHeaderText?: string;
  bottomBarBg: string;
  bottomBarBorder: string;
  bottomBarText: string;
  inputBarBg?: string;
  inputBarBorder?: string;
  primaryBtn: string;
  appBg: string;
  appText?: string;
  chatBg: string;
  drawerBg: string;
  drawerHeaderBg?: string;
  cardBg: string;
  cardBorder: string;
  accentText: string;
  bubbleTheme: string;
  accentColor?: string;
  bgColorHex?: string;
  fieldBg?: string;
  fieldBorder?: string;
  fieldFocus?: string;
  fieldText?: string;
  fieldPlaceholder?: string;
  recommendedTextColor?: string;
  recommendedNameColor?: string;
}

export const DEFAULT_THEME_ID = 'pearl-gray-calm';

export const DEFAULT_THEME_STYLE: ThemeFullStyle = {
  headerBg: 'bg-[#e2e8f0]',
  headerBorder: 'border-slate-300 shadow-xs',
  headerAccent: 'text-slate-800 font-extrabold',
  subHeaderBg: 'bg-[#cbd5e1]',
  subHeaderBorder: 'border-slate-300',
  subHeaderText: 'text-slate-800 font-bold',
  bottomBarBg: 'bg-[#e2e8f0]',
  bottomBarBorder: 'border-slate-300',
  bottomBarText: 'text-slate-800 font-bold',
  inputBarBg: 'bg-[#f1f5f9]',
  inputBarBorder: 'border-slate-300 shadow-2xs',
  primaryBtn: 'bg-slate-700 hover:bg-slate-800 text-white font-bold shadow-xs',
  appBg: 'bg-[#f1f5f9]',
  appText: 'text-slate-800 font-bold',
  chatBg: 'bg-[#e8ecf2]',
  drawerBg: 'bg-[#f1f5f9] text-slate-800',
  drawerHeaderBg: 'bg-[#e2e8f0] text-slate-800 border-b border-slate-300',
  cardBg: 'bg-white',
  cardBorder: 'border-slate-300 shadow-2xs',
  accentText: 'text-slate-700 font-black',
  bubbleTheme: 'border-slate-300 text-slate-900 bg-white shadow-2xs font-semibold',
  accentColor: '#475569',
  bgColorHex: '#e8ecf2',
  fieldBg: 'bg-white',
  fieldBorder: 'border-slate-300 shadow-2xs',
  fieldFocus: 'focus:border-slate-600 focus:ring-1 focus:ring-slate-400',
  fieldText: 'text-slate-900 font-bold',
  fieldPlaceholder: 'placeholder-slate-400',
  recommendedTextColor: '#0f172a',
  recommendedNameColor: '#1e293b'
};

const themeStyleCache = new Map<string, ThemeFullStyle>([[DEFAULT_THEME_ID, DEFAULT_THEME_STYLE]]);
const pendingThemeLoads = new Map<string, Promise<ThemeFullStyle | null>>();
let builtInThemeMapPromise: Promise<Record<string, ThemeFullStyle>> | null = null;

function isValidThemeFullStyle(value: unknown): value is ThemeFullStyle {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<ThemeFullStyle>;
  return typeof v.appBg === 'string' && typeof v.chatBg === 'string' && typeof v.headerBg === 'string';
}

export function registerThemeStyle(themeId?: string | null, style?: ThemeFullStyle | null): void {
  const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
  if (!cleanId || !isValidThemeFullStyle(style)) return;
  themeStyleCache.set(cleanId, style);
}

export function getCachedThemeStyle(themeId?: string | null): ThemeFullStyle | undefined {
  const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
  if (!cleanId) return DEFAULT_THEME_STYLE;
  return themeStyleCache.get(cleanId);
}

export function hasCachedThemeStyle(themeId?: string | null): boolean {
  const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
  if (!cleanId) return true;
  return themeStyleCache.has(cleanId);
}

export async function loadBuiltInThemeMap(): Promise<Record<string, ThemeFullStyle>> {
  if (!builtInThemeMapPromise) {
    builtInThemeMapPromise = import('./themeStylesMap')
      .then((mod) => {
        const map = mod.THEME_STYLES || {};
        for (const [id, style] of Object.entries(map)) {
          if (isValidThemeFullStyle(style)) {
            themeStyleCache.set(id, style);
          }
        }
        return map;
      })
      .catch((err) => {
        builtInThemeMapPromise = null;
        throw err;
      });
  }
  return builtInThemeMapPromise;
}

export async function ensureThemeStyleLoaded(themeId?: string | null): Promise<ThemeFullStyle | null> {
  const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
  if (!cleanId) return DEFAULT_THEME_STYLE;
  const cached = themeStyleCache.get(cleanId);
  if (cached) return cached;

  const existing = pendingThemeLoads.get(cleanId);
  if (existing) return existing;

  const task = (async (): Promise<ThemeFullStyle | null> => {
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/theme-style/${encodeURIComponent(cleanId)}`);
        if (res.ok) {
          const payload = (await res.json()) as { style?: ThemeFullStyle };
          if (isValidThemeFullStyle(payload?.style)) {
            themeStyleCache.set(cleanId, payload.style);
            return payload.style;
          }
        } else if (res.status === 404) {
          return null;
        }
      } catch {
        // Fallback to lazy theme map chunk when network/endpoint is unavailable
      }
    }
    try {
      const map = await loadBuiltInThemeMap();
      return map[cleanId] || null;
    } catch {
      return null;
    }
  })().finally(() => {
    pendingThemeLoads.delete(cleanId);
  });

  pendingThemeLoads.set(cleanId, task);
  return task;
}

export const getFontFamilyStyle = (font: string) => {
  switch (font) {
    case 'Noto Naskh Arabic':
      return "'Noto Naskh Arabic', 'Traditional Arabic', serif";
    case 'Cairo':
      return "'Cairo', sans-serif";
    case 'Tajawal':
      return "'Tajawal', sans-serif";
    case 'Almarai':
      return "'Almarai', sans-serif";
    case 'Amiri':
      return "'Amiri', serif";
    case 'Aref Ruqaa':
      return "'Aref Ruqaa', cursive";
    default:
      return "'Noto Naskh Arabic', 'Cairo', sans-serif";
  }
};

// Vintage chat animated style emojis
export const VINTAGE_STICKERS = [
  '🌹', '🦅', '👑', '💎', '🔥', '❤️', '😂', '😍', '👏', '🎉',
  '☕', '✨', '🤍', '🌸', '🇸🇦', '🇾🇪', '🇸🇾', '🇩🇿', '🇪🇬', '🇮🇶',
  '😎', '🥳', '🥺', '😡', '🤝', '💯', '🌙', '⚔️', '🕊️', '🏹'
];

// Rich Message Reactions List
export const AVAILABLE_REACTIONS = ['❤️', '😂', '🦅', '🥳', '🔥', '🌹', '👏', '💎', '☕', '⚔️', '🌙', '💯'];

export const FONTS_LIST = [
  { id: 'Noto Naskh Arabic', name: 'خط النسخ العادي (Naskh) - المعتمد والأصيل', family: "'Noto Naskh Arabic', sans-serif" },
  { id: 'Cairo', name: 'خط القاهرة (Cairo) - الأصلي المعتمد', family: "'Cairo', sans-serif" },
  { id: 'Tajawal', name: 'خط تجوال (Tajawal) - حديث وأنيق', family: "'Tajawal', sans-serif" },
  { id: 'Almarai', name: 'خط المراعي (Almarai) - ناعم ومريح', family: "'Almarai', sans-serif" },
  { id: 'Amiri', name: 'خط أميري (Amiri) - كلاسيكي للشعر والأدب', family: "'Amiri', serif" },
  { id: 'Aref Ruqaa', name: 'خط الرقعة (Aref Ruqaa) - أصيل وتراثي', family: "'Aref Ruqaa', cursive" },
];

export interface CustomThemeColors {
  appBg: string;          // خلفية التطبيق العامة
  chatBg: string;         // خلفية ساحة الدردشة
  headerBg: string;       // خلفية الهيدر العلوي
  headerText: string;     // لون خط الهيدر والعناوين
  headerBorder: string;   // لون حدود الهيدر
  subHeaderBg: string;    // خلفية الشريط الفرعي
  subHeaderText: string;  // لون خط الشريط الفرعي
  bottomBarBg: string;    // خلفية الفوتر والشريط السفلي
  bottomBarText: string;  // لون خط الفوتر
  inputBarBg: string;     // خلفية شريط الإدخال
  fieldBg: string;        // خلفية حقول الكتابة
  fieldText: string;      // لون خط حقول الكتابة
  fieldBorder: string;    // لون حدود حقول الكتابة
  bubbleBg: string;       // خلفية فقاعات/خلفيات الرسائل
  bubbleBorder: string;   // لون حدود فقاعات الرسائل
  appText: string;        // لون الخط العام للنصوص
  accentText: string;     // لون الخط المميز (العناوين والشارات)
  primaryBtnBg: string;   // لون خلفية الأزرار الرئيسية
  primaryBtnText: string; // لون نص الأزرار الرئيسية
  drawerBg: string;       // خلفية القوائم الجانبية
  cardBg: string;         // خلفية البطاقات والنوافذ
  cardBorder: string;     // لون حدود البطاقات
}

export interface CustomThemePreset {
  id: string;
  name: string;
  colors: CustomThemeColors;
  createdBy?: string;
  createdAt: number;
}

export const DEFAULT_CUSTOM_THEME_COLORS: CustomThemeColors = {
  appBg: '#0f172a',
  chatBg: '#f8fafc',
  headerBg: '#1e1b18',
  headerText: '#fbbf24',
  headerBorder: '#d97706',
  subHeaderBg: '#292524',
  subHeaderText: '#fde68a',
  bottomBarBg: '#1e1b18',
  bottomBarText: '#fef3c7',
  inputBarBg: '#1e1b18',
  fieldBg: '#ffffff',
  fieldText: '#000000',
  fieldBorder: '#cbd5e1',
  bubbleBg: '#ffffff',
  bubbleBorder: '#e2e8f0',
  appText: '#f8fafc',
  accentText: '#f59e0b',
  primaryBtnBg: '#d97706',
  primaryBtnText: '#000000',
  drawerBg: '#141210',
  cardBg: '#1c1917',
  cardBorder: '#44403c'
};

export function buildThemeFullStyleFromCustom(c: CustomThemeColors): ThemeFullStyle {
  return {
    headerBg: 'ct-header-bg',
    headerBorder: 'ct-header-border shadow-md',
    headerAccent: 'ct-header-text font-extrabold',
    subHeaderBg: 'ct-subheader-bg',
    subHeaderBorder: 'ct-header-border',
    subHeaderText: 'ct-subheader-text font-bold',
    bottomBarBg: 'ct-bottom-bg',
    bottomBarBorder: 'ct-header-border',
    bottomBarText: 'ct-bottom-text font-bold',
    inputBarBg: 'ct-input-bg',
    inputBarBorder: 'ct-header-border',
    primaryBtn: 'ct-primary-btn hover:opacity-90 font-black shadow-md',
    appBg: 'ct-app-bg',
    appText: 'ct-app-text',
    chatBg: 'ct-chat-bg',
    drawerBg: 'ct-drawer-bg ct-app-text',
    drawerHeaderBg: 'ct-header-bg ct-header-text border-b ct-header-border',
    cardBg: 'ct-card-bg',
    cardBorder: 'ct-card-border shadow-sm',
    accentText: 'ct-accent-text font-bold',
    bubbleTheme: 'ct-bubble shadow-xs',
    accentColor: c.primaryBtnBg,
    bgColorHex: c.chatBg,
    fieldBg: 'ct-field-bg',
    fieldBorder: 'ct-field-border',
    fieldFocus: 'focus:ring-2',
    fieldText: 'ct-field-text font-semibold',
    fieldPlaceholder: 'placeholder-slate-400',
    recommendedTextColor: '#000000',
    recommendedNameColor: '#000000'
  };
}

export function parseHexFromStyle(str?: string, fallback: string = '#ffffff'): string {
  if (!str) return fallback;
  const hexMatch = str.match(/#([0-9a-fA-F]{3,8})/);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3 || h.length === 4) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    if (h.length >= 6) {
      return `#${h.slice(0, 6).toLowerCase()}`;
    }
  }

  const s = str.toLowerCase();
  if (s.includes('white')) return '#ffffff';
  if (s.includes('black')) return '#000000';
  if (s.includes('slate-950')) return '#020617';
  if (s.includes('slate-900')) return '#0f172a';
  if (s.includes('slate-800')) return '#1e293b';
  if (s.includes('slate-700')) return '#334155';
  if (s.includes('slate-600')) return '#475569';
  if (s.includes('slate-500')) return '#64748b';
  if (s.includes('slate-400')) return '#94a3b8';
  if (s.includes('slate-300')) return '#cbd5e1';
  if (s.includes('slate-200')) return '#e2e8f0';
  if (s.includes('slate-100')) return '#f1f5f9';
  if (s.includes('slate-50')) return '#f8fafc';
  if (s.includes('amber-900')) return '#78350f';
  if (s.includes('amber-800')) return '#92400e';
  if (s.includes('amber-700')) return '#b45309';
  if (s.includes('amber-600')) return '#d97706';
  if (s.includes('amber-500')) return '#f59e0b';
  if (s.includes('amber-400')) return '#fbbf24';
  if (s.includes('amber-300')) return '#fcd34d';
  if (s.includes('amber-200')) return '#fde68a';
  if (s.includes('amber-100')) return '#fef3c7';
  if (s.includes('amber-50')) return '#fffbeb';
  if (s.includes('yellow-500')) return '#eab308';
  if (s.includes('yellow-400')) return '#facc15';
  if (s.includes('yellow-300')) return '#fde047';
  if (s.includes('emerald-900')) return '#064e3b';
  if (s.includes('emerald-800')) return '#065f46';
  if (s.includes('emerald-700')) return '#047857';
  if (s.includes('emerald-600')) return '#059669';
  if (s.includes('emerald-500')) return '#10b981';
  if (s.includes('emerald-400')) return '#34d399';
  if (s.includes('emerald-100')) return '#d1fae5';
  if (s.includes('emerald-50')) return '#ecfdf5';
  if (s.includes('teal-700')) return '#0f766e';
  if (s.includes('teal-600')) return '#0d9488';
  if (s.includes('teal-500')) return '#14b8a6';
  if (s.includes('cyan-700')) return '#0e7490';
  if (s.includes('cyan-600')) return '#0891b2';
  if (s.includes('cyan-500')) return '#06b6d4';
  if (s.includes('cyan-400')) return '#22d3ee';
  if (s.includes('cyan-300')) return '#67e8f9';
  if (s.includes('sky-900')) return '#0c4a6e';
  if (s.includes('sky-800')) return '#075985';
  if (s.includes('sky-700')) return '#0369a1';
  if (s.includes('sky-600')) return '#0284c7';
  if (s.includes('sky-500')) return '#0ea5e9';
  if (s.includes('sky-400')) return '#38bdf8';
  if (s.includes('sky-200')) return '#bae6fd';
  if (s.includes('sky-100')) return '#e0f2fe';
  if (s.includes('sky-50')) return '#f0f9ff';
  if (s.includes('blue-800')) return '#1e40af';
  if (s.includes('blue-700')) return '#1d4ed8';
  if (s.includes('blue-600')) return '#2563eb';
  if (s.includes('blue-500')) return '#3b82f6';
  if (s.includes('blue-400')) return '#60a5fa';
  if (s.includes('blue-300')) return '#93c5fd';
  if (s.includes('indigo-900')) return '#312e81';
  if (s.includes('indigo-800')) return '#3730a3';
  if (s.includes('indigo-700')) return '#4338ca';
  if (s.includes('indigo-600')) return '#4f46e5';
  if (s.includes('indigo-500')) return '#6366f1';
  if (s.includes('indigo-400')) return '#818cf8';
  if (s.includes('indigo-200')) return '#c7d2fe';
  if (s.includes('indigo-100')) return '#e0e7ff';
  if (s.includes('indigo-50')) return '#eef2ff';
  if (s.includes('purple-700')) return '#7e22ce';
  if (s.includes('purple-600')) return '#9333ea';
  if (s.includes('purple-500')) return '#a855f7';
  if (s.includes('purple-400')) return '#c084fc';
  if (s.includes('purple-300')) return '#d8b4fe';
  if (s.includes('fuchsia-600')) return '#c026d3';
  if (s.includes('fuchsia-500')) return '#d946ef';
  if (s.includes('fuchsia-400')) return '#e879f9';
  if (s.includes('rose-900')) return '#881337';
  if (s.includes('rose-800')) return '#9f1239';
  if (s.includes('rose-700')) return '#be123c';
  if (s.includes('rose-600')) return '#e11d48';
  if (s.includes('rose-500')) return '#f43f5e';
  if (s.includes('rose-400')) return '#fb7185';
  if (s.includes('rose-200')) return '#fecdd3';
  if (s.includes('rose-100')) return '#ffe4e6';
  if (s.includes('rose-50')) return '#fff1f2';
  if (s.includes('stone-900')) return '#1c1917';
  if (s.includes('stone-800')) return '#292524';
  if (s.includes('stone-100')) return '#f5f5f4';
  if (s.includes('stone-50')) return '#fafaf9';
  if (s.includes('orange-600')) return '#ea580c';
  if (s.includes('orange-500')) return '#f97316';
  if (s.includes('orange-400')) return '#fb923c';
  if (s.includes('green-600')) return '#16a34a';
  if (s.includes('green-500')) return '#22c55e';
  if (s.includes('green-400')) return '#4ade80';

  return fallback;
}

export function buildThemeDefinitionFromCustom(preset: CustomThemePreset): ThemeDefinition {
  return {
    id: preset.id,
    name: `${preset.name} 🎨`,
    bg: 'bg-slate-900',
    primary: 'border-amber-400 text-amber-200',
    accent: preset.colors.primaryBtnBg,
    colors: [
      preset.colors.headerBg,
      preset.colors.chatBg,
      preset.colors.primaryBtnBg,
      preset.colors.bubbleBg
    ],
    category: 'royal',
    badge: 'قالب مخصص محفوظ ✨',
    fieldDesc: 'قالب ألوان مخصص تم تنسيقه وحفظه من لوحة التحكم',
    recommendedFontColor: '#000000',
    recommendedNameColor: '#000000'
  };
}

/**
 * Standard WCAG 2.0 / 2.1 Relative Luminance Calculation
 * حساب درجة السطوع النسبي للون وفق معايير إمكانية الوصول العالمية (Luminance)
 * @returns قيمة عشرية بين 0.0 (أسود تماماً) و 1.0 (أبيض تماماً)
 */
export function calculateColorLuminance(color?: string): number {
  if (!color) return 1.0;
  const raw = color.trim().toLowerCase();

  // Known named color fast mappings
  const knownMap: Record<string, [number, number, number]> = {
    white: [255, 255, 255],
    black: [0, 0, 0],
    transparent: [255, 255, 255],
    'slate-950': [2, 6, 23],
    'slate-900': [15, 23, 42],
    'slate-800': [30, 41, 59],
    'slate-700': [51, 65, 85],
    'slate-600': [71, 85, 105],
    'slate-500': [100, 116, 139],
    'slate-400': [148, 163, 184],
    'slate-300': [203, 213, 225],
    'slate-200': [226, 232, 240],
    'slate-100': [241, 245, 249],
    'slate-50': [248, 250, 252],
    'amber-50': [255, 251, 235],
    'amber-100': [254, 243, 199],
    'amber-200': [253, 230, 138],
    'amber-800': [146, 64, 14],
    'amber-900': [120, 53, 15],
    'amber-950': [69, 26, 3],
    'rose-50': [255, 241, 242],
    'rose-100': [255, 228, 230],
    'rose-800': [159, 18, 57],
    'rose-900': [136, 19, 55],
    'rose-950': [76, 5, 25],
    'indigo-50': [238, 242, 255],
    'indigo-100': [224, 231, 255],
    'indigo-800': [55, 48, 163],
    'indigo-900': [49, 46, 129],
    'emerald-50': [236, 253, 245],
    'emerald-800': [6, 95, 70],
    'emerald-900': [6, 78, 59],
    'sky-50': [240, 249, 255],
    'sky-800': [7, 89, 133],
    'sky-900': [12, 74, 110]
  };

  let r: number;
  let g: number;
  let b: number;

  // Check if string contains hex code e.g. bg-[#161f33] or #ffffff
  const hexMatch = raw.match(/#([0-9a-f]{3,8})/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      r = parseInt(hex[0] + hex[0], 16);
      g = parseInt(hex[1] + hex[1], 16);
      b = parseInt(hex[2] + hex[2], 16);
    } else {
      r = parseInt(hex.slice(0, 2), 16) || 0;
      g = parseInt(hex.slice(2, 4), 16) || 0;
      b = parseInt(hex.slice(4, 6), 16) || 0;
    }
  } else {
    // Check rgb / rgba e.g. rgb(245, 158, 11) or rgba(0, 0, 0, 0.5)
    const rgbMatch = raw.match(/rgba?\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)/i);
    if (rgbMatch) {
      r = parseInt(rgbMatch[1], 10) || 0;
      g = parseInt(rgbMatch[2], 10) || 0;
      b = parseInt(rgbMatch[3], 10) || 0;
    } else {
      // Lookup known names or tailwind classes
      const matchedKey = Object.keys(knownMap).find((k) => raw.includes(k));
      if (matchedKey) {
        [r, g, b] = knownMap[matchedKey];
      } else {
        return 0.5; // fallback neutral
      }
    }
  }

  // Convert to sRGB and linearize (WCAG 2.1 formula)
  const sR = r / 255;
  const sG = g / 255;
  const sB = b / 255;
  const rLin = sR <= 0.03928 ? sR / 12.92 : Math.pow((sR + 0.055) / 1.055, 2.4);
  const gLin = sG <= 0.03928 ? sG / 12.92 : Math.pow((sG + 0.055) / 1.055, 2.4);
  const bLin = sB <= 0.03928 ? sB / 12.92 : Math.pow((sB + 0.055) / 1.055, 2.4);

  const lum = 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
  return Math.max(0, Math.min(1, Number(lum.toFixed(4))));
}

/**
 * حساب درجة سطوع الثيم بالكامل بناءً على خلفيته الرئيسية أو منطقة المحادثة
 */
export function getThemeLuminance(themeOrId: ThemeFullStyle | string): number {
  if (typeof themeOrId === 'string') {
    const cached = themeStyleCache.get(themeOrId);
    if (cached) {
      return getThemeLuminance(cached);
    }
    return calculateColorLuminance(themeOrId);
  }
  const colorStr = themeOrId.bgColorHex || themeOrId.chatBg || themeOrId.appBg || '#ffffff';
  return calculateColorLuminance(colorStr);
}

/**
 * دالة استخراج اللون عالي التباين (أبيض أو أسود) بناءً على سطوع الخلفية
 * - خلفية فاتحة (Luminance > 0.45) => نص أسود (#000000 أو #0f172a)
 * - خلفية داكنة (Luminance <= 0.45) => نص أبيض (#ffffff)
 */
export function getContrastTextColor(backgroundColor: string, threshold = 0.45): '#000000' | '#ffffff' {
  const lum = calculateColorLuminance(backgroundColor);
  return lum > threshold ? '#000000' : '#ffffff';
}

export function isColorDark(color?: string): boolean {
  if (!color) return false;
  return calculateColorLuminance(color) < 0.22;
}

export function isColorLight(color?: string): boolean {
  if (!color) return false;
  return calculateColorLuminance(color) > 0.65;
}

/**
 * استخراج لون خلفية فقاعة الرسالة الفعلي بدقة
 */
export function getBubbleEffectiveBgColor(params: {
  isMe: boolean;
  isNight: boolean;
  bubbleStyle?: string;
  curTheme?: ThemeFullStyle;
  isMentioned?: boolean;
  isAlert?: boolean;
}): string {
  if (params.isAlert) return '#fef3c7'; // تنبيه عاجل
  if (params.isMentioned) return '#ffe4e6'; // إشارة منشن
  if (params.bubbleStyle === 'transparent') {
    return params.isNight ? '#0a0f1d' : (params.curTheme?.bgColorHex || '#f8fafc');
  }
  if (params.bubbleStyle === 'neon') {
    return params.isMe ? '#241a12' : '#161f33';
  }
  if (params.bubbleStyle === 'royal-gold') {
    return params.isMe ? '#2a1a06' : '#1b1712';
  }
  if (params.isNight) {
    return params.isMe ? '#241a12' : '#161f33';
  }
  // الوضع النهاري المتناسق مع خلفية الثيم الفاتح
  if (params.isMe) {
    if (params.curTheme && getThemeLuminance(params.curTheme) > 0.45) {
      return parseHexFromStyle(params.curTheme.subHeaderBg, '#f1f5f9');
    }
    return '#fef3c7';
  }
  return '#ffffff';
}

/**
 * ضبط لون نص الرسائل تلقائياً (أبيض أو أسود) بناءً على سطوع فقاعة المحادثة
 * مع ضمان التباين العالي وإمكانية احترام لون الخط المخصص طالما كان متبايناً ومقروءاً
 */
export function getAutoContrastMessageTextColor(params: {
  textColor?: string;
  isMe: boolean;
  isNight: boolean;
  bubbleStyle?: string;
  curTheme?: ThemeFullStyle;
  isMentioned?: boolean;
  isAlert?: boolean;
  forceHighContrast?: boolean;
}): string {
  const bubbleBg = getBubbleEffectiveBgColor(params);
  const bubbleLum = calculateColorLuminance(bubbleBg);
  const isLightSurface = bubbleLum > 0.45;

  // إذا تم تفعيل وضع التباين العالي الإلزامي: إما أبيض ناصع أو أسود فاحم
  if (params.forceHighContrast) {
    return isLightSurface ? '#000000' : '#ffffff';
  }

  // إذا اختار العضو لون نص مخصصاً، يُعرض كما اختاره بالضبط دون أي فحص سطوع أو تغيير
  if (params.textColor) {
    const trimmed = params.textColor.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed && lower !== 'transparent' && lower !== 'inherit') {
      return trimmed;
    }
  }

  // الوضع التلقائي بدون لون مخصص
  return isLightSurface ? '#000000' : '#ffffff';
}

/**
 * غلاف توافقي لضبط لون نص الرسائل باستخدام دالة السطوع والتباين العالي
 */
export function getSafeMessageTextColor(
  textColor: string | undefined,
  isNight: boolean,
  isTransparentBubble: boolean = false,
  extra?: {
    isMe?: boolean;
    bubbleStyle?: string;
    curTheme?: ThemeFullStyle;
    isMentioned?: boolean;
    isAlert?: boolean;
    forceHighContrast?: boolean;
  }
): string {
  return getAutoContrastMessageTextColor({
    textColor,
    isMe: extra?.isMe ?? false,
    isNight,
    bubbleStyle: extra?.bubbleStyle || (isTransparentBubble ? 'transparent' : undefined),
    curTheme: extra?.curTheme,
    isMentioned: extra?.isMentioned,
    isAlert: extra?.isAlert,
    forceHighContrast: extra?.forceHighContrast
  });
}

/**
 * إرجاع لون الحالة والعبارة الشخصية كما اختاره العضو دون أي فحص أو تعديل،
 * أو العودة للون الثيم التلقائي عند عدم التخصيص.
 */
export function resolveReadableStatusColor(
  statusColor?: string,
  _isLightSurface: boolean = false
): string | undefined {
  if (!statusColor || typeof statusColor !== 'string') return undefined;
  const trimmed = statusColor.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'transparent' || lower === 'inherit') {
    return undefined;
  }
  return trimmed;
}

export function resolveReadableNameColor(
  nameColor?: string,
  _isLightSurface: boolean = false
): string | undefined {
  if (!nameColor || typeof nameColor !== 'string') return undefined;
  const trimmed = nameColor.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'transparent' || lower === 'inherit') {
    return undefined;
  }
  return trimmed;
}

export function buildNightModeTheme(base: ThemeFullStyle): ThemeFullStyle {
  return {
    ...base,
    appBg: 'bg-[#070b13]',
    appText: 'text-slate-100 font-bold',
    chatBg: 'bg-[#0a0f1d]',
    headerBg: 'bg-[#111726]',
    headerBorder: 'border-slate-800 shadow-md',
    headerAccent: (() => {
      const ha = base.headerAccent || '';
      if (!ha) return 'text-amber-400 font-extrabold';
      if (/text-(?:black|(?:slate|gray|zinc|neutral|stone)-(?:700|800|900|950))/.test(ha)) {
        return 'text-amber-400 font-extrabold';
      }
      const hexMatch = ha.match(/text-\[#([0-9a-fA-F]{6})\]/);
      if (hexMatch) {
        const hex = hexMatch[1];
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (lum < 0.55) return 'text-amber-400 font-extrabold';
      }
      return ha;
    })(),
    subHeaderBg: 'bg-[#0c1220]',
    subHeaderBorder: 'border-slate-800',
    subHeaderText: 'text-slate-200 font-bold',
    bottomBarBg: 'bg-[#111726]',
    bottomBarBorder: 'border-slate-800',
    bottomBarText: 'text-slate-100 font-bold',
    inputBarBg: 'bg-[#111726]',
    inputBarBorder: 'border-slate-800 shadow-md',
    primaryBtn: base.primaryBtn?.includes('bg-white')
      ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-black shadow-md'
      : base.primaryBtn || 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-black shadow-md',
    drawerBg: 'bg-[#0a0f1d] text-slate-100',
    drawerHeaderBg: 'bg-[#111726] text-slate-100 border-b border-slate-800',
    cardBg: 'bg-[#111726]',
    cardBorder: 'border-slate-800 shadow-md',
    accentText: 'text-amber-400 font-black',
    bubbleTheme: 'border-slate-800 text-slate-100 bg-[#151f33] shadow-md font-semibold',
    accentColor: base.accentColor || '#f59e0b',
    bgColorHex: '#0a0f1d',
    fieldBg: 'bg-[#162035]',
    fieldBorder: 'border-slate-700 shadow-inner',
    fieldFocus: 'focus:border-amber-400 focus:ring-1 focus:ring-amber-400/50',
    fieldText: 'text-white font-bold',
    fieldPlaceholder: 'placeholder-slate-400',
    recommendedTextColor: '#ffffff',
    recommendedNameColor: '#fbbf24'
  };
}

export const TAILWIND_NAME_GRADIENT_TO_CSS: Record<string, string> = {
  'from-amber-400 to-yellow-200': 'linear-gradient(90deg, #fbbf24, #fef08a)',
  'from-rose-400 to-amber-300': 'linear-gradient(90deg, #fb7185, #fcd34d)',
  'from-emerald-400 to-teal-200': 'linear-gradient(90deg, #34d399, #99f6e4)',
  'from-cyan-400 to-blue-400': 'linear-gradient(90deg, #22d3ee, #60a5fa)',
  'from-purple-400 to-pink-400': 'linear-gradient(90deg, #c084fc, #f472b6)',
  'from-white to-slate-300': 'linear-gradient(90deg, #ffffff, #cbd5e1)'
};

export function resolveNameGradientCss(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (TAILWIND_NAME_GRADIENT_TO_CSS[trimmed]) {
    return TAILWIND_NAME_GRADIENT_TO_CSS[trimmed];
  }
  if (/^(linear-gradient|radial-gradient|conic-gradient)\(/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}
