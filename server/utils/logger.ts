export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100
};

function resolveConfiguredLevel(): LogLevel {
  const raw = String(process.env.LOG_LEVEL || '').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' || raw === 'silent') {
    return raw;
  }
  return process.env.NODE_ENV === 'test' ? 'warn' : 'info';
}

function shouldUseJsonFormat(): boolean {
  return String(process.env.LOG_FORMAT || '').trim().toLowerCase() === 'json';
}

export interface StructuredLogger {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

export function createLogger(scope: string): StructuredLogger {
  const write = (level: Exclude<LogLevel, 'silent'>, args: unknown[]): void => {
    const activeLevel = resolveConfiguredLevel();
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[activeLevel]) return;

    const sink =
      level === 'error'
        ? console.error
        : level === 'warn'
          ? console.warn
          : level === 'debug'
            ? console.debug
            : console.log;

    if (shouldUseJsonFormat()) {
      const payload = {
        ts: new Date().toISOString(),
        level,
        scope,
        msg: args
          .map((arg) => {
            if (arg instanceof Error) return arg.stack || arg.message;
            if (typeof arg === 'string') return arg;
            try {
              return JSON.stringify(arg);
            } catch {
              return String(arg);
            }
          })
          .join(' ')
      };
      sink(JSON.stringify(payload));
      return;
    }

    const prefix = `[${new Date().toISOString()}] [${level.toUpperCase()}] [${scope}]`;
    sink(prefix, ...args);
  };

  return {
    debug: (...args: unknown[]) => write('debug', args),
    info: (...args: unknown[]) => write('info', args),
    warn: (...args: unknown[]) => write('warn', args),
    error: (...args: unknown[]) => write('error', args)
  };
}

export const serverLogger = createLogger('server');
