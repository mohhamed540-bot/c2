import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import type express from 'express';
import { dataManager } from '../data/dataAdapter.ts';
import { storageManager, validateMediaMagicBytes } from '../storage/storageAdapter.ts';
import { serverLogger as logger } from './logger.ts';
import {
  resolveAllowEphemeralLocalFallback
} from './retentionAndMediaPolicy.ts';
import {
  sanitizeUrl,
  sanitizeSafeGiftOrEmblemUrl
} from './textAndCssSanitizers.ts';
import type {
  ConnectedUser,
  MemberEngagement,
  MembershipDesignCatalog,
  RegisteredMemberInfo
} from '../types.ts';

export function getFlagFromCountryCode(code?: string): string {
  if (!code || code.length !== 2) return '';
  const codePoints = code
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

export function toPublicMediaUrl(url: string, _req?: express.Request): string {
  if (!url) return url;
  if (url.includes('localhost:3000') || url.includes('127.0.0.1:3000')) {
    url = url.replace(/^https?:\/\/(localhost|127\.0\.0\.1):3000/i, '');
  }
  if (/^https?:\/\//i.test(url)) return url;
  const configuredOrigin = process.env.PUBLIC_SERVER_URL || process.env.SERVER_PUBLIC_URL || process.env.STORAGE_PUBLIC_URL_PREFIX;
  if (configuredOrigin) {
    const origin = configuredOrigin.replace(/\/$/, '');
    return `${origin}${url.startsWith('/') ? url : `/${url}`}`;
  }
  return url.startsWith('/') ? url : `/${url}`;
}

export function canUseLocalMediaFallback(): boolean {
  const hasPersistentDisk = Boolean(process.env.UPLOADS_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH);
  return resolveAllowEphemeralLocalFallback({
    isExternalConfigured: storageManager.isExternal(),
    nodeEnv: process.env.NODE_ENV,
    hasPersistentDisk,
    allowEnvVar: process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK
  });
}

/**
 * Cloudinary-only media sanitizer:
 * Never stores data:/Base64 or local /uploads fallback into MongoDB.
 * Converts incoming data: URIs exclusively via Cloudinary and returns undefined on failure.
 */
export async function ensureMediaUrlNotBase64(
  url: string | undefined,
  options?: { allowLocalFallback?: boolean; folder?: string }
): Promise<string | undefined> {
  if (!url || typeof url !== 'string') return url;
  if (!url.startsWith('data:')) {
    const clean = sanitizeUrl(url);
    return clean || undefined;
  }

  if (options?.allowLocalFallback && /^data:image\/svg\+xml/i.test(url.trim())) {
    const safeSvg = sanitizeSafeGiftOrEmblemUrl(url);
    if (safeSvg) return safeSvg;
  }

  try {
    if (url.length > 70 * 1024 * 1024) return undefined;
    const matches = url.match(/^data:([A-Za-z0-9-+/;=,\s]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) return undefined;

    const mime = matches[1].split(';')[0].trim().toLowerCase();
    if (mime.includes('svg') || mime.includes('html') || mime.includes('javascript') || mime.includes('xml')) {
      return undefined;
    }
    const base64Data = matches[2];
    const buffer = Buffer.from(base64Data, 'base64');
    if (!buffer || buffer.length === 0 || buffer.length > 50 * 1024 * 1024) return undefined;

    let ext = '';
    if (mime.includes('png')) ext = 'png';
    else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
    else if (mime.includes('gif')) ext = 'gif';
    else if (mime.includes('webp')) ext = 'webp';
    else if (mime.includes('heic')) ext = 'heic';
    else if (mime.includes('heif')) ext = 'heif';
    else if (mime.includes('webm')) ext = 'webm';
    else if (mime.includes('mp4')) ext = 'mp4';
    else if (mime.includes('quicktime') || mime.includes('mov')) ext = 'mov';
    else if (mime.includes('3gp')) ext = '3gp';
    else if (mime.includes('mpeg') || mime.includes('mp3')) ext = 'mp3';
    else if (mime.includes('aac') || mime.includes('m4a')) ext = 'm4a';
    else if (mime.includes('ogg') || mime.includes('audio') || mime.includes('wav')) ext = 'wav';

    if (!ext) return undefined;
    if (!validateMediaMagicBytes(buffer, ext)) return undefined;

    const filename = `media_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.${ext}`;

    const allowFallback = (options?.allowLocalFallback ?? canUseLocalMediaFallback()) && canUseLocalMediaFallback();
    const uploadResult = await storageManager.saveBuffer(
      buffer,
      filename,
      mime,
      options?.folder || (options?.allowLocalFallback ? 'banners' : 'hassanpro_chat'),
      { allowLocalFallback: allowFallback }
    );
    if (uploadResult && uploadResult.success && uploadResult.url) {
      return toPublicMediaUrl(uploadResult.url);
    }
    return undefined;
  } catch (err) {
    logger.warn('Media upload failed in ensureMediaUrlNotBase64:', err);
    return undefined;
  }
}

/**
 * Robust Password Hashing and Verification using bcrypt (10 salt rounds)
 * With zero-downtime backwards compatibility and automated migration for legacy plain text passwords.
 */
export function hashPassword(plainPassword: string): string {
  if (!plainPassword) return '';
  if (plainPassword.startsWith('$2a$') || plainPassword.startsWith('$2b$')) {
    return plainPassword;
  }
  const salt = bcrypt.genSaltSync(10);
  return bcrypt.hashSync(plainPassword, salt);
}

export function verifyPassword(plainPassword: string, storedHashOrPlain: string): boolean {
  if (!plainPassword || !storedHashOrPlain) return false;
  if (storedHashOrPlain.startsWith('$2a$') || storedHashOrPlain.startsWith('$2b$')) {
    try {
      return bcrypt.compareSync(plainPassword, storedHashOrPlain);
    } catch {
      return false;
    }
  }
  return plainPassword === storedHashOrPlain;
}

export function getDefaultEngagement(): MemberEngagement {
  return {
    activeTimeMinutes: 0,
    messagesSent: 0,
    wallPostsCount: 0,
    micTimeMinutes: 0,
    starsLevel: 0,
    progressPercent: 0
  };
}

export function calculateEngagementStars(eng: MemberEngagement): { starsLevel: number; progressPercent: number } {
  const score = (eng.activeTimeMinutes * 0.5) + (eng.messagesSent * 2) + (eng.wallPostsCount * 8) + (eng.micTimeMinutes * 3);
  let level: number;
  let progress: number;
  if (score < 30) {
    level = score / 30;
    progress = Math.min(100, Math.round((score / 30) * 100));
  } else if (score < 100) {
    level = 1 + (score - 30) / 70;
    progress = Math.min(100, Math.round(((score - 30) / 70) * 100));
  } else if (score < 250) {
    level = 2 + (score - 100) / 150;
    progress = Math.min(100, Math.round(((score - 100) / 150) * 100));
  } else if (score < 500) {
    level = 3 + (score - 250) / 250;
    progress = Math.min(100, Math.round(((score - 250) / 250) * 100));
  } else if (score < 1000) {
    level = 4 + (score - 500) / 500;
    progress = Math.min(100, Math.round(((score - 500) / 500) * 100));
  } else {
    level = 5;
    progress = 100;
  }
  return {
    starsLevel: Math.min(5, Math.max(0, Math.round(level * 10) / 10)),
    progressPercent: progress
  };
}

export function pruneExpiredMemberPerks(
  member: RegisteredMemberInfo | undefined,
  liveUser?: ConnectedUser,
  now = Date.now()
): { changed: boolean; styleChanged: boolean } {
  if (!member || !Array.isArray(member.tempPerks) || member.tempPerks.length === 0) {
    return { changed: false, styleChanged: false };
  }
  const activePerks: Array<{ id: string; type: string; value: string; expiresAt: number }> = [];
  const expiredPerks: Array<{ id: string; type: string; value: string; expiresAt: number }> = [];
  for (const perk of member.tempPerks) {
    if (perk && typeof perk.expiresAt === 'number' && perk.expiresAt > now) {
      activePerks.push(perk);
    } else if (perk) {
      expiredPerks.push(perk);
    }
  }
  if (expiredPerks.length === 0) return { changed: false, styleChanged: false };
  member.tempPerks = activePerks;
  let styleChanged = false;
  for (const exp of expiredPerks) {
    if (exp.type === 'color' && member.nameGradient === exp.value) {
      const stillHasColor = activePerks.some((p) => p.type === 'color' && p.value === exp.value);
      if (!stillHasColor) {
        member.nameGradient = undefined;
        if (liveUser && liveUser.nameGradient === exp.value) {
          liveUser.nameGradient = undefined;
        }
        styleChanged = true;
      }
    } else if (exp.type === 'frame' && member.avatarFrame === exp.value) {
      const stillHasFrame = activePerks.some((p) => p.type === 'frame' && p.value === exp.value);
      if (!stillHasFrame) {
        member.avatarFrame = undefined;
        if (liveUser && liveUser.avatarFrame === exp.value) {
          liveUser.avatarFrame = undefined;
        }
        styleChanged = true;
      }
    }
  }
  return { changed: true, styleChanged };
}

export function sanitizeBgAspect(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Number(Math.max(0.25, Math.min(12, num)).toFixed(4));
}

export function unlinkCatalogUploadIfUnused(
  url: string | undefined,
  membershipDesignCatalog: MembershipDesignCatalog,
  uploadsDir: string
) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const stillReferencedInCatalog =
    membershipDesignCatalog.customFrames.some((f) => f.imageUrl === url) ||
    membershipDesignCatalog.customBgs.some((b) => b.imageUrl === url);
  if (stillReferencedInCatalog) return;
  const resolvedUploadsDir = path.resolve(uploadsDir);
  const safePath = path.resolve(resolvedUploadsDir, path.basename(url));
  if (safePath.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(safePath)) {
    try {
      fs.unlinkSync(safePath);
    } catch {}
  }
}

// Non-blocking compact async JSON mirror writer (prevents main-thread event loop stalls on large datasets)
const pendingLocalMirrorWrites = new Map<string, { payload: unknown; timer: NodeJS.Timeout | null }>();
const inFlightLocalMirrorPromises = new Set<Promise<void>>();

export async function executeCompactLocalJsonWrite(localFile: string, payload: unknown): Promise<void> {
  try {
    await fs.promises.mkdir(path.dirname(localFile), { recursive: true });
    const tmpFile = `${localFile}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(payload), 'utf8');
    await fs.promises.rename(tmpFile, localFile);
  } catch (err) {
    logger.error(`Error writing async local JSON mirror (${path.basename(localFile)}):`, err);
  }
}

export function shouldAllowCompactLocalJsonMirror(): boolean {
  if (dataManager.isCloudConnected()) return false;
  const hasPersistentDisk = Boolean(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH);
  return resolveAllowEphemeralLocalFallback({
    isExternalConfigured: dataManager.isCloudConnected(),
    nodeEnv: process.env.NODE_ENV,
    hasPersistentDisk,
    allowEnvVar: process.env.ALLOW_EPHEMERAL_LOCAL_FALLBACK
  });
}

export function scheduleCompactLocalJsonMirror(localFile: string, payload: unknown, immediate = false): void {
  if (!shouldAllowCompactLocalJsonMirror()) return;
  const existing = pendingLocalMirrorWrites.get(localFile);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }
  if (immediate) {
    pendingLocalMirrorWrites.delete(localFile);
    const p = executeCompactLocalJsonWrite(localFile, payload).finally(() => {
      inFlightLocalMirrorPromises.delete(p);
    });
    inFlightLocalMirrorPromises.add(p);
    return;
  }
  const timer = setTimeout(() => {
    const entry = pendingLocalMirrorWrites.get(localFile);
    pendingLocalMirrorWrites.delete(localFile);
    if (!entry) return;
    const p = executeCompactLocalJsonWrite(localFile, entry.payload).finally(() => {
      inFlightLocalMirrorPromises.delete(p);
    });
    inFlightLocalMirrorPromises.add(p);
  }, 50);
  if (typeof timer.unref === 'function') timer.unref();
  pendingLocalMirrorWrites.set(localFile, { payload, timer });
}

export async function flushLocalJsonMirrors(): Promise<void> {
  const pending = Array.from(pendingLocalMirrorWrites.entries());
  pendingLocalMirrorWrites.clear();
  const writes: Promise<void>[] = [...inFlightLocalMirrorPromises];
  for (const [localFile, entry] of pending) {
    if (entry.timer) clearTimeout(entry.timer);
    writes.push(executeCompactLocalJsonWrite(localFile, entry.payload));
  }
  if (writes.length > 0) {
    await Promise.all(writes);
  }
}
