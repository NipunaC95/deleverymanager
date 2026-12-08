import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { requireAdmin } from '../middleware/auth';
import { getLiveStorageUsage, isStorageConfigured } from '../lib/r2';
import {
  computeGalleryRetention,
  executeRetentionCleanup,
  getOrCreateStudioSettings,
} from '../lib/retention';
import type { AutoDeleteMode, GalleryStatus, RetentionGalleryItem } from '@shared/types';

export const adminSettingsRoutes = new Hono<AppEnv>();

adminSettingsRoutes.use('*', requireAdmin);

adminSettingsRoutes.get('/', async (c) => {
  const db = c.get('db');
  const logger = c.get('logger');
  const settings = await getOrCreateStudioSettings(db);

  const [galleryRows, liveStorage] = await Promise.all([
    db.select().from(schema.galleries).orderBy(desc(schema.galleries.createdAt)),
    getLiveStorageUsage(c.env, undefined, logger).catch((err) => {
      logger.warn('storage.live_usage_failed', {
        reason: err instanceof Error ? err.message : String(err),
      });
      return null;
    }),
  ]);

  const items: RetentionGalleryItem[] = galleryRows.map((g) => {
    const retention = computeGalleryRetention(g, settings);
    const bytes = liveStorage
      ? liveStorage.bytesByGallery[g.id] ?? 0
      : g.storageBytes ?? 0;

    return {
      id: g.id,
      slug: g.slug,
      title: g.title,
      clientName: g.clientName,
      status: g.status as GalleryStatus,
      storageBytes: bytes,
      deliveredAt: g.deliveredAt,
      archivedAt: g.archivedAt,
      deleteAfterAt: retention.deleteAfterAt,
      daysRemaining: retention.daysRemaining,
      isDue: retention.isDue,
    };
  });

  const fallbackBytes = items.reduce((sum, g) => sum + g.storageBytes, 0);

  return c.json({
    settings,
    storageSummary: {
      totalBytes: liveStorage?.totalBytes ?? fallbackBytes,
      totalObjects: liveStorage?.totalObjects ?? 0,
      source: liveStorage?.source ?? 'd1-estimate',
    },
    galleries: items,
    capabilities: {
      storageConfigured: isStorageConfigured(c.env),
      googleSsoConfigured: Boolean(
        c.env.GOOGLE_CLIENT_ID?.trim() && c.env.GOOGLE_CLIENT_SECRET?.trim(),
      ),
      resendConfigured: Boolean(c.env.RESEND_API_KEY?.trim()),
      webhookConfigured: Boolean(c.env.NOTIFICATION_WEBHOOK_URL?.trim()),
    },
  });
});

adminSettingsRoutes.patch('/', async (c) => {
  const db = c.get('db');
  await getOrCreateStudioSettings(db);

  const body = await c.req.json<{
    autoDeleteEnabled?: boolean;
    autoDeleteDays?: number;
    autoDeleteMode?: AutoDeleteMode;
    storageQuotaGb?: number;
  }>();

  const updates: Partial<typeof schema.studioSettings.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };

  if (body.autoDeleteEnabled !== undefined) {
    updates.autoDeleteEnabled = Boolean(body.autoDeleteEnabled);
  }
  if (body.autoDeleteDays !== undefined) {
    const days = Math.round(Number(body.autoDeleteDays));
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return c.json({ error: 'Retention days must be between 1 and 3650.' }, 400);
    }
    updates.autoDeleteDays = days;
  }
  if (body.autoDeleteMode !== undefined) {
    if (body.autoDeleteMode !== 'files_only' && body.autoDeleteMode !== 'full_gallery') {
      return c.json({ error: 'Invalid auto-delete mode.' }, 400);
    }
    updates.autoDeleteMode = body.autoDeleteMode;
  }
  if (body.storageQuotaGb !== undefined) {
    const gb = Math.round(Number(body.storageQuotaGb));
    if (!Number.isFinite(gb) || gb < 1 || gb > 1000) {
      return c.json({ error: 'Storage quota must be between 1 and 1000 GB.' }, 400);
    }
    updates.storageQuotaGb = gb;
  }

  await db
    .update(schema.studioSettings)
    .set(updates)
    .where(eq(schema.studioSettings.id, 'default'));

  const settings = await getOrCreateStudioSettings(db);
  c.get('logger').info('settings.updated', {
    autoDeleteEnabled: settings.autoDeleteEnabled,
    autoDeleteDays: settings.autoDeleteDays,
    autoDeleteMode: settings.autoDeleteMode,
    storageQuotaGb: settings.storageQuotaGb,
  });
  return c.json({ settings });
});

adminSettingsRoutes.post('/run-cleanup', async (c) => {
  const db = c.get('db');
  const logger = c.get('logger');
  const result = await executeRetentionCleanup(db, c.env, { force: true, logger });
  logger.info('settings.manual_cleanup_triggered', result);
  return c.json({ ok: true, ...result });
});
