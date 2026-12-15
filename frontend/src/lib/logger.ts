import {
  parseLogLevel,
  sanitizeFields,
  serializeError,
  shouldLog,
  type LogFields,
  type LogLevel,
  type LogRecord,
} from '@shared/logger';

export type { LogLevel, LogFields, LogRecord };

const SERVICE_NAME = 'atelier-proof-web';
const MAX_BUFFER_ENTRIES = 200;
const STORAGE_KEY = 'atelier_log_level';

const logBuffer: LogRecord[] = [];
let globalListenersInstalled = false;

function getMinLogLevel(): LogLevel {
  const defaultLevel: LogLevel = import.meta.env.DEV ? 'debug' : 'warn';
  try {
    if (typeof localStorage !== 'undefined') {
      const override = localStorage.getItem(STORAGE_KEY);
      if (override) return parseLogLevel(override, defaultLevel);
    }
  } catch {
    // Ignore storage access restrictions
  }
  return defaultLevel;
}

function pushToBuffer(record: LogRecord): void {
  logBuffer.push(record);
  if (logBuffer.length > MAX_BUFFER_ENTRIES) {
    logBuffer.splice(0, logBuffer.length - MAX_BUFFER_ENTRIES);
  }
}

function emitConsole(level: LogLevel, record: LogRecord): void {
  const prefix = `[Atelier][${level.toUpperCase()}] ${record.event}`;
  const payload = { ...record };
  if (level === 'error') console.error(prefix, payload);
  else if (level === 'warn') console.warn(prefix, payload);
  else if (level === 'debug') console.debug(prefix, payload);
  else console.info(prefix, payload);
}

function emit(
  level: LogLevel,
  event: string,
  fields?: LogFields,
  message?: string,
  err?: unknown,
): void {
  const serializedError = err !== undefined ? serializeError(err) : undefined;
  const cleanFields = sanitizeFields(fields);

  const record: LogRecord = {
    timestamp: new Date().toISOString(),
    level,
    service: SERVICE_NAME,
    event,
    ...(message ? { message } : {}),
    ...cleanFields,
    ...(serializedError ? { error: serializedError } : {}),
  };

  pushToBuffer(record);

  if (shouldLog(level, getMinLogLevel())) {
    emitConsole(level, record);
  }
}

export const logger = {
  debug(event: string, fields?: LogFields, message?: string) {
    emit('debug', event, fields, message);
  },
  info(event: string, fields?: LogFields, message?: string) {
    emit('info', event, fields, message);
  },
  warn(event: string, fields?: LogFields, message?: string) {
    emit('warn', event, fields, message);
  },
  error(event: string, err?: unknown, fields?: LogFields, message?: string) {
    emit('error', event, fields, message, err);
  },
  getRecentLogs(): readonly LogRecord[] {
    return [...logBuffer];
  },
  clearLogs(): void {
    logBuffer.length = 0;
  },
  exportLogsJson(): string {
    return JSON.stringify(logBuffer, null, 2);
  },
};

export function installGlobalErrorLogging(): void {
  if (globalListenersInstalled || typeof window === 'undefined') return;
  globalListenersInstalled = true;

  window.addEventListener('error', (event) => {
    logger.error('ui.uncaught_error', event.error ?? event.message, {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    logger.error('ui.unhandled_rejection', event.reason);
  });

  (window as unknown as Record<string, unknown>).__ATELIER_LOGS__ = {
    getRecentLogs: logger.getRecentLogs,
    clearLogs: logger.clearLogs,
    exportLogsJson: logger.exportLogsJson,
  };
}
