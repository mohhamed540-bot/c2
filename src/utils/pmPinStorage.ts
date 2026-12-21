// Utility: SHA-256 digest of PM PIN (client-side local lock only; never stores plaintext PIN)
export async function hashPmPin(username: string, pin: string): Promise<string> {
  const input = `${username.trim().toLowerCase()}::pm_pin::${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return `fb-${h}`;
}

export function getPmPinStorageKey(username: string): string {
  return `hassanpro_pm_pin_v1_${username.trim().toLowerCase()}`;
}

export function hasPmPinEnabled(username: string): boolean {
  try {
    return Boolean(localStorage.getItem(getPmPinStorageKey(username)));
  } catch {
    return false;
  }
}

export const PER_CHAT_PM_PIN_PREFIX = 'hassanpro_pm_chat_pin_v1_';
const PER_CHAT_PM_PIN_ORDER_KEY = 'hassanpro_pm_chat_pin_order_v1';
export const PER_CHAT_PM_PIN_CAP = 50;

export function getPerChatPmPinKey(username: string, partnerUsername: string): string {
  return `${PER_CHAT_PM_PIN_PREFIX}${username.trim().toLowerCase()}__${partnerUsername.trim().toLowerCase()}`;
}

function readPinOrderList(): string[] {
  try {
    const raw = localStorage.getItem(PER_CHAT_PM_PIN_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && k.startsWith(PER_CHAT_PM_PIN_PREFIX)) : [];
  } catch {
    return [];
  }
}

function writePinOrderList(order: string[]): void {
  try {
    if (order.length === 0) {
      localStorage.removeItem(PER_CHAT_PM_PIN_ORDER_KEY);
    } else {
      localStorage.setItem(PER_CHAT_PM_PIN_ORDER_KEY, JSON.stringify(order.slice(-PER_CHAT_PM_PIN_CAP)));
    }
  } catch {}
}

export function pruneExcessPerChatPmPins(maxTotal: number = PER_CHAT_PM_PIN_CAP): number {
  const safeMax = Math.max(1, Math.floor(maxTotal));
  let removedCount = 0;
  try {
    const allPinKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PER_CHAT_PM_PIN_PREFIX)) {
        allPinKeys.push(k);
      }
    }
    const existingSet = new Set(allPinKeys);
    let order = readPinOrderList().filter((k) => existingSet.has(k));
    const orderSet = new Set(order);
    for (const k of allPinKeys) {
      if (!orderSet.has(k)) {
        order.unshift(k);
        orderSet.add(k);
      }
    }
    while (order.length > safeMax) {
      const evictedKey = order.shift();
      if (!evictedKey) break;
      try {
        localStorage.removeItem(evictedKey);
        removedCount++;
      } catch {}
    }
    writePinOrderList(order);
  } catch {}
  return removedCount;
}

export function hasPerChatPmPin(username: string, partnerUsername: string): boolean {
  if (!username || !partnerUsername) return false;
  try {
    return Boolean(localStorage.getItem(getPerChatPmPinKey(username, partnerUsername)));
  } catch {
    return false;
  }
}

export async function verifyPerChatPmPin(username: string, partnerUsername: string, pin: string): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) return false;
  try {
    const key = getPerChatPmPinKey(username, partnerUsername);
    const saved = localStorage.getItem(key);
    if (!saved) return false;
    const hashed = await hashPmPin(`${username.trim().toLowerCase()}::${partnerUsername.trim().toLowerCase()}`, pin);
    if (saved === hashed) {
      const order = readPinOrderList().filter((k) => k !== key);
      order.push(key);
      writePinOrderList(order);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function setPerChatPmPin(username: string, partnerUsername: string, pin: string): Promise<void> {
  const key = getPerChatPmPinKey(username, partnerUsername);
  const hashed = await hashPmPin(`${username.trim().toLowerCase()}::${partnerUsername.trim().toLowerCase()}`, pin);
  try {
    localStorage.setItem(key, hashed);
    const order = readPinOrderList().filter((k) => k !== key);
    order.push(key);
    writePinOrderList(order);
    pruneExcessPerChatPmPins(PER_CHAT_PM_PIN_CAP);
  } catch {}
}

export function removePerChatPmPin(username: string, partnerUsername: string): void {
  const key = getPerChatPmPinKey(username, partnerUsername);
  try {
    localStorage.removeItem(key);
    const order = readPinOrderList().filter((k) => k !== key);
    writePinOrderList(order);
  } catch {}
}
