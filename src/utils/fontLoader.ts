const FONT_STYLESHEETS: Record<string, string> = {
  Almarai: '/fonts/almarai.css',
  Amiri: '/fonts/amiri.css',
  'Aref Ruqaa': '/fonts/aref-ruqaa.css',
  'Noto Naskh Arabic': '/fonts/noto-naskh-arabic.css',
  Tajawal: '/fonts/tajawal.css'
};

const loadedFontKeys = new Set<string>(['Cairo', 'Inter']);

function injectStylesheet(key: string, href: string) {
  if (typeof document === 'undefined') return;
  if (loadedFontKeys.has(key)) return;
  if (document.querySelector(`link[data-chathassan-font="${key}"]`)) {
    loadedFontKeys.add(key);
    return;
  }
  loadedFontKeys.add(key);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-chathassan-font', key);
  document.head.appendChild(link);
}

const FONT_CSS_STACK_BY_ID: Record<string, string> = {
  Cairo: "'Cairo', 'Inter', system-ui, sans-serif",
  Tajawal: "'Tajawal', 'Cairo', system-ui, sans-serif",
  Almarai: "'Almarai', 'Cairo', system-ui, sans-serif",
  Amiri: "'Amiri', Georgia, serif",
  'Aref Ruqaa': "'Aref Ruqaa', Georgia, serif",
  'Noto Naskh Arabic': "'Noto Naskh Arabic', Georgia, serif",
  system: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, Arial, sans-serif"
};

export const DEFAULT_CHAT_FONT_CSS = FONT_CSS_STACK_BY_ID.Cairo;

export function resolveFontCssFamily(fontId?: string | null): string {
  if (!fontId) return DEFAULT_CHAT_FONT_CSS;
  const clean = fontId.trim();
  return FONT_CSS_STACK_BY_ID[clean] || DEFAULT_CHAT_FONT_CSS;
}

/**
 * Loads a secondary Arabic font stylesheet strictly when actively selected by the user or theme.
 */
export function ensureFontLoaded(fontId?: string | null): void {
  if (!fontId) return;
  const clean = fontId.trim();
  const href = FONT_STYLESHEETS[clean];
  if (href) {
    injectStylesheet(clean, href);
  }
}
