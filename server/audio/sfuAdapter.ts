import crypto from 'crypto';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';

export interface RaiseHandEntry {
  userId: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  requestedAt: number;
}

export interface WatchTogetherState {
  room?: string;
  videoId: string;
  url?: string;
  title: string;
  mediaType?: 'youtube' | 'audio';
  youtubeId?: string;
  isPlaying: boolean;
  positionSeconds: number;
  positionSec?: number;
  updatedBy: string;
  hostUsername?: string;
  hostDisplayName?: string;
  updatedAt?: number;
}

export interface RoomMicTimerInfo {
  slotNumber: number;
  username: string;
  startedAt: number;
  maxDurationSeconds: number;
  expiresAt: number | null;
}

function readNormalizedLiveKitEnv(): { livekitUrl: string; apiKey: string; apiSecret: string } {
  const stripQuotes = (v?: string) => String(v || '').trim().replace(/^["']+|["']+$/g, '').trim();
  let livekitUrl = stripQuotes(process.env.LIVEKIT_URL).replace(/\/+$/, '');
  if (livekitUrl.startsWith('https://')) {
    livekitUrl = `wss://${livekitUrl.slice('https://'.length)}`;
  } else if (livekitUrl.startsWith('http://')) {
    livekitUrl = `ws://${livekitUrl.slice('http://'.length)}`;
  }
  return {
    livekitUrl,
    apiKey: stripQuotes(process.env.LIVEKIT_API_KEY),
    apiSecret: stripQuotes(process.env.LIVEKIT_API_SECRET)
  };
}

// LiveKit SFU configuration (if configured in environment, enables large-room SFU scaling; otherwise seamless Mesh fallback)
export function getSfuCapabilities() {
  const { livekitUrl, apiKey, apiSecret } = readNormalizedLiveKitEnv();
  const enabled = Boolean(livekitUrl && apiKey && apiSecret);
  return {
    sfuEnabled: enabled,
    provider: enabled ? 'livekit' : 'webrtc-mesh',
    maxRecommendedMeshListeners: 14,
    maxPcmFallbackSubscribersPerRoom: 8,
    livekitUrl: enabled ? livekitUrl : undefined
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function createLiveKitRoomToken(params: {
  roomName: string;
  identity: string;
  displayName?: string;
  canPublish: boolean;
  ttlSeconds?: number;
}): { token: string; url: string } | null {
  const { livekitUrl, apiKey, apiSecret } = readNormalizedLiveKitEnv();
  if (!livekitUrl || !apiKey || !apiSecret) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(86400, params.ttlSeconds || 7200));

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: apiKey,
      sub: params.identity,
      name: params.displayName || params.identity,
      nbf: nowSec - 10,
      exp: nowSec + ttl,
      video: {
        room: params.roomName,
        roomJoin: true,
        canPublish: params.canPublish,
        canSubscribe: true,
        canPublishData: true
      }
    })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', apiSecret).update(`${header}.${payload}`).digest()
  );

  return {
    token: `${header}.${payload}.${signature}`,
    url: livekitUrl
  };
}

export function toLiveKitHttpBaseUrl(rawUrl: string): string {
  const cleaned = String(rawUrl || '').trim().replace(/^["']+|["']+$/g, '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('wss://')) return `https://${cleaned.slice('wss://'.length)}`;
  if (cleaned.startsWith('ws://')) return `http://${cleaned.slice('ws://'.length)}`;
  return cleaned;
}

export function createLiveKitRoomAdminToken(
  roomName: string,
  ttlSeconds = 60
): { token: string; httpUrl: string } | null {
  const { livekitUrl, apiKey, apiSecret } = readNormalizedLiveKitEnv();
  const httpUrl = toLiveKitHttpBaseUrl(livekitUrl);
  if (!httpUrl || !apiKey || !apiSecret || !roomName) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(30, Math.min(300, ttlSeconds));

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: apiKey,
      nbf: nowSec - 10,
      exp: nowSec + ttl,
      video: {
        room: roomName,
        roomAdmin: true
      }
    })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', apiSecret).update(`${header}.${payload}`).digest()
  );

  return {
    token: `${header}.${payload}.${signature}`,
    httpUrl
  };
}

export async function removeLiveKitParticipant(params: {
  roomName?: string;
  identity?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ ok: boolean; skipped?: boolean; status?: number; error?: string }> {
  const roomName = String(params.roomName || '').trim();
  const identity = String(params.identity || '').trim();
  if (!roomName || !identity) {
    return { ok: false, skipped: true };
  }

  const adminAuth = createLiveKitRoomAdminToken(roomName, 60);
  if (!adminAuth) {
    return { ok: false, skipped: true };
  }

  const fetchFn = params.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, skipped: true };
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(500, Math.min(10000, params.timeoutMs || 4000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`${adminAuth.httpUrl}/twirp/livekit.RoomService/RemoveParticipant`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminAuth.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        room: roomName,
        identity
      }),
      signal: controller.signal
    });
    if (res.ok) {
      return { ok: true, status: res.status };
    }
    if (res.status === 404) {
      return { ok: true, skipped: true, status: 404 };
    }
    return { ok: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}

// Per-room Raise Hand Queue
const roomRaiseHandQueues = new Map<string, RaiseHandEntry[]>();

export function getRaiseHandQueue(roomId: string): RaiseHandEntry[] {
  return [...(roomRaiseHandQueues.get(roomId) || [])];
}

