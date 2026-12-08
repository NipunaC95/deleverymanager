import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { createLogger } from '../lib/logger';

export const requestLogger: MiddlewareHandler<AppEnv> = async (c, next) => {
  const startedAt = Date.now();
  const url = new URL(c.req.url);
  const path = url.pathname;
  const cfRay = c.req.header('cf-ray')?.trim() || undefined;
  const requestId =
    c.req.header('x-request-id')?.trim() || cfRay || crypto.randomUUID();

  const logger = createLogger({
    level: c.env.LOG_LEVEL,
    bindings: {
      requestId,
      method: c.req.method,
      path,
      ...(cfRay ? { cfRay } : {}),
    },
  });

  c.set('requestId', requestId);
  c.set('logger', logger);

  await next();

  c.res.headers.set('X-Request-Id', requestId);

  const durationMs = Date.now() - startedAt;
  const status = c.res.status;
  const admin = c.get('admin');
  const clientSession = c.get('clientSession');
  const fields = {
    status,
    durationMs,
    ...(admin ? { adminId: admin.id } : {}),
    ...(clientSession ? { galleryId: clientSession.galleryId } : {}),
  };

  if (path === '/api/health' && status < 400) {
    logger.debug('http.request', fields);
  } else if (status >= 500) {
    logger.error('http.request', undefined, fields, `HTTP ${status} ${c.req.method} ${path}`);
  } else if (status >= 400) {
    logger.warn('http.request', fields, `HTTP ${status} ${c.req.method} ${path}`);
  } else {
    logger.info('http.request', fields);
  }
};
