import { createEscapeKeyHandler } from './escapeKeyHandler';

type Listener = () => void;

export interface ActivePmMenuState {
  partner: string;
  pmId: string;
}

let activePmMenu: ActivePmMenuState | null = null;
const listeners = new Set<Listener>();
let docListenersAttached = false;

function handleOutsidePointerDown(ev: PointerEvent): void {
  if (!activePmMenu) return;
  const target = ev.target as Element | null;
  if (target?.closest?.('[data-pm-actions-scope]')) return;
  closeActivePmMenu();
}

const handleEscapeKeyDown = createEscapeKeyHandler(
  () => Boolean(activePmMenu),
  closeActivePmMenu
);

function syncDocListeners(): void {
  if (typeof document === 'undefined') return;
  if (activePmMenu && !docListenersAttached) {
    docListenersAttached = true;
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    document.addEventListener('keydown', handleEscapeKeyDown);
  } else if (!activePmMenu && docListenersAttached) {
    docListenersAttached = false;
    document.removeEventListener('pointerdown', handleOutsidePointerDown);
    document.removeEventListener('keydown', handleEscapeKeyDown);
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

export function subscribeActivePmMenu(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getActivePmMenuSnapshot(): ActivePmMenuState | null {
  return activePmMenu;
}

export function isPmMenuOpenSnapshot(partnerLower: string, pmId: string): boolean {
  if (!activePmMenu || !partnerLower || !pmId) return false;
  return activePmMenu.partner === partnerLower && activePmMenu.pmId === pmId;
}

export function setActivePmMenu(next: ActivePmMenuState | null): void {
  if (
    next === activePmMenu ||
    (next && activePmMenu && next.partner === activePmMenu.partner && next.pmId === activePmMenu.pmId)
  ) {
    return;
  }
  activePmMenu = next;
  syncDocListeners();
  emit();
}

export function toggleActivePmMenu(partnerLower: string, pmId: string): void {
  if (!pmId) return;
  const normalizedPartner = (partnerLower || '').trim().toLowerCase();
  if (activePmMenu && activePmMenu.partner === normalizedPartner && activePmMenu.pmId === pmId) {
    setActivePmMenu(null);
  } else {
    setActivePmMenu({ partner: normalizedPartner, pmId });
  }
}

export function closeActivePmMenu(): void {
  setActivePmMenu(null);
}

export function getActivePmMenuSubscriberCount(): number {
  return listeners.size;
}
