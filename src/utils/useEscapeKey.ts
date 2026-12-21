import { useEffect, useRef } from 'react';

interface EscapeEntry {
  id: number;
  handler: () => void;
}

let nextEscapeEntryId = 1;
const activeEscapeStack: EscapeEntry[] = [];
let listenerAttached = false;

function handleGlobalEscapeKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const topEntry = activeEscapeStack[activeEscapeStack.length - 1];
  if (!topEntry) return;
  e.preventDefault();
  topEntry.handler();
}

function syncGlobalEscapeListener() {
  if (typeof window === 'undefined') return;
  if (activeEscapeStack.length > 0 && !listenerAttached) {
    window.addEventListener('keydown', handleGlobalEscapeKeyDown);
    listenerAttached = true;
  } else if (activeEscapeStack.length === 0 && listenerAttached) {
    window.removeEventListener('keydown', handleGlobalEscapeKeyDown);
    listenerAttached = false;
  }
}

/**
 * LIFO Escape-key listener for modals and slide-over drawers.
 * Only the topmost active handler fires per Escape press, and `e.defaultPrevented`
 * is respected so inner controls (e.g., inline message editing) can intercept Escape cleanly.
 */
export function useEscapeKey(enabled: boolean, onEscape: () => void): void {
  const callbackRef = useRef(onEscape);
  useEffect(() => {
    callbackRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const entryId = nextEscapeEntryId++;
    activeEscapeStack.push({
      id: entryId,
      handler: () => callbackRef.current()
    });
    syncGlobalEscapeListener();

    return () => {
      const idx = activeEscapeStack.findIndex((item) => item.id === entryId);
      if (idx !== -1) {
        activeEscapeStack.splice(idx, 1);
      }
      syncGlobalEscapeListener();
    };
  }, [enabled]);
}

const activeOverlayBackStack: EscapeEntry[] = [];
let overlayBackListenerAttached = false;

function handleGlobalAdminOverlayBack(e: Event) {
  if (e.defaultPrevented) return;
  const topEntry = activeOverlayBackStack[activeOverlayBackStack.length - 1];
  if (!topEntry) return;
  e.preventDefault();
  topEntry.handler();
}

function syncGlobalOverlayBackListener() {
  if (typeof window === 'undefined') return;
  if (activeOverlayBackStack.length > 0 && !overlayBackListenerAttached) {
    window.addEventListener('admin-overlay-back', handleGlobalAdminOverlayBack);
    overlayBackListenerAttached = true;
  } else if (activeOverlayBackStack.length === 0 && overlayBackListenerAttached) {
    window.removeEventListener('admin-overlay-back', handleGlobalAdminOverlayBack);
    overlayBackListenerAttached = false;
  }
}

/**
 * LIFO back-navigation listener for sub-modals and mobile drawers inside InAppAdminOverlay.
 * Ensures the topmost open dialog/drawer consumes `admin-overlay-back` before closing the overlay.
 */
export function useAdminOverlayBack(enabled: boolean, onBack: () => void): void {
  const callbackRef = useRef(onBack);
  useEffect(() => {
    callbackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const entryId = nextEscapeEntryId++;
    activeOverlayBackStack.push({
      id: entryId,
      handler: () => callbackRef.current()
    });
    syncGlobalOverlayBackListener();

    return () => {
      const idx = activeOverlayBackStack.findIndex((item) => item.id === entryId);
      if (idx !== -1) {
        activeOverlayBackStack.splice(idx, 1);
      }
      syncGlobalOverlayBackListener();
    };
  }, [enabled]);
}

