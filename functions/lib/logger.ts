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

export interface Logger {
  debug(event: string, fields?: LogFields, message?: string): void;
  info(event: string, fields?: LogFields, message?: string): void;
  warn(event: string, fields?: LogFields, message?: string): void;
  error(event: string, err?: unknown, fields?: LogFields, message?: string): void;
  child(bindings: LogFields): Logger;
}

const SERVICE_NAME = 'atelier-proof';

function writeLogLine(level: LogLevel, record: LogRecord): void {
  const line = JSON.stringify(record);
  switch (level) {
    case 'error':
      console.error(line);
      break;
    case 'warn':
      console.warn(line);
      break;
    case 'info':
      console.info(line);
      break;
    case 'debug':
      console.debug(line);
      break;
  }
}

export function createLogger(options?: {
  level?: string | LogLevel;
  bindings?: LogFields;
}): Logger {
  const minLevel = parseLogLevel(options?.level, 'info');
  const baseBindings = sanitizeFields(options?.bindings);

  const emit = (
    level: LogLevel,
    event: string,
    fields?: LogFields,
    message?: string,
    err?: unknown,
  ) => {
    if (!shouldLog(level, minLevel)) return;

    const serializedError = err !== undefined ? serializeError(err) : undefined;
    const cleanFields = sanitizeFields(fields);

    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level,
      service: SERVICE_NAME,
      event,
      ...(message ? { message } : {}),
      ...baseBindings,
      ...cleanFields,
      ...(serializedError ? { error: serializedError } : {}),
    };

    writeLogLine(level, record);
  };

  return {
    debug(event, fields, message) {
      emit('debug', event, fields, message);
    },
    info(event, fields, message) {
      emit('info', event, fields, message);
    },
    warn(event, fields, message) {
      emit('warn', event, fields, message);
    },
    error(event, err, fields, message) {
      emit('error', event, fields, message, err);
    },
    child(bindings) {
      return createLogger({
        level: minLevel,
        bindings: {
          ...baseBindings,
          ...sanitizeFields(bindings),
        },
      });
    },
  };
}

export const rootLogger = createLogger();
