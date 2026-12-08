import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { chunkArray } from '../lib/dbChunk';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { requireAdmin } from '../middleware/auth';
import { hashPassword } from '../lib/crypto';
import {
  buildR2Key,
  deleteStorageObject,
  getLiveStorageUsage,
  isStorageConfigured,
  presignR2Put,
} from '../lib/r2';
import { runInBackground } from '../lib/background';
import { dispatchNotificationWebhook, sendResendEmail } from '../lib/notify';
import { executeRetentionCleanup } from '../lib/retention';
import {
  hydrateGalleryPhotosPage,
  parseBrandingConfig,
  parseWatermarkConfig,
  toGalleryDTO,
} from '../lib/galleryMapper';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  GALLERY_STATUSES,
  VALID_ADMIN_TRANSITIONS,
  type GalleryBrandingConfig,
  type GalleryStatus,
  type NotificationType,
  type PresignUploadRequest,
  type WatermarkConfig,
} from '@shared/types';

export const adminGalleryRoutes = new Hono<AppEnv>();

adminGalleryRoutes.use('*', requireAdmin);

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || `gallery-${crypto.randomUUID().slice(0, 6)}`;
}

function getOrigin(urlStr: string): string {
  return new URL(urlStr).origin;
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

adminGalleryRoutes.get('/', async (c) => {
  const db = c.get('db');
  const logger = c.get('logger');
  const origin = getOrigin(c.req.url);

  runInBackground(
    c,
    executeRetentionCleanup(db, c.env, { logger }),
    logger,
    'retention_cleanup',
  );

  const rows = await db
    .select()
    .from(schema.galleries)
    .orderBy(desc(schema.galleries.createdAt));

  let liveStorage = null;
  try {
    liveStorage = await getLiveStorageUsage(c.env, undefined, logger);
  } catch (err) {
    logger.warn('storage.live_usage_failed', {
      reason: err instanceof Error ? err.message : String(err),
    });
    liveStorage = null;
  }

  if (rows.length === 0) {
    return c.json({
      galleries: [],
      storageSummary: {
        totalBytes: liveStorage?.totalBytes ?? 0,
        totalObjects: liveStorage?.totalObjects ?? 0,
        source: liveStorage?.source ?? 'd1-estimate',
      },
    });
  }

  const galleryIds = rows.map((g) => g.id);
  const statsRows = (
    await Promise.all(
      chunkArray(galleryIds).map((chunk) =>
        db
          .select({
            galleryId: schema.photos.galleryId,
            total: sql<number>`count(*)`,
            selected: sql<number>`sum(case when ${schema.photos.isSelected} = 1 then 1 else 0 end)`,
            flagged: sql<number>`sum(case when ${schema.photos.approvalStatus} = 'CHANGES_REQUESTED' or exists (select 1 from annotations a where a.photo_id = ${schema.photos.id} and a.resolved = 0) then 1 else 0 end)`,
          })
          .from(schema.photos)
          .where(inArray(schema.photos.galleryId, chunk))
          .groupBy(schema.photos.galleryId),
      ),
    )
  ).flat();

  const statsMap = new Map(
    statsRows.map((s) => [
      s.galleryId,
      {
        total: Number(s.total ?? 0),
        selected: Number(s.selected ?? 0),
        flagged: Number(s.flagged ?? 0),
      },
    ]),
  );

  const coverIds = rows
    .map((g) => g.coverPhotoId)
    .filter((id): id is string => Boolean(id));
  const coverPhotos =
    coverIds.length > 0
      ? (
          await Promise.all(
            chunkArray(coverIds).map((chunk) =>
              db
                .select({ id: schema.photos.id, thumbR2Key: schema.photos.thumbR2Key })
                .from(schema.photos)
                .where(inArray(schema.photos.id, chunk)),
            ),
          )
        ).flat()
      : [];
  const coverMap = new Map(coverPhotos.map((p) => [p.id, p.thumbR2Key]));

  const galleries = await Promise.all(
    rows.map(async (row) => {
      const counts = statsMap.get(row.id);
      const coverKey = row.coverPhotoId ? coverMap.get(row.coverPhotoId) ?? null : null;
      const dto = await toGalleryDTO(row, c.env, origin, {
        includeDownloadPin: true,
        coverThumbR2Key: coverKey,
        photoCount: counts?.total ?? 0,
        selectedCount: counts?.selected ?? 0,
        flaggedCount: counts?.flagged ?? 0,
      });
      if (liveStorage) {
        dto.storageBytes = liveStorage.bytesByGallery[row.id] ?? 0;
      }
      return dto;
    }),
  );

  const fallbackTotalBytes = galleries.reduce((sum, g) => sum + (g.storageBytes ?? 0), 0);

  return c.json({
    galleries,
    storageSummary: {
      totalBytes: liveStorage?.totalBytes ?? fallbackTotalBytes,
      totalObjects: liveStorage?.totalObjects ?? 0,
      source: liveStorage?.source ?? 'd1-estimate',
    },
  });
});

adminGalleryRoutes.post('/', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const body = await c.req.json<{
    title?: string;
    clientName?: string;
    clientEmail?: string | null;
    slug?: string;
    password?: string;
    maxSelections?: number;
    maxRevisionRounds?: number;
    downloadPin?: string | null;
    selectionDeadline?: string | null;
    expiresAt?: string | null;
    branding?: Partial<GalleryBrandingConfig>;
    watermarkConfig?: Partial<WatermarkConfig>;
  }>();

  const title = body.title?.trim() ?? '';
  const clientName = body.clientName?.trim() ?? '';
  const password = body.password?.trim() ?? '';

  if (!title || !clientName || password.length < 4) {
    return c.json(
      { error: 'Title, client name, and gallery password (min 4 chars) are required.' },
      400,
    );
  }

  let slug = slugify(body.slug?.trim() || `${clientName}-${title}`);
  const existingSlug = await db
    .select({ id: schema.galleries.id })
    .from(schema.galleries)
    .where(eq(schema.galleries.slug, slug))
    .limit(1);
  if (existingSlug.length > 0) {
    slug = `${slug}-${crypto.randomUUID().slice(0, 4)}`;
  }

  const maxSelections = Math.max(1, Math.min(5000, Number(body.maxSelections ?? 25)));
  const maxRevisionRounds = Math.max(0, Math.min(20, Number(body.maxRevisionRounds ?? 2)));
  const downloadPin = body.downloadPin?.trim() ? body.downloadPin.trim() : null;
  if (downloadPin && !/^\d{4}$/.test(downloadPin)) {
    return c.json({ error: 'Download PIN must be a 4-digit code.' }, 400);
  }

  const watermarkConfig: WatermarkConfig = {
    ...DEFAULT_WATERMARK_CONFIG,
    ...body.watermarkConfig,
    opacity: Math.max(0.05, Math.min(1, Number(body.watermarkConfig?.opacity ?? 0.35))),
  };
  const branding: GalleryBrandingConfig = {
    ...DEFAULT_BRANDING_CONFIG,
    ...body.branding,
  };

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);

  await db.insert(schema.galleries).values({
    id,
    slug,
    title,
    clientName,
    clientEmail: body.clientEmail?.trim() || null,
    passwordHash,
    status: 'DRAFT',
    maxSelections,
    maxRevisionRounds,
    currentRevisionRound: 0,
    downloadPin,
    selectionDeadline: body.selectionDeadline || null,
    expiresAt: body.expiresAt || null,
    brandingJson: JSON.stringify(branding),
    watermarkConfigJson: JSON.stringify(watermarkConfig),
  });

  const created = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);

  const dto = await toGalleryDTO(created[0]!, c.env, origin, {
    includeDownloadPin: true,
    photoCount: 0,
    selectedCount: 0,
  });

  c.get('logger').info('gallery.created', { galleryId: id, slug });
  return c.json({ gallery: dto }, 201);
});

