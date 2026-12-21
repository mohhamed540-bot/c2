import type { Dispatch, SetStateAction } from 'react';
import type { TypingUser } from '../types/chat';

export interface PmTypingEntry {
  username: string;
  avatarUrl?: string;
  nameBannerUrl?: string;
  lastTypedAt: number;
}

export type PmTypingMap = Record<string, PmTypingEntry>;

export const TYPING_STALE_MS = 4000;
export const TYPING_PRUNE_INTERVAL_MS = 1000;

const EMPTY_ROOM_TYPING: TypingUser[] = Object.freeze([]) as unknown as TypingUser[];
const EMPTY_PM_TYPING: PmTypingMap = Object.freeze({});

let roomTypingUsers: TypingUser[] = EMPTY_ROOM_TYPING;
let pmTypingUsers: PmTypingMap = EMPTY_PM_TYPING;

const roomListeners = new Set<() => void>();
const pmListeners = new Set<() => void>();

let roomPruneTimer: ReturnType<typeof setInterval> | null = null;
let pmPruneTimer: ReturnType<typeof setInterval> | null = null;

function emitRoom(): void {
  roomListeners.forEach((listener) => listener());
}

function emitPm(): void {
  pmListeners.forEach((listener) => listener());
}

function stopRoomPruneTimer(): void {
  if (roomPruneTimer !== null) {
    clearInterval(roomPruneTimer);
    roomPruneTimer = null;
  }
}

function stopPmPruneTimer(): void {
  if (pmPruneTimer !== null) {
    clearInterval(pmPruneTimer);
    pmPruneTimer = null;
  }
}

export function pruneStaleRoomTyping(now = Date.now()): void {
  if (roomTypingUsers.length === 0) {
    stopRoomPruneTimer();
    return;
  }
  const filtered = roomTypingUsers.filter((u) => now - u.lastTypedAt < TYPING_STALE_MS);
  if (filtered.length !== roomTypingUsers.length) {
    roomTypingUsers = filtered.length === 0 ? EMPTY_ROOM_TYPING : filtered;
    if (roomTypingUsers.length === 0) stopRoomPruneTimer();
    emitRoom();
  }
}

export function pruneStalePmTyping(now = Date.now()): void {
  const keys = Object.keys(pmTypingUsers);
  if (keys.length === 0) {
    stopPmPruneTimer();
    return;
  }
  let changed = false;
  let remaining = 0;
  const next: PmTypingMap = {};
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const entry = pmTypingUsers[k];
    if (entry && now - entry.lastTypedAt < TYPING_STALE_MS) {
      next[k] = entry;
      remaining++;
    } else {
      changed = true;
    }
  }
  if (changed) {
    pmTypingUsers = remaining === 0 ? EMPTY_PM_TYPING : next;
    if (remaining === 0) stopPmPruneTimer();
    emitPm();
  }
}

function ensureRoomPruneTimer(): void {
  if (roomTypingUsers.length === 0) {
    stopRoomPruneTimer();
    return;
  }
  if (roomPruneTimer === null) {
    const timer = setInterval(() => pruneStaleRoomTyping(), TYPING_PRUNE_INTERVAL_MS);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    roomPruneTimer = timer;
  }
}

function ensurePmPruneTimer(): void {
  if (Object.keys(pmTypingUsers).length === 0) {
    stopPmPruneTimer();
    return;
  }
  if (pmPruneTimer === null) {
    const timer = setInterval(() => pruneStalePmTyping(), TYPING_PRUNE_INTERVAL_MS);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    pmPruneTimer = timer;
  }
}

export function subscribeRoomTyping(listener: () => void): () => void {
  roomListeners.add(listener);
  return () => {
    roomListeners.delete(listener);
  };
}

export function getRoomTypingSnapshot(): TypingUser[] {
  return roomTypingUsers;
}

export function getEmptyRoomTypingSnapshot(): TypingUser[] {
  return EMPTY_ROOM_TYPING;
}

export function getRoomTypingSubscriberCount(): number {
  return roomListeners.size;
}

export const setRoomTypingUsers: Dispatch<SetStateAction<TypingUser[]>> = (value) => {
  const prev = roomTypingUsers;
  const resolved = typeof value === 'function' ? (value as (p: TypingUser[]) => TypingUser[])(prev) : value;
  const next = resolved.length === 0 ? EMPTY_ROOM_TYPING : resolved;
  if (next === prev) return;
  roomTypingUsers = next;
  ensureRoomPruneTimer();
  emitRoom();
};

export function subscribePmTyping(listener: () => void): () => void {
  pmListeners.add(listener);
  return () => {
    pmListeners.delete(listener);
  };
}

export function getPmTypingSnapshot(): PmTypingMap {
  return pmTypingUsers;
}

export function getEmptyPmTypingSnapshot(): PmTypingMap {
  return EMPTY_PM_TYPING;
}

export function getIsPmUserTypingSnapshot(usernameLower: string): boolean {
  if (!usernameLower) return false;
  return Boolean(pmTypingUsers[usernameLower]);
}

export function getPmTypingSubscriberCount(): number {
  return pmListeners.size;
}

export const setPmTypingUsers: Dispatch<SetStateAction<PmTypingMap>> = (value) => {
  const prev = pmTypingUsers;
  const resolved = typeof value === 'function' ? (value as (p: PmTypingMap) => PmTypingMap)(prev) : value;
  const next = Object.keys(resolved).length === 0 ? EMPTY_PM_TYPING : resolved;
  if (next === prev) return;
  pmTypingUsers = next;
  ensurePmPruneTimer();
  emitPm();
};

export function isRoomTypingTimerActive(): boolean {
  return roomPruneTimer !== null;
}

export function isPmTypingTimerActive(): boolean {
  return pmPruneTimer !== null;
}

export function resetAllTypingStores(): void {
  const hadRoom = roomTypingUsers.length > 0;
  const hadPm = Object.keys(pmTypingUsers).length > 0;
  roomTypingUsers = EMPTY_ROOM_TYPING;
  pmTypingUsers = EMPTY_PM_TYPING;
  stopRoomPruneTimer();
  stopPmPruneTimer();
  if (hadRoom) emitRoom();
  if (hadPm) emitPm();
}