export function setRaiseHandQueueState(roomId: string, entries: RaiseHandEntry[] | null | undefined): RaiseHandEntry[] {
  const next = Array.isArray(entries) ? entries.slice(0, 30) : [];
  if (next.length === 0) roomRaiseHandQueues.delete(roomId);
  else roomRaiseHandQueues.set(roomId, next);
  return getRaiseHandQueue(roomId);
}

export function getAllRaiseHandQueues(): Record<string, RaiseHandEntry[]> {
  const out: Record<string, RaiseHandEntry[]> = {};
  for (const [roomId, list] of roomRaiseHandQueues.entries()) {
    if (list && list.length > 0) out[roomId] = [...list];
  }
  return out;
}

export function addRaiseHandRequest(roomId: string, entry: RaiseHandEntry): RaiseHandEntry[] {
  const list = roomRaiseHandQueues.get(roomId) || [];
  if (!list.some((e) => e.username.toLowerCase() === entry.username.toLowerCase())) {
    list.push(entry);
    const next = list.slice(0, 30);
    roomRaiseHandQueues.set(roomId, next);
    void sharedClusterStore.syncClusterRaiseHandQueue(
      roomId,
      next as unknown as Array<Record<string, unknown>>
    );
  }
  return getRaiseHandQueue(roomId);
}

export function removeRaiseHandRequest(roomId: string, usernameOrId: string): RaiseHandEntry[] {
  const list = roomRaiseHandQueues.get(roomId) || [];
  const clean = String(usernameOrId || '').trim().toLowerCase();
  const next = list.filter((e) => e.username.toLowerCase() !== clean && e.userId !== usernameOrId);
  if (next.length === 0) roomRaiseHandQueues.delete(roomId);
  else roomRaiseHandQueues.set(roomId, next);
  if (next.length !== list.length) {
    void sharedClusterStore.syncClusterRaiseHandQueue(
      roomId,
      next as unknown as Array<Record<string, unknown>>
    );
  }
  return getRaiseHandQueue(roomId);
}

export function clearUserRaiseHandEverywhere(usernameOrId: string): string[] {
  const affected: string[] = [];
  const clean = String(usernameOrId || '').trim().toLowerCase();
  for (const [roomId, list] of roomRaiseHandQueues.entries()) {
    const next = list.filter((e) => e.username.toLowerCase() !== clean && e.userId !== usernameOrId);
    if (next.length !== list.length) {
      affected.push(roomId);
      if (next.length === 0) roomRaiseHandQueues.delete(roomId);
      else roomRaiseHandQueues.set(roomId, next);
      void sharedClusterStore.syncClusterRaiseHandQueue(
        roomId,
        next as unknown as Array<Record<string, unknown>>
      );
    }
  }
  return affected;
}

// Per-room Watch Together Synchronized Playback
const roomWatchTogetherMap = new Map<string, WatchTogetherState>();

export function getWatchTogetherState(roomId: string): WatchTogetherState | null {
  return roomWatchTogetherMap.get(roomId) || null;
}

export function setWatchTogetherState(roomId: string, state: WatchTogetherState | null): WatchTogetherState | null {
  if (!state) {
    roomWatchTogetherMap.delete(roomId);
    return null;
  }
  roomWatchTogetherMap.set(roomId, state);
  return state;
}

export function clearWatchTogetherHost(hostUsername: string, onlyRoom?: string): string[] {
  const cleanHost = String(hostUsername || '').trim().toLowerCase();
  if (!cleanHost) return [];
  const clearedRooms: string[] = [];
  for (const [roomId, st] of roomWatchTogetherMap.entries()) {
    if (onlyRoom && roomId !== onlyRoom) continue;
    if (st && st.videoId && st.hostUsername && st.hostUsername.trim().toLowerCase() === cleanHost) {
      roomWatchTogetherMap.delete(roomId);
      clearedRooms.push(roomId);
    }
  }
  return clearedRooms;
}

export function exportWatchTogetherStates(): Record<string, WatchTogetherState> {
  const cutoff = Date.now() - 12 * 60 * 60 * 1000;
  const out: Record<string, WatchTogetherState> = {};
  for (const [roomId, st] of roomWatchTogetherMap.entries()) {
    if (!st || !st.videoId) continue;
    if (typeof st.updatedAt === 'number' && st.updatedAt < cutoff) continue;
    out[roomId] = st;
  }
  return out;
}

export function hydrateWatchTogetherStates(data: Record<string, WatchTogetherState> | null | undefined): void {
  roomWatchTogetherMap.clear();
  if (!data || typeof data !== 'object') return;
  const now = Date.now();
  const cutoff = now - 12 * 60 * 60 * 1000;
  for (const [roomId, st] of Object.entries(data)) {
    if (!st || typeof st !== 'object' || !st.videoId) continue;
    const updatedAt = typeof st.updatedAt === 'number' ? st.updatedAt : now;
    if (updatedAt < cutoff) continue;
    const basePos = Math.max(0, Number(st.positionSeconds ?? st.positionSec ?? 0) || 0);
    const elapsedSec = st.isPlaying ? Math.max(0, (now - updatedAt) / 1000) : 0;
    const adjustedPos = Math.round((basePos + elapsedSec) * 10) / 10;
    roomWatchTogetherMap.set(roomId, {
      ...st,
      room: st.room || roomId,
      positionSeconds: adjustedPos,
      positionSec: adjustedPos,
      updatedAt: now
    });
  }
}