adminGalleryRoutes.get('/:id', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const id = c.req.param('id');

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const limitParam = Number(c.req.query('limit'));
  const offsetParam = Number(c.req.query('offset'));
  const { photos, totalPhotos, selectedCount, hasMore } = await hydrateGalleryPhotosPage(
    db,
    c.env,
    origin,
    row.id,
    {
      includeAdminKeys: true,
      limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50,
      offset: Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0,
    },
  );

  let coverThumbR2Key: string | null = null;
  if (row.coverPhotoId) {
    const coverRow = await db
      .select({ thumbR2Key: schema.photos.thumbR2Key })
      .from(schema.photos)
      .where(eq(schema.photos.id, row.coverPhotoId))
      .limit(1);
    coverThumbR2Key = coverRow[0]?.thumbR2Key ?? null;
  }

  const gallery = await toGalleryDTO(row, c.env, origin, {
    includeDownloadPin: true,
    coverThumbR2Key,
    photoCount: totalPhotos,
    selectedCount,
  });

  try {
    const liveGalleryStorage = await getLiveStorageUsage(
      c.env,
      `galleries/${row.id}/`,
      c.get('logger'),
    );
    if (liveGalleryStorage) {
      gallery.storageBytes = liveGalleryStorage.totalBytes;
    }
  } catch (err) {
    c.get('logger').warn('storage.gallery_usage_failed', {
      galleryId: row.id,
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  const downloadLogs = await db
    .select()
    .from(schema.downloadLogs)
    .where(eq(schema.downloadLogs.galleryId, row.id))
    .orderBy(desc(schema.downloadLogs.createdAt))
    .limit(100);

  const notifRows = await db
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.galleryId, row.id))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(50);

  return c.json({
    gallery,
    photos,
    totalPhotos,
    hasMore,
    downloadLogs,
    notifications: notifRows.map((n) => ({
      ...n,
      type: n.type as NotificationType,
      gallerySlug: row.slug,
      galleryTitle: row.title,
      clientName: row.clientName,
    })),
  });
});

