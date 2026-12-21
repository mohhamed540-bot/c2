import type { Dispatch, SetStateAction } from 'react';
import type { MicSlot } from '../types/chat';

export interface MicTurnTimerEntry {
  endsAt: number;
  totalSeconds: number;
  username: string;
}

export type MicTurnTimersMap = Record<number, MicTurnTimerEntry>;

export interface LiveMicNetQualitySnapshot {
  label: string;
  tone: 'good' | 'fair' | 'poor';
  jitterMs: number | null;
  lossPct: number | null;
  pingMs: number | null;
}

type Listener = () => void;
type VolumeListener = (volume: number) => void;

export const DEFAULT_MIC_SLOTS: MicSlot[] = [
  { slotNumber: 1, user: null },
  { slotNumber: 2, user: null },
  { slotNumber: 3, user: null },
  { slotNumber: 4, user: null },
  { slotNumber: 5, user: null }
];

const EMPTY_MIC_TURN_TIMERS: MicTurnTimersMap = Object.freeze({});

let currentMicVolume = 0;
let currentMicSlots: MicSlot[] = DEFAULT_MIC_SLOTS;
let currentMicTurnTimers: MicTurnTimersMap = EMPTY_MIC_TURN_TIMERS;
let currentLiveMicNetQuality: LiveMicNetQualitySnapshot | null = null;
let currentPingLatency: number | null = null;

const micVolumeListeners = new Set<VolumeListener>();
const micSlotsListeners = new Set<Listener>();
const micTurnTimersListeners = new Set<Listener>();
const liveMicNetQualityListeners = new Set<Listener>();
const pingLatencyListeners = new Set<Listener>();

function emitSet(listeners: Set<Listener>): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber error
    }
  });
}

// --- Mic Volume (high-frequency audio level metering) ---
export function subscribeMicVolume(listener: VolumeListener): () => void {
  micVolumeListeners.add(listener);
  return () => {
    micVolumeListeners.delete(listener);
  };
}

export function getLatestMicVolume(): number {
  return currentMicVolume;
}

export function publishMicVolume(volume: number): void {
  const next = Number.isFinite(volume) ? volume : 0;
  if (next === currentMicVolume) return;
  currentMicVolume = next;
  micVolumeListeners.forEach((listener) => {
    try {
      listener(next);
    } catch {
      // Ignore subscriber error
    }
  });
}

export const setMicVolumeState: Dispatch<SetStateAction<number>> = (next) => {
  const resolved = typeof next === 'function' ? next(currentMicVolume) : next;
  publishMicVolume(resolved);
};

export function getMicVolumeSubscriberCount(): number {
  return micVolumeListeners.size;
}

// --- Mic Slots ---
export function subscribeMicSlots(listener: Listener): () => void {
  micSlotsListeners.add(listener);
  return () => {
    micSlotsListeners.delete(listener);
  };
}

export function getMicSlotsSnapshot(): MicSlot[] {
  return currentMicSlots;
}

export const setMicSlotsState: Dispatch<SetStateAction<MicSlot[]>> = (value) => {
  const resolved = typeof value === 'function' ? value(currentMicSlots) : value;
  const next = Array.isArray(resolved) && resolved.length > 0 ? resolved : DEFAULT_MIC_SLOTS;
  if (next === currentMicSlots) return;
  currentMicSlots = next;
  emitSet(micSlotsListeners);
};

export function getMicSlotsSubscriberCount(): number {
  return micSlotsListeners.size;
}

// --- Mic Turn Timers ---
export function subscribeMicTurnTimers(listener: Listener): () => void {
  micTurnTimersListeners.add(listener);
  return () => {
    micTurnTimersListeners.delete(listener);
  };
}

export function getMicTurnTimersSnapshot(): MicTurnTimersMap {
  return currentMicTurnTimers;
}

export function getEmptyMicTurnTimersSnapshot(): MicTurnTimersMap {
  return EMPTY_MIC_TURN_TIMERS;
}

export const setMicTurnTimersState: Dispatch<SetStateAction<MicTurnTimersMap>> = (value) => {
  const resolved = typeof value === 'function' ? value(currentMicTurnTimers) : value;
  const next = resolved && Object.keys(resolved).length > 0 ? resolved : EMPTY_MIC_TURN_TIMERS;
  if (next === currentMicTurnTimers) return;
  currentMicTurnTimers = next;
  emitSet(micTurnTimersListeners);
};

export function getMicTurnTimersSubscriberCount(): number {
  return micTurnTimersListeners.size;
}

// --- Live Mic Network Quality ---
export function subscribeLiveMicNetQuality(listener: Listener): () => void {
  liveMicNetQualityListeners.add(listener);
  return () => {
    liveMicNetQualityListeners.delete(listener);
  };
}

export function getLiveMicNetQualitySnapshot(): LiveMicNetQualitySnapshot | null {
  return currentLiveMicNetQuality;
}

export const setLiveMicNetQualityState: Dispatch<SetStateAction<LiveMicNetQualitySnapshot | null>> = (value) => {
  const next = typeof value === 'function' ? value(currentLiveMicNetQuality) : value;
  if (
    next === currentLiveMicNetQuality ||
    (next &&
      currentLiveMicNetQuality &&
      next.label === currentLiveMicNetQuality.label &&
      next.tone === currentLiveMicNetQuality.tone &&
      next.jitterMs === currentLiveMicNetQuality.jitterMs &&
      next.lossPct === currentLiveMicNetQuality.lossPct &&
      next.pingMs === currentLiveMicNetQuality.pingMs)
  ) {
    return;
  }
  currentLiveMicNetQuality = next;
  emitSet(liveMicNetQualityListeners);
};

// --- Socket Ping Latency ---
export function subscribePingLatency(listener: Listener): () => void {
  pingLatencyListeners.add(listener);
  return () => {
    pingLatencyListeners.delete(listener);
  };
}

export function getPingLatencySnapshot(): number | null {
  return currentPingLatency;
}

export const setPingLatencyState: Dispatch<SetStateAction<number | null>> = (value) => {
  const next = typeof value === 'function' ? value(currentPingLatency) : value;
  if (next === currentPingLatency) return;
  currentPingLatency = next;
  emitSet(pingLatencyListeners);
};

export function resetAllMicStateStores(): void {
  const hadVol = currentMicVolume !== 0;
  const hadSlots = currentMicSlots !== DEFAULT_MIC_SLOTS;
  const hadTimers = currentMicTurnTimers !== EMPTY_MIC_TURN_TIMERS;
  const hadNet = currentLiveMicNetQuality !== null;
  const hadPing = currentPingLatency !== null;

  currentMicVolume = 0;
  currentMicSlots = DEFAULT_MIC_SLOTS;
  currentMicTurnTimers = EMPTY_MIC_TURN_TIMERS;
  currentLiveMicNetQuality = null;
  currentPingLatency = null;

  if (hadVol) {
    micVolumeListeners.forEach((l) => {
      try {
        l(0);
      } catch {
        // Ignore subscriber error
      }
    });
  }
  if (hadSlots) emitSet(micSlotsListeners);
  if (hadTimers) emitSet(micTurnTimersListeners);
  if (hadNet) emitSet(liveMicNetQualityListeners);
  if (hadPing) emitSet(pingLatencyListeners);
}
