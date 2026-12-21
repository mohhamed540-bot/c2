import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';
import sharp from 'sharp';

const SAFE_MAX_INPUT_PIXELS = 40_000_000;
import {
  computeAppIconCacheVersion,
  isCustomAppIconUrl,
  isSvgAppIconUrl
} from '../../src/utils/appIconSync.ts';

export type AppIconVariant = '192' | '512' | 'maskable' | 'apple' | 'favicon';

interface RenderedIconEntry {
  buffer: Buffer;
  contentType: string;
}

const MAX_REMOTE_ICON_BYTES = 8 * 1024 * 1024;
const RENDER_CACHE_MAX_VARIANTS = 8;
let cachedSourceUrl = '';
const renderedVariantCache = new Map<string, RenderedIconEntry>();

export function clearAppIconRenderCache(): void {
  cachedSourceUrl = '';
  renderedVariantCache.clear();
}

function isBlockedPrivateIp(ip: string): boolean {
  const host = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split('.').map((n) => Number(n));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
      return true;
    }
    const mappedDotted = host.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mappedDotted) {
      return isBlockedPrivateIp(mappedDotted[1]);
    }
    const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedPrivateIp(ipv4);
    }
    if (host.startsWith('::ffff:')) return true;
  }
  return false;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedPrivateIp(host);
  }
  return false;
}

async function resolvesToPrivateAddress(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedPrivateHost(host)) return true;
  if (net.isIP(host)) return false;
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) return true;
    return records.some((rec) => isBlockedPrivateIp(rec.address));
  } catch {
    return true;
  }
}

function decodeSvgDataUri(dataUri: string): Buffer | null {
  const commaIdx = dataUri.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUri.slice(0, commaIdx).toLowerCase();
  const payload = dataUri.slice(commaIdx + 1);
  try {
    const buf = header.includes(';base64')
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8');
    return buf.length > 0 && buf.length <= MAX_REMOTE_ICON_BYTES ? buf : null;
  } catch {
    return null;
  }
}