adminGalleryRoutes.patch('/:id', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const id = c.req.param('id');

  const existingRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const body = await c.req.json<{
    title?: string;
    clientName?: string;
    clientEmail?: string | null;
    password?: string;
    status?: GalleryStatus;
    forceStatus?: boolean;
    maxSelections?: number;
    maxRevisionRounds?: number;
    downloadPin?: string | null;
    coverPhotoId?: string | null;
    selectionDeadline?: string | null;
    expiresAt?: string | null;
    branding?: Partial<GalleryBrandingConfig>;
    watermarkConfig?: Partial<WatermarkConfig>;
  }>();

  const updates: Partial<typeof schema.galleries.$inferInsert> = {};

  if (body.title !== undefined) {
    const t = body.title.trim();
    if (!t) return c.json({ error: 'Title cannot be empty.' }, 400);
    updates.title = t;
  }

  if (body.clientName !== undefined) {
    const cn = body.clientName.trim();
    if (!cn) return c.json({ error: 'Client name cannot be empty.' }, 400);
    updates.clientName = cn;
  }

  if (body.clientEmail !== undefined) {
    updates.clientEmail = body.clientEmail?.trim() || null;
  }

  if (body.password !== undefined && body.password.trim().length > 0) {
    if (body.password.trim().length < 4) {
      return c.json({ error: 'Gallery password must be at least 4 characters.' }, 400);
    }
    updates.passwordHash = await hashPassword(body.password.trim());
  }

  if (body.status !== undefined) {
    if (!GALLERY_STATUSES.includes(body.status)) {
      return c.json({ error: 'Invalid gallery status.' }, 400);
    }
    const currentStatus = existing.status as GalleryStatus;
    if (
      body.status !== currentStatus &&
      !body.forceStatus &&
      !VALID_ADMIN_TRANSITIONS[currentStatus].includes(body.status)
    ) {
      return c.json(
        {
          error: `Cannot transition directly from ${currentStatus} to ${body.status}.`,
        },
        400,
      );
    }
    updates.status = body.status;
    if (body.status === 'DELIVERED' && existing.status !== 'DELIVERED') {
      updates.deliveredAt = new Date().toISOString();
    }
  }

  if (body.maxSelections !== undefined) {
    updates.maxSelections = Math.max(1, Math.min(5000, Number(body.maxSelections)));
  }

  if (body.maxRevisionRounds !== undefined) {
    updates.maxRevisionRounds = Math.max(0, Math.min(20, Number(body.maxRevisionRounds)));
  }

  if (body.downloadPin !== undefined) {
    const pin = body.downloadPin ? body.downloadPin.trim() : null;
    if (pin && !/^\d{4}$/.test(pin)) {
      return c.json({ error: 'Download PIN must be 4 digits or empty.' }, 400);
    }
    updates.downloadPin = pin;
  }

  if (body.coverPhotoId !== undefined) {
    updates.coverPhotoId = body.coverPhotoId;
  }

  if (body.selectionDeadline !== undefined) {
    updates.selectionDeadline = body.selectionDeadline || null;
  }

  if (body.expiresAt !== undefined) {
    updates.expiresAt = body.expiresAt || null;
  }

  if (body.branding !== undefined) {
    const currentBranding = parseBrandingConfig(existing.brandingJson);
    updates.brandingJson = JSON.stringify({
      ...currentBranding,
      ...body.branding,
    });
  }

  if (body.watermarkConfig !== undefined) {
    const currentWm = parseWatermarkConfig(existing.watermarkConfigJson);
    const nextWm: WatermarkConfig = {
      ...currentWm,
      ...body.watermarkConfig,
      opacity: Math.max(
        0.05,
        Math.min(1, Number(body.watermarkConfig.opacity ?? currentWm.opacity)),
      ),
    };
    updates.watermarkConfigJson = JSON.stringify(nextWm);
  }

  if (Object.keys(updates).length > 0) {
    await db
      .update(schema.galleries)
      .set(updates)
      .where(eq(schema.galleries.id, id));
  }

  const updated = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);

  const dto = await toGalleryDTO(updated[0]!, c.env, origin, {
    includeDownloadPin: true,
  });

  c.get('logger').info('gallery.updated', {
    galleryId: id,
    updatedFields: Object.keys(updates),
    ...(updates.status ? { fromStatus: existing.status, toStatus: updates.status } : {}),
  });

  return c.json({ gallery: dto });
});

