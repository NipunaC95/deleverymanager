export interface Logger {
  debug(event: string, meta?: Record<string, unknown>): void;
  info(event: string, meta?: Record<string, unknown>): void;
  warn(event: string, meta?: Record<string, unknown>): void;
  error(event: string, err?: unknown, meta?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

function emit(
  level: string,
  event: string,
  bindings: Record<string, unknown>,
  err?: unknown,
  meta?: Record<string, unknown>,
) {
  const rec: Record<string, unknown> = {
    level,
    event,
    ts: new Date().toISOString(),
    ...bindings,
    ...(meta ?? {}),
  };

  if (err !== undefined)
    rec.error = err instanceof Error ? { message: err.message, stack: err.stack } : String(err);

  const line = JSON.stringify(rec);

  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  return {
    debug: (e, m) => emit('debug', e, bindings, undefined, m),
    info: (e, m) => emit('info', e, bindings, undefined, m),
    warn: (e, m) => emit('warn', e, bindings, undefined, m),
    error: (e, err, m) => emit('error', e, bindings, err, m),
    child: (b) => createLogger({ ...bindings, ...b }),
  };
}

export const rootLogger = createLogger();
