// Plain-text sanitizer: strips null/control chars and trims without HTML-entity mangling (&quot;/&#39;)
export function sanitizeText(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

/**
 * URL Sanitizer to prevent malicious URI execution (javascript:, vbscript:, data:text/html, data:image/svg+xml)
 */
export function sanitizeUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript|file):/i.test(trimmed)) {
    return '';
  }
  if (/^\/(?!\/)/.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:(?:image\/(?:png|jpeg|jpg|webp|gif|heic|heif)|audio\/(?:mpeg|mp3|ogg|opus|wav|webm|aac|mp4|m4a)|video\/(?:mp4|webm|quicktime|mov|3gp|x-m4v));base64,/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function sanitizeSafeGiftOrEmblemUrl(url?: string | null, fallbackIcon?: string): string {
  const std = sanitizeUrl(url);
  if (std) return std;
  if (typeof url === 'string') {
    const trimmed = url.trim();
    if (trimmed.length > 0 && trimmed.length <= 32768 && /^data:image\/svg\+xml/i.test(trimmed)) {
      try {
        const commaIdx = trimmed.indexOf(',');
        if (commaIdx !== -1) {
          const meta = trimmed.slice(0, commaIdx).toLowerCase();
          const payload = trimmed.slice(commaIdx + 1);
          const decoded = meta.includes(';base64')
            ? Buffer.from(payload, 'base64').toString('utf8')
            : decodeURIComponent(payload);
          const norm = decoded.trim();
          const startsSvg = norm.startsWith('<svg') || /^<\?xml[\s\S]*?<svg/i.test(norm);
          const hasDangerous =
            /<!(?:doctype|entity)\b/i.test(norm) ||
            /<script/i.test(norm) ||
            /<foreignObject/i.test(norm) ||
            /<iframe/i.test(norm) ||
            /<object/i.test(norm) ||
            /<embed/i.test(norm) ||
            /<(?:animate|set|use)\b/i.test(norm) ||
            /\son[a-z]+\s*=/i.test(norm) ||
            /javascript:|vbscript:/i.test(norm) ||
            /(?:xlink:)?href\s*=\s*["']\s*(?:https?:|data:|\/\/)/i.test(norm);
          if (startsSvg && !hasDangerous) {
            return trimmed;
          }
        }
      } catch {}
    }
  }
  const cleanIcon = typeof fallbackIcon === 'string' ? sanitizeText(fallbackIcon).slice(0, 8).trim() : '';
  if (cleanIcon) {
    const escaped = cleanIcon.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60" width="60" height="60"><circle cx="30" cy="30" r="26" fill="#0f172a" stroke="#fbbf24" stroke-width="2.5"/><text x="30" y="37" font-size="26" text-anchor="middle" dominant-baseline="central">${escaped}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }
  return '';
}

export function sanitizeCssColor(val?: string | null): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (
    /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ||
    /^(?:rgb|hsl)a?\(\s*[0-9.%\s,/]+\)$/i.test(trimmed) ||
    /^(?:transparent|inherit|currentColor|[a-zA-Z]{3,24})$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
}

export function sanitizeCssValue(val?: string | null): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/(expression\s*\(|javascript:|vbscript:|<\/?\s*script|@import|behavior\s*:)/i.test(trimmed)) {
    return undefined;
  }
  if (trimmed.length > 500) return undefined;
  return trimmed.replace(/[\u0000-\u001F\u007F;{}]/g, '');
}