adminGalleryRoutes.post('/:id/grant-round', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const id = c.req.param('id');

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const existing = rows[0];
  if (!existing) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const nextMax = existing.maxRevisionRounds + 1;
  await db
    .update(schema.galleries)
    .set({ maxRevisionRounds: nextMax })
    .where(eq(schema.galleries.id, id));

  const updated = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);

  const dto = await toGalleryDTO(updated[0]!, c.env, origin, {
    includeDownloadPin: true,
  });

  c.get('logger').info('gallery.revision_round_granted', {
    galleryId: id,
    maxRevisionRounds: nextMax,
  });

  return c.json({ gallery: dto });
});

adminGalleryRoutes.delete('/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');

  const photoRows = await db
    .select({
      id: schema.photos.id,
      proofR2Key: schema.photos.proofR2Key,
      thumbR2Key: schema.photos.thumbR2Key,
    })
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, id));

  const photoIds = photoRows.map((p) => p.id);
  const versionRows =
    photoIds.length > 0
      ? (
          await Promise.all(
            chunkArray(photoIds).map((chunk) =>
              db
                .select({
                  reviewR2Key: schema.photoVersions.reviewR2Key,
                  finalHiresR2Key: schema.photoVersions.finalHiresR2Key,
                  finalWebR2Key: schema.photoVersions.finalWebR2Key,
                })
                .from(schema.photoVersions)
                .where(inArray(schema.photoVersions.photoId, chunk)),
            ),
          )
        ).flat()
      : [];

  const keysToDelete: string[] = [];
  for (const p of photoRows) {
    keysToDelete.push(p.proofR2Key, p.thumbR2Key);
  }
  for (const v of versionRows) {
    keysToDelete.push(v.reviewR2Key);
    if (v.finalHiresR2Key) keysToDelete.push(v.finalHiresR2Key);
    if (v.finalWebR2Key) keysToDelete.push(v.finalWebR2Key);
  }

  const logger = c.get('logger');
  await db.delete(schema.galleries).where(eq(schema.galleries.id, id));
  logger.info('gallery.deleted', { galleryId: id, deletedStorageKeys: keysToDelete.length });

  if (keysToDelete.length > 0) {
    runInBackground(
      c,
      Promise.allSettled(keysToDelete.map((key) => deleteStorageObject(c.env, key, logger))),
      logger,
      'gallery_delete_storage',
    );
  }

  return c.json({ ok: true });
});

