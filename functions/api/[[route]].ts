import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import type { AppEnv } from '../types';
import { attachDb } from '../middleware/auth';
import { r2LocalRoutes } from '../routes/r2Local';
import { adminAuthRoutes } from '../routes/adminAuth';
import { adminGalleryRoutes } from '../routes/adminGalleries';
import { adminNotificationRoutes } from '../routes/adminNotifications';
import { adminSettingsRoutes } from '../routes/adminSettings';
import { clientPortalRoutes } from '../routes/clientPortal';

const app = new Hono<AppEnv>().basePath('/api');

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
  console.error('Unhandled API error:', err);
  return c.json({ error: 'Internal server error' }, 500);
});

export const onRequest = handle(app);
