import { Hono } from 'hono';
import { desc, eq, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { requireAdmin } from '../middleware/auth';
import type { NotificationDTO, NotificationType } from '@shared/types';

export const adminNotificationRoutes = new Hono<AppEnv>();

adminNotificationRoutes.use('*', requireAdmin);

adminNotificationRoutes.get('/', async (c) => {
  const db = c.get('db');

  const rows = await db
    .select({
      id: schema.notifications.id,
      galleryId: schema.notifications.galleryId,
      gallerySlug: schema.galleries.slug,
      galleryTitle: schema.galleries.title,
      clientName: schema.galleries.clientName,
      type: schema.notifications.type,
      title: schema.notifications.title,
      message: schema.notifications.message,
      flaggedPhotoCount: schema.notifications.flaggedPhotoCount,
      isRead: schema.notifications.isRead,
      createdAt: schema.notifications.createdAt,
    })
    .from(schema.notifications)
    .innerJoin(
      schema.galleries,
      eq(schema.notifications.galleryId, schema.galleries.id),
    )
    .orderBy(desc(schema.notifications.createdAt))
    .limit(50);

  const unreadRows = await db
    .select({ count: sql<number>`count(*)` })
    .from(schema.notifications)
    .where(eq(schema.notifications.isRead, false));

  const notifications: NotificationDTO[] = rows.map((r) => ({
    ...r,
    type: r.type as NotificationType,
  }));

  return c.json({
    notifications,
    unreadCount: Number(unreadRows[0]?.count ?? 0),
  });
});

adminNotificationRoutes.patch('/:id/read', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');

  await db
    .update(schema.notifications)
    .set({ isRead: true })
    .where(eq(schema.notifications.id, id));

  return c.json({ ok: true });
});

adminNotificationRoutes.post('/read-all', async (c) => {
  const db = c.get('db');
  await db.update(schema.notifications).set({ isRead: true });
  return c.json({ ok: true });
});