adminGalleryRoutes.post('/:id/presign-upload', async (c) => {
  if (!isStorageConfigured(c.env)) {
    c.get('logger').error('storage.unconfigured', undefined, { galleryId: c.req.param('id') });
    return c.json(
      {
        error:
          'Object storage is not configured yet. Add S3_ENDPOINT, S3_BUCKET_NAME, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY (e.g. Backblaze B2 or Supabase Storage) in Cloudflare Pages secrets.',
      },
      503,
    );
  }

  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const id = c.req.param('id');

  const rows = await db
    .select({ id: schema.galleries.id })
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  if (rows.length === 0) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const body = await c.req.json<PresignUploadRequest>();
  if (!body.filename || !body.contentType || !body.kind) {
    return c.json({ error: 'filename, contentType, and kind are required.' }, 400);
  }

  const key = buildR2Key(id, body.kind, body.filename, body.photoId, body.versionNumber);
  const { uploadUrl, headers } = await presignR2Put(c.env, origin, key, body.contentType);

  return c.json({
    key,
    uploadUrl,
    method: 'PUT' as const,
    headers,
  });
});

adminGalleryRoutes.post('/:id/photos', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');

  const galleryRows = await db
    .select({
      id: schema.galleries.id,
      coverPhotoId: schema.galleries.coverPhotoId,
    })
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const body = await c.req.json<{
    photos: Array<{
      id?: string;
      originalFilename: string;
      proofR2Key: string;
      thumbR2Key: string;
      sortOrder?: number;
      width?: number | null;
      height?: number | null;
      sizeBytes?: number;
    }>;
  }>();

  if (!Array.isArray(body.photos) || body.photos.length === 0) {
    return c.json({ error: 'At least one photo payload is required.' }, 400);
  }

  const maxSortRows = await db
    .select({ maxSort: sql<number>`coalesce(max(${schema.photos.sortOrder}), -1)` })
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, id));
  let nextSort = Number(maxSortRows[0]?.maxSort ?? -1) + 1;

  const insertedIds: string[] = [];
  let addedBytes = 0;
  for (const item of body.photos) {
    const photoId = item.id || crypto.randomUUID();
    await db.insert(schema.photos).values({
      id: photoId,
      galleryId: id,
      originalFilename: item.originalFilename,
      proofR2Key: item.proofR2Key,
      thumbR2Key: item.thumbR2Key,
      isSelected: false,
      approvalStatus: 'PENDING',
      sortOrder: item.sortOrder ?? nextSort++,
      width: item.width ?? null,
      height: item.height ?? null,
    });
    insertedIds.push(photoId);
    if (typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes)) {
      addedBytes += Math.max(0, Math.round(item.sizeBytes));
    }
  }

  if (addedBytes > 0) {
    await db
      .update(schema.galleries)
      .set({
        storageBytes: sql`${schema.galleries.storageBytes} + ${addedBytes}`,
      })
      .where(eq(schema.galleries.id, id));
  }

  if (!gallery.coverPhotoId && insertedIds[0]) {
    await db
      .update(schema.galleries)
      .set({ coverPhotoId: insertedIds[0] })
      .where(eq(schema.galleries.id, id));
  }

  return c.json({ insertedIds }, 201);
});

adminGalleryRoutes.delete('/:id/photos/:photoId', async (c) => {
  const db = c.get('db');
  const galleryId = c.req.param('id');
  const photoId = c.req.param('photoId');

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, photoId), eq(schema.photos.galleryId, galleryId)))
    .limit(1);
  const photo = photoRows[0];
  if (!photo) {
    return c.json({ error: 'Photo not found.' }, 404);
  }

  const versions = await db
    .select()
    .from(schema.photoVersions)
    .where(eq(schema.photoVersions.photoId, photoId));

  const keys = [photo.proofR2Key, photo.thumbR2Key];
  for (const v of versions) {
    keys.push(v.reviewR2Key);
    if (v.finalHiresR2Key) keys.push(v.finalHiresR2Key);
    if (v.finalWebR2Key) keys.push(v.finalWebR2Key);
  }

  const logger = c.get('logger');
  await db.delete(schema.photos).where(eq(schema.photos.id, photoId));
  logger.info('photo.deleted', { galleryId, photoId, deletedStorageKeys: keys.length });

  runInBackground(
    c,
    Promise.allSettled(keys.map((key) => deleteStorageObject(c.env, key, logger))),
    logger,
    'photo_delete_storage',
  );

  return c.json({ ok: true });
});

