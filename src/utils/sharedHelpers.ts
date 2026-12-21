export function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return clamp(num, min, max);
}

export function clampIntPositive(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return clamp(Math.floor(num), min, max);
}

export const PURPOSE_MAX_BYTES: Record<string, number> = {
  frame: 55 * 1024, // 55 KB
  memberbg: 65 * 1024, // 65 KB
  avatar: 32 * 1024, // 32 KB
  profile: 60 * 1024, // 60 KB
  banner: 65 * 1024, // 65 KB
  emoji: 14 * 1024, // 14 KB
  sticker: 28 * 1024, // 28 KB
  gift: 24 * 1024, // 24 KB
  emblem: 20 * 1024, // 20 KB
  room: 90 * 1024, // 90 KB
  chat: 120 * 1024, // 120 KB
  pm: 120 * 1024, // 120 KB
  wall: 140 * 1024, // 140 KB
  story: 140 * 1024 // 140 KB
};

export function computeServerByteWidthScaling(rawLevel?: number): {
  level: number;
  byteScale: number;
  widthScale: number;
} {
  const level = Math.round(clampNumber(rawLevel, 10, 100, 90));
  const byteScale =
    level >= 90
      ? Number((1 - ((level - 90) / 10) * 0.25).toFixed(3))
      : Number((1 + ((90 - level) / 80) * 2.2).toFixed(3));
  const widthScale =
    level >= 90
      ? Number((1 - ((level - 90) / 10) * 0.18).toFixed(3))
      : Number((1 + ((90 - level) / 80) * 1.1).toFixed(3));
  return { level, byteScale, widthScale };
}
