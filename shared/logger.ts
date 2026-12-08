export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  cause?: unknown;
}

export interface LogRecord {
  timestamp: string;
  level: LogLevel;
  service: string;
  event: string;
  message?: string;
  error?: SerializedError;
  [key: string]: unknown;
}

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|pin|access[_-]?key|api[_-]?key|signature|code[_-]?verifier/i;

const MAX_SANITIZE_DEPTH = 6;
const MAX_STRING_LENGTH = 2000;

export function parseLogLevel(raw?: string | null, fallback: LogLevel = 'info'): LogLevel {
  const normalized = raw?.trim().toLowerCase();
  if (
    normalized === 'debug' ||
    normalized === 'info' ||
    normalized === 'warn' ||
    normalized === 'error'
  ) {
    return normalized;
  }
  return fallback;
}

export function shouldLog(entryLevel: LogLevel, minLevel: LogLevel): boolean {
  return LOG_LEVEL_WEIGHT[entryLevel] >= LOG_LEVEL_WEIGHT[minLevel];
}

function redactUrlCredentials(value: string): string {
  if (!value.startsWith('http://') && !value.startsWith('https://')) {
    return value;
  }
  try {
    const parsed = new URL(value);
    let mutated = false;
    for (const key of ['token', 'X-Amz-Signature', 'X-Amz-Credential', 'X-Amz-Security-Token']) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, 'REDACTED');
        mutated = true;
      }
    }
    return mutated ? parsed.toString() : value;
  } catch {
    return value;
  }
}

export function sanitizeValue(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) ? 'NaN' : value;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    const clean = redactUrlCredentials(value);
    return clean.length > MAX_STRING_LENGTH
      ? `${clean.slice(0, MAX_STRING_LENGTH)}…[truncated]`
      : clean;
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return serializeError(value);

  if (typeof value !== 'object') {
    return String(value);
  }

  if (seen.has(value)) {
    return '[Circular]';
  }
  if (depth >= MAX_SANITIZE_DEPTH) {
    return '[MaxDepth]';
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (val === undefined) continue;
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = sanitizeValue(val, seen, depth + 1);
    }
  }
  return out;
}

export function sanitizeFields(fields?: LogFields): LogFields {
  if (!fields) return {};
  const cleaned = sanitizeValue(fields);
  return cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)
    ? (cleaned as LogFields)
    : {};
}

export function serializeError(err: unknown): SerializedError | undefined {
  if (err === undefined || err === null) return undefined;
  if (err instanceof Error) {
    const serialized: SerializedError = {
      name: err.name || 'Error',
      message: redactUrlCredentials(err.message || 'Unknown error'),
    };
    if (err.stack) {
      serialized.stack = err.stack.slice(0, 4000);
    }
    const cause = (err as Error & { cause?: unknown }).cause;
    if (cause !== undefined) {
      serialized.cause =
        cause instanceof Error ? serializeError(cause) : sanitizeValue(cause);
    }
    return serialized;
  }
  if (typeof err === 'string') {
    return { name: 'Error', message: redactUrlCredentials(err) };
  }
  return {
    name: 'NonErrorThrown',
    message: typeof err === 'object' ? JSON.stringify(sanitizeValue(err)) : String(err),
  };
}