adminGalleryRoutes.post('/:id/photos/:photoId/versions', async (c) => {
  const db = c.get('db');
  const galleryId = c.req.param('id');
  const photoId = c.req.param('photoId');

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, photoId), eq(schema.photos.galleryId, galleryId)))
    .limit(1);
  if (photoRows.length === 0) {
    return c.json({ error: 'Photo not found in this gallery.' }, 404);
  }

  const body = await c.req.json<{
    versionNumber?: number;
    reviewR2Key: string;
    finalHiresR2Key?: string | null;
    finalWebR2Key?: string | null;
    sizeBytes?: number;
  }>();

  if (!body.reviewR2Key) {
    return c.json({ error: 'reviewR2Key is required.' }, 400);
  }

  const existingVersions = await db
    .select({ versionNumber: schema.photoVersions.versionNumber })
    .from(schema.photoVersions)
    .where(eq(schema.photoVersions.photoId, photoId));

  const maxVer = existingVersions.reduce((max, v) => Math.max(max, v.versionNumber), 0);
  const versionNumber = body.versionNumber ?? maxVer + 1;

  const versionId = crypto.randomUUID();
  await db.insert(schema.photoVersions).values({
    id: versionId,
    photoId,
    versionNumber,
    reviewR2Key: body.reviewR2Key,
    finalHiresR2Key: body.finalHiresR2Key ?? null,
    finalWebR2Key: body.finalWebR2Key ?? null,
  });

  if (typeof body.sizeBytes === 'number' && body.sizeBytes > 0) {
    await db
      .update(schema.galleries)
      .set({
        storageBytes: sql`${schema.galleries.storageBytes} + ${Math.round(body.sizeBytes)}`,
      })
      .where(eq(schema.galleries.id, galleryId));
  }

  // Reset photo approval back to PENDING when a new edited version arrives
  await db
    .update(schema.photos)
    .set({ approvalStatus: 'PENDING' })
    .where(eq(schema.photos.id, photoId));

  return c.json({ id: versionId, versionNumber }, 201);
});

adminGalleryRoutes.patch('/:id/annotations/:annotationId', async (c) => {
  const db = c.get('db');
  const galleryId = c.req.param('id');
  const annotationId = c.req.param('annotationId');

  const body = await c.req.json<{ resolved: boolean }>();

  // Verify annotation belongs to this gallery (supports both selection-phase and version annotations)
  const rows = await db
    .select({ id: schema.annotations.id })
    .from(schema.annotations)
    .innerJoin(schema.photos, eq(schema.annotations.photoId, schema.photos.id))
    .where(and(eq(schema.annotations.id, annotationId), eq(schema.photos.galleryId, galleryId)))
    .limit(1);

  if (rows.length === 0) {
    return c.json({ error: 'Annotation not found.' }, 404);
  }

  await db
    .update(schema.annotations)
    .set({ resolved: Boolean(body.resolved) })
    .where(eq(schema.annotations.id, annotationId));

  return c.json({ ok: true, resolved: Boolean(body.resolved) });
});

