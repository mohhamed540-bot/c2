type Listener = () => void;

const TICK_INTERVAL_MS = 60_000;

let currentTick = 0;
let intervalId: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<Listener>();

function emitTick(): void {
  if (typeof document !== 'undefined' && document.hidden) return;
  currentTick = (currentTick + 1) % 1_000_000;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Keep remaining subscribers live if one throws
    }
  });
}

function ensureTimerStarted(): void {
  if (intervalId !== null || typeof setInterval === 'undefined') return;
  intervalId = setInterval(emitTick, TICK_INTERVAL_MS);
  if (typeof (intervalId as unknown as { unref?: () => void }).unref === 'function') {
    (intervalId as unknown as { unref: () => void }).unref();
  }
}

function maybeStopTimer(): void {
  if (listeners.size === 0 && intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export function subscribeRelativeTimeTick(listener: Listener): () => void {
  listeners.add(listener);
  ensureTimerStarted();
  return () => {
    listeners.delete(listener);
    maybeStopTimer();
  };
}

export function getRelativeTimeTickSnapshot(): number {
  return currentTick;
}

export function getRelativeTimeServerSnapshot(): number {
  return 0;
}

export function getRelativeTimeSubscriberCount(): number {
  return listeners.size;
}

export function triggerRelativeTimeTickNow(): void {
  currentTick = (currentTick + 1) % 1_000_000;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber error
    }
  });
}
