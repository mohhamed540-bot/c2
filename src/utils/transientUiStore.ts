import type { Dispatch, SetStateAction } from 'react';

export interface FloatingReactionItem {
  id: string;
  emoji: string;
  left: number;
}

type Listener = () => void;

const EMPTY_REACTIONS: FloatingReactionItem[] = Object.freeze([]) as unknown as FloatingReactionItem[];

let mainUploadProgress: number | null = null;
let wallUploadProgress: number | null = null;
let storyUploadProgress = 0;
let liveFloatingReactions: FloatingReactionItem[] = EMPTY_REACTIONS;

const mainProgressListeners = new Set<Listener>();
const wallProgressListeners = new Set<Listener>();
const storyProgressListeners = new Set<Listener>();
const liveReactionsListeners = new Set<Listener>();

function emit(listeners: Set<Listener>): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber error
    }
  });
}

// --- Main Chat Upload Progress ---
export function subscribeMainUploadProgress(listener: Listener): () => void {
  mainProgressListeners.add(listener);
  return () => {
    mainProgressListeners.delete(listener);
  };
}

export function getMainUploadProgressSnapshot(): number | null {
  return mainUploadProgress;
}

export const setMainUploadProgressState: Dispatch<SetStateAction<number | null>> = (value) => {
  const next = typeof value === 'function' ? value(mainUploadProgress) : value;
  if (next === mainUploadProgress) return;
  mainUploadProgress = next;
  emit(mainProgressListeners);
};

// --- Wall Upload Progress ---
export function subscribeWallUploadProgress(listener: Listener): () => void {
  wallProgressListeners.add(listener);
  return () => {
    wallProgressListeners.delete(listener);
  };
}

export function getWallUploadProgressSnapshot(): number | null {
  return wallUploadProgress;
}

export const setWallUploadProgressState: Dispatch<SetStateAction<number | null>> = (value) => {
  const next = typeof value === 'function' ? value(wallUploadProgress) : value;
  if (next === wallUploadProgress) return;
  wallUploadProgress = next;
  emit(wallProgressListeners);
};

// --- Story Upload Progress ---
export function subscribeStoryUploadProgress(listener: Listener): () => void {
  storyProgressListeners.add(listener);
  return () => {
    storyProgressListeners.delete(listener);
  };
}

export function getStoryUploadProgressSnapshot(): number {
  return storyUploadProgress;
}

export const setStoryUploadProgressState: Dispatch<SetStateAction<number>> = (value) => {
  const next = typeof value === 'function' ? value(storyUploadProgress) : value;
  if (next === storyUploadProgress) return;
  storyUploadProgress = next;
  emit(storyProgressListeners);
};

// --- Live Broadcast Floating Reactions ---
export function subscribeLiveFloatingReactions(listener: Listener): () => void {
  liveReactionsListeners.add(listener);
  return () => {
    liveReactionsListeners.delete(listener);
  };
}

export function getLiveFloatingReactionsSnapshot(): FloatingReactionItem[] {
  return liveFloatingReactions;
}

export function getEmptyLiveFloatingReactionsSnapshot(): FloatingReactionItem[] {
  return EMPTY_REACTIONS;
}

export const setLiveFloatingReactionsState: Dispatch<SetStateAction<FloatingReactionItem[]>> = (value) => {
  const resolved = typeof value === 'function' ? value(liveFloatingReactions) : value;
  const next = resolved.length === 0 ? EMPTY_REACTIONS : resolved;
  if (next === liveFloatingReactions) return;
  liveFloatingReactions = next;
  emit(liveReactionsListeners);
};

export function resetTransientUiStores(): void {
  const hadMain = mainUploadProgress !== null;
  const hadWall = wallUploadProgress !== null;
  const hadStory = storyUploadProgress !== 0;
  const hadReactions = liveFloatingReactions.length > 0;
  mainUploadProgress = null;
  wallUploadProgress = null;
  storyUploadProgress = 0;
  liveFloatingReactions = EMPTY_REACTIONS;
  if (hadMain) emit(mainProgressListeners);
  if (hadWall) emit(wallProgressListeners);
  if (hadStory) emit(storyProgressListeners);
  if (hadReactions) emit(liveReactionsListeners);
}