adminGalleryRoutes.get('/:id/export-selections', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const format = c.req.query('format');

  const galleryRows = await db
    .select({ slug: schema.galleries.slug, title: schema.galleries.title })
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const selected = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.galleryId, id), eq(schema.photos.isSelected, true)))
    .orderBy(asc(schema.photos.sortOrder));

  const filenames = selected.map((p) => p.originalFilename);
  const basenames = selected.map((p) => p.originalFilename.replace(/\.[^/.]+$/, ''));

  const lightroomList = filenames.join(', ');
  const lightroomBasenames = basenames.join(', ');
  const captureOneList = filenames.join('\n');

  const csvLines = [
    'sort_order,filename,basename,selection_note,approval_status',
    ...selected.map((p) =>
      [
        String(p.sortOrder + 1),
        escapeCsvCell(p.originalFilename),
        escapeCsvCell(p.originalFilename.replace(/\.[^/.]+$/, '')),
        escapeCsvCell(p.selectionNote ?? ''),
        escapeCsvCell(p.approvalStatus),
      ].join(','),
    ),
  ];
  const csv = csvLines.join('\n');

  if (format === 'csv') {
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${gallery.slug}-selections.csv"`,
      },
    });
  }

  if (format === 'txt') {
    return new Response(captureOneList, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${gallery.slug}-selections.txt"`,
      },
    });
  }

  return c.json({
    count: selected.length,
    filenames,
    lightroomList,
    lightroomBasenames,
    captureOneList,
    csv,
  });
});

adminGalleryRoutes.post('/:id/archive-previews', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const gallery = rows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'DELIVERED' && gallery.status !== 'APPROVED') {
    return c.json(
      { error: 'Archive cleanup is only available once the gallery is Approved or Delivered.' },
      400,
    );
  }

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, id));

  const keysToPurge: string[] = [];

  for (const photo of photoRows) {
    // Purge large proof image for unselected photos (keep thumbnail intact)
    if (!photo.isSelected && photo.proofR2Key !== photo.thumbR2Key) {
      keysToPurge.push(photo.proofR2Key);
      await db
        .update(schema.photos)
        .set({ proofR2Key: photo.thumbR2Key })
        .where(eq(schema.photos.id, photo.id));
    }
  }

  const logger = c.get('logger');
  const archivedAt = new Date().toISOString();
  await db
    .update(schema.galleries)
    .set({ archivedAt })
    .where(eq(schema.galleries.id, id));

  logger.info('gallery.previews_archived', { galleryId: id, purgedCount: keysToPurge.length });

  if (keysToPurge.length > 0) {
    runInBackground(
      c,
      Promise.allSettled(keysToPurge.map((key) => deleteStorageObject(c.env, key, logger))),
      logger,
      'archive_previews_storage',
    );
  }

  return c.json({
    ok: true,
    archivedAt,
    purgedCount: keysToPurge.length,
  });
});

adminGalleryRoutes.post('/:id/send-reminder', async (c) => {
  const db = c.get('db');
  const logger = c.get('logger');
  const origin = getOrigin(c.req.url);
  const id = c.req.param('id');

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, id))
    .limit(1);
  const gallery = rows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const shareUrl = `${origin}/g/${gallery.slug}`;
  let emailResult: { sent: boolean; reason?: string } = {
    sent: false,
    reason: 'No client email set on this gallery',
  };

  if (gallery.clientEmail) {
    emailResult = await sendResendEmail(
      c.env,
      {
        to: gallery.clientEmail,
        subject: `Gallery Update: ${gallery.title}`,
        html: `<p>Hi ${gallery.clientName},</p><p>Your gallery <strong>${gallery.title}</strong> (${gallery.status}) is ready for you at <a href="${shareUrl}">${shareUrl}</a>.</p>${
          gallery.selectionDeadline
            ? `<p>Selection deadline: <strong>${gallery.selectionDeadline}</strong></p>`
            : ''
        }`,
      },
      logger,
    );
  }

  runInBackground(
    c,
    dispatchNotificationWebhook(
      c.env,
      {
        event: 'REMINDER',
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        details: { shareUrl, emailSent: emailResult.sent },
        timestamp: new Date().toISOString(),
      },
      logger,
    ),
    logger,
    'send_reminder_webhook',
  );

  logger.info('gallery.reminder_sent', {
    galleryId: gallery.id,
    emailSent: emailResult.sent,
    webhookConfigured: Boolean(c.env.NOTIFICATION_WEBHOOK_URL?.trim()),
  });

  return c.json({
    ok: true,
    emailSent: emailResult.sent,
    emailNote: emailResult.reason ?? null,
    webhookDispatched: Boolean(c.env.NOTIFICATION_WEBHOOK_URL?.trim()),
  });
});
