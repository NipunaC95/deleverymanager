type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogFields = Record<string, unknown>;

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function normalizeLevel(value?: string): LogLevel {
  if (value && value in LEVEL_PRIORITY) return value as LogLevel;
  return 'info';
}

/** A small JSON logger suitable for Cloudflare Workers' console-based log pipeline. */
export function createLogger(service: string, configuredLevel?: string) {
  const minimumLevel = LEVEL_PRIORITY[normalizeLevel(configuredLevel)];

  function write(level: LogLevel, event: string, fields: LogFields = {}): void {
    if (LEVEL_PRIORITY[level] < minimumLevel) return;

    const record = JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      service,
      event,
      ...fields,
    });

    if (level === 'error') console.error(record);
    else if (level === 'warn') console.warn(record);
    else if (level === 'debug') console.debug(record);
    else console.info(record);
  }

  return {
    debug: (event: string, fields?: LogFields) => write('debug', event, fields),
    info: (event: string, fields?: LogFields) => write('info', event, fields),
    warn: (event: string, fields?: LogFields) => write('warn', event, fields),
    error: (event: string, fields?: LogFields) => write('error', event, fields),
  };
}
