import type { SetStateAction } from 'react';
import { createEscapeKeyHandler } from './escapeKeyHandler';

type Listener = () => void;

let activeMenuId: string | null = null;
const listeners = new Set<Listener>();
let outsideClickAttached = false;

function handleOutsideClick(e: MouseEvent): void {
  if (!activeMenuId) return;
  const target = e.target as HTMLElement | null;
  if (target && !target.closest('.msg-action-panel') && !target.closest('.msg-action-btn')) {
    setActiveMsgMenuId(null);
  }
}

const handleEscapeKeyDown = createEscapeKeyHandler(
  () => Boolean(activeMenuId),
  () => setActiveMsgMenuId(null)
);

function syncOutsideClickListener(): void {
  if (typeof window === 'undefined') return;
  if (activeMenuId && !outsideClickAttached) {
    outsideClickAttached = true;
    window.addEventListener('click', handleOutsideClick);
    window.addEventListener('keydown', handleEscapeKeyDown);
  } else if (!activeMenuId && outsideClickAttached) {
    outsideClickAttached = false;
    window.removeEventListener('click', handleOutsideClick);
    window.removeEventListener('keydown', handleEscapeKeyDown);
  }
}

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber error
    }
  });
}

export function subscribeActiveMsgMenu(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getActiveMsgMenuId(): string | null {
  return activeMenuId;
}

export function isMsgMenuOpenSnapshot(msgId: string): boolean {
  return Boolean(msgId) && activeMenuId === msgId;
}

export function setActiveMsgMenuId(action: SetStateAction<string | null>): void {
  const next = typeof action === 'function' ? action(activeMenuId) : action;
  if (next === activeMenuId) return;
  activeMenuId = next;
  syncOutsideClickListener();
  emit();
}

export function toggleActiveMsgMenuId(msgId: string): void {
  setActiveMsgMenuId((prev) => (prev === msgId ? null : msgId));
}

export function closeActiveMsgMenu(): void {
  setActiveMsgMenuId(null);
}

export function getActiveMsgMenuSubscriberCount(): number {
  return listeners.size;
}
