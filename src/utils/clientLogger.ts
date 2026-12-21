function isDevMode(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      if (typeof import.meta.env.DEV === 'boolean') {
        return import.meta.env.DEV;
      }
      if (import.meta.env.MODE) {
        return import.meta.env.MODE !== 'production';
      }
    }
  } catch {
    // Ignore when executed in non-Vite runtime
  }
  return false;
}

export interface ClientLogger {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

export function createClientLogger(scope: string): ClientLogger {
  const prefix = `[${scope}]`;
  return {
    debug: (...args: unknown[]) => {
      if (isDevMode()) console.debug(prefix, ...args);
    },
    info: (...args: unknown[]) => {
      if (isDevMode()) console.info(prefix, ...args);
    },
    warn: (...args: unknown[]) => {
      if (isDevMode()) console.warn(prefix, ...args);
    },
    error: (...args: unknown[]) => {
      console.error(prefix, ...args);
    }
  };
}
