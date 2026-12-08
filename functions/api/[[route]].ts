import * as Sentry from '@sentry/cloudflare';
import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import type { AppEnv } from '../types';
import { createLogger } from '../lib/logger';
import { attachDb } from '../middleware/auth';
import { requestLogger } from '../middleware/logger';
import { r2LocalRoutes } from '../routes/r2Local';
import { adminAuthRoutes } from '../routes/adminAuth';
import { adminGalleryRoutes } from '../routes/adminGalleries';
import { adminNotificationRoutes } from '../routes/adminNotifications';
import { adminSettingsRoutes } from '../routes/adminSettings';
import { clientPortalRoutes } from '../routes/clientPortal';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', requestLogger);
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
  const requestId = c.get('requestId') ?? crypto.randomUUID();
  const logger =
    c.get('logger') ??
    createLogger({
      level: c.env.LOG_LEVEL,
      bindings: { requestId, method: c.req.method, path: new URL(c.req.url).pathname },
    });

  Sentry.captureException(err);
  logger.error('http.unhandled_error', err);
  c.header('X-Request-Id', requestId);
  return c.json({ error: 'Internal server error', requestId }, 500);
});

export const onRequest = handle(app);
