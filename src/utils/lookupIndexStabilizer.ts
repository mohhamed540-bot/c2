export function areStringMapsEqual(
  prev: Map<string, string> | undefined,
  next: Map<string, string>
): boolean {
  if (!prev) return false;
  if (prev === next) return true;
  if (prev.size !== next.size) return false;
  for (const [k, v] of next) {
    if (!prev.has(k) || prev.get(k) !== v) return false;
  }
  return true;
}

export function stabilizeStringMap(
  prev: Map<string, string> | undefined,
  next: Map<string, string>
): Map<string, string> {
  return areStringMapsEqual(prev, next) && prev ? prev : next;
}

export function areNumberMapsEqual(
  prev: Map<string, number> | undefined,
  next: Map<string, number>
): boolean {
  if (!prev) return false;
  if (prev === next) return true;
  if (prev.size !== next.size) return false;
  for (const [k, v] of next) {
    if (!prev.has(k) || prev.get(k) !== v) return false;
  }
  return true;
}

export function stabilizeNumberMap(
  prev: Map<string, number> | undefined,
  next: Map<string, number>
): Map<string, number> {
  return areNumberMapsEqual(prev, next) && prev ? prev : next;
}

function areStringArraysEqual(a: string[] | undefined, b: string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function areStringArrayMapsEqual(
  prev: Map<string, string[]> | undefined,
  next: Map<string, string[]>
): boolean {
  if (!prev) return false;
  if (prev === next) return true;
  if (prev.size !== next.size) return false;
  for (const [k, v] of next) {
    if (!prev.has(k) || !areStringArraysEqual(prev.get(k), v)) return false;
  }
  return true;
}

export function stabilizeStringArrayMap(
  prev: Map<string, string[]> | undefined,
  next: Map<string, string[]>
): Map<string, string[]> {
  return areStringArrayMapsEqual(prev, next) && prev ? prev : next;
}

export interface LookupStyleEntry {
  nameColor?: string;
  textColor?: string;
  nameGradient?: string;
}

export function areStyleMapsEqual(
  prev: Map<string, LookupStyleEntry> | undefined,
  next: Map<string, LookupStyleEntry>
): boolean {
  if (!prev) return false;
  if (prev === next) return true;
  if (prev.size !== next.size) return false;
  for (const [k, v] of next) {
    const pv = prev.get(k);
    if (!pv) return false;
    if (
      pv.nameColor !== v.nameColor ||
      pv.textColor !== v.textColor ||
      pv.nameGradient !== v.nameGradient
    ) {
      return false;
    }
  }
  return true;
}

export function stabilizeStyleMap(
  prev: Map<string, LookupStyleEntry> | undefined,
  next: Map<string, LookupStyleEntry>
): Map<string, LookupStyleEntry> {
  return areStyleMapsEqual(prev, next) && prev ? prev : next;
}

export function serializeStringMap(map: Map<string, string>): string {
  if (map.size === 0) return '[]';
  const entries = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return JSON.stringify(entries);
}

export function serializeNumberMap(map: Map<string, number>): string {
  if (map.size === 0) return '[]';
  const entries = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return JSON.stringify(entries);
}

export function serializeStringArrayMap(map: Map<string, string[]>): string {
  if (map.size === 0) return '[]';
  const entries = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return JSON.stringify(entries);
}

export function serializeStyleMap(map: Map<string, LookupStyleEntry>): string {
  if (map.size === 0) return '[]';
  const entries = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return JSON.stringify(entries);
}
