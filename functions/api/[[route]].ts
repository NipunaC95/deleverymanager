import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import type { AppEnv } from '../types';
import { createLogger } from '../lib/logger';
import { attachDb } from '../middleware/auth';
import { r2LocalRoutes } from '../routes/r2Local';
import { adminAuthRoutes } from '../routes/adminAuth';
import { adminGalleryRoutes } from '../routes/adminGalleries';
import { adminNotificationRoutes } from '../routes/adminNotifications';
import { adminSettingsRoutes } from '../routes/adminSettings';
import { clientPortalRoutes } from '../routes/clientPortal';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  const logger = createLogger('delivery-manager-api', c.env.LOG_LEVEL);
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();
  const startedAt = Date.now();
  c.set('requestId', requestId);
  c.header('x-request-id', requestId);

  try {
    await next();
  } finally {
    const status = c.res.status;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    logger[level]('http.request.completed', {
      requestId,
      method: c.req.method,
      route: c.req.routePath,
      status,
      durationMs: Date.now() - startedAt,
    });
  }
});

app.use('*', attachDb);

app.get('/health', (c) => {
  return c.json({ ok: true, service: 'delivery-manager', timestamp: new Date().toISOString() });
});

app.route('/r2-local', r2LocalRoutes);
app.route('/admin', adminAuthRoutes);
app.route('/admin/galleries', adminGalleryRoutes);
app.route('/admin/notifications', adminNotificationRoutes);
app.route('/admin/settings', adminSettingsRoutes);
app.route('/g', clientPortalRoutes);

app.onError((err, c) => {
  createLogger('delivery-manager-api', c.env.LOG_LEVEL).error('http.request.unhandled_error', {
    requestId: c.get('requestId'),
    method: c.req.method,
    route: c.req.routePath,
    errorName: err.name,
  });
  return c.json({ error: 'Internal server error' }, 500);
});

export const onRequest = handle(app);