async function resolveIconSourceBuffer(
  appIconUrl: string,
  uploadsDir: string
): Promise<{ buffer: Buffer; isSvg: boolean } | null> {
  const trimmed = appIconUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/svg+xml')) {
    const buf = decodeSvgDataUri(trimmed);
    return buf ? { buffer: buf, isSvg: true } : null;
  }

  if (trimmed.startsWith('data:image/')) {
    const match = trimmed.match(/^data:image\/[^;]+;base64,(.+)$/i);
    if (!match) return null;
    try {
      const buf = Buffer.from(match[1], 'base64');
      return buf.length > 0 && buf.length <= MAX_REMOTE_ICON_BYTES ? { buffer: buf, isSvg: false } : null;
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('/uploads/')) {
    const rel = trimmed.replace(/^\/uploads\/+/, '');
    const resolvedBase = path.resolve(uploadsDir);
    const candidate = path.resolve(resolvedBase, rel);
    if (!candidate.startsWith(resolvedBase + path.sep) || !fs.existsSync(candidate)) {
      return null;
    }
    try {
      const buf = fs.readFileSync(candidate);
      return buf.length > 0 && buf.length <= MAX_REMOTE_ICON_BYTES
        ? { buffer: buf, isSvg: candidate.toLowerCase().endsWith('.svg') }
        : null;
    } catch {
      return null;
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
    if (await resolvesToPrivateAddress(parsed.hostname)) {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    timer.unref?.();
    try {
      const res = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: 'error',
        headers: { Accept: 'image/*,*/*;q=0.8' }
      });
      if (!res.ok) return null;
      const contentLen = Number(res.headers.get('content-length') || '0');
      if (contentLen > MAX_REMOTE_ICON_BYTES) return null;
      const ab = await res.arrayBuffer();
      if (ab.byteLength === 0 || ab.byteLength > MAX_REMOTE_ICON_BYTES) return null;
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      const isSvg = ctype.includes('image/svg+xml') || isSvgAppIconUrl(trimmed);
      return { buffer: Buffer.from(ab), isSvg };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export async function renderAppIconVariant(
  appIconUrl: string,
  variant: AppIconVariant,
  uploadsDir: string
): Promise<RenderedIconEntry | null> {
  if (!isCustomAppIconUrl(appIconUrl)) return null;
  const trimmed = appIconUrl.trim();

  if (cachedSourceUrl !== trimmed) {
    cachedSourceUrl = trimmed;
    renderedVariantCache.clear();
  }

  const cached = renderedVariantCache.get(variant);
  if (cached) return cached;

  const src = await resolveIconSourceBuffer(trimmed, uploadsDir);
  if (!src) return null;

  try {
    let entry: RenderedIconEntry;
    if (variant === 'favicon' && src.isSvg) {
      entry = { buffer: src.buffer, contentType: 'image/svg+xml; charset=utf-8' };
    } else if (variant === 'maskable') {
      const inner = await sharp(src.buffer, { limitInputPixels: SAFE_MAX_INPUT_PIXELS })
        .resize(400, 400, { fit: 'contain', background: { r: 2, g: 6, b: 23, alpha: 0 } })
        .png({ compressionLevel: 9 })
        .toBuffer();
      const out = await sharp({
        create: {
          width: 512,
          height: 512,
          channels: 4,
          background: { r: 2, g: 6, b: 23, alpha: 1 }
        }
      })
        .composite([{ input: inner, gravity: 'center' }])
        .png({ compressionLevel: 9 })
        .toBuffer();
      entry = { buffer: out, contentType: 'image/png' };
    } else if (variant === 'apple') {
      const out = await sharp(src.buffer, { limitInputPixels: SAFE_MAX_INPUT_PIXELS })
        .resize(180, 180, { fit: 'cover', position: 'centre' })
        .flatten({ background: '#020617' })
        .png({ compressionLevel: 9 })
        .toBuffer();
      entry = { buffer: out, contentType: 'image/png' };
    } else {
      const size = variant === '512' ? 512 : 192;
      const out = await sharp(src.buffer, { limitInputPixels: SAFE_MAX_INPUT_PIXELS })
        .resize(size, size, { fit: 'cover', position: 'centre' })
        .png({ compressionLevel: 9 })
        .toBuffer();
      entry = { buffer: out, contentType: 'image/png' };
    }

    if (renderedVariantCache.size >= RENDER_CACHE_MAX_VARIANTS) {
      renderedVariantCache.clear();
    }
    renderedVariantCache.set(variant, entry);
    return entry;
  } catch {
    return null;
  }
}

export function buildDynamicManifestJson(
  baseManifest: Record<string, unknown>,
  appIconUrl?: string | null,
  explicitVersion?: string | null
): Record<string, unknown> {
  if (!isCustomAppIconUrl(appIconUrl)) {
    return baseManifest;
  }
  const ver = (explicitVersion && explicitVersion.trim()) || computeAppIconCacheVersion(appIconUrl) || 'custom';
  const suffix = `?v=${encodeURIComponent(ver)}`;
  const isSvg = isSvgAppIconUrl(appIconUrl);

  const dynamicIcons: Array<Record<string, string>> = [
    {
      src: `/pwa-192x192.png${suffix}`,
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any'
    },
    {
      src: `/pwa-512x512.png${suffix}`,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any'
    },
    {
      src: `/pwa-maskable-512x512.png${suffix}`,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable'
    }
  ];
  if (isSvg) {
    dynamicIcons.push({
      src: `/favicon.svg${suffix}`,
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any'
    });
  }

  const baseShortcuts = Array.isArray(baseManifest.shortcuts) ? baseManifest.shortcuts : [];
  const nextShortcuts = baseShortcuts.map((sc) => {
    if (!sc || typeof sc !== 'object') return sc;
    return {
      ...(sc as Record<string, unknown>),
      icons: [{ src: `/pwa-192x192.png${suffix}`, sizes: '192x192', type: 'image/png' }]
    };
  });

  return {
    ...baseManifest,
    icons: dynamicIcons,
    shortcuts: nextShortcuts
  };
}
