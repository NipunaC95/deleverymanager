import { eq, inArray } from 'drizzle-orm';
import { chunkArray } from './dbChunk';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import type { Env } from '../types';
import { deleteStorageObject } from './r2';
import { rootLogger, type Logger } from './logger';
import type { AutoDeleteMode, StudioSettingsDTO } from '@shared/types';

const CLEANUP_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

export async function getOrCreateStudioSettings(
  db: DrizzleD1Database<typeof schema>,
): Promise<StudioSettingsDTO> {
  const rows = await db
    .select()
    .from(schema.studioSettings)
    .where(eq(schema.studioSettings.id, 'default'))
    .limit(1);

  if (rows[0]) {
    const row = rows[0];
    return {
      autoDeleteEnabled: row.autoDeleteEnabled,
      autoDeleteDays: row.autoDeleteDays,
      autoDeleteMode:
        row.autoDeleteMode === 'full_gallery' ? 'full_gallery' : 'files_only',
      storageQuotaGb: row.storageQuotaGb,
      lastCleanupAt: row.lastCleanupAt,
      updatedAt: row.updatedAt,
    };
  }

  await db
    .insert(schema.studioSettings)
    .values({
      id: 'default',
      autoDeleteEnabled: false,
      autoDeleteDays: 30,
      autoDeleteMode: 'files_only',
      storageQuotaGb: 10,
    })
    .onConflictDoNothing();

  return {
    autoDeleteEnabled: false,
    autoDeleteDays: 30,
    autoDeleteMode: 'files_only',
    storageQuotaGb: 10,
    lastCleanupAt: null,
    updatedAt: new Date().toISOString(),
  };
}

export function computeGalleryRetention(
  gallery: {
    status: string;
    deliveredAt: string | null;
    archivedAt: string | null;
    createdAt: string;
  },
  settings: { autoDeleteDays: number; autoDeleteMode: AutoDeleteMode },
): {
  deleteAfterAt: string | null;
  daysRemaining: number | null;
  isDue: boolean;
} {
  if (gallery.status !== 'DELIVERED') {
    return { deleteAfterAt: null, daysRemaining: null, isDue: false };
  }

  const baseIso = gallery.deliveredAt || gallery.createdAt;
  const baseMs = Date.parse(baseIso);
  if (!Number.isFinite(baseMs)) {
    return { deleteAfterAt: null, daysRemaining: null, isDue: false };
  }

  const deleteAfterMs = baseMs + settings.autoDeleteDays * 86_400_000;
  const daysRemaining = Math.ceil((deleteAfterMs - Date.now()) / 86_400_000);
  const alreadyCleared = settings.autoDeleteMode === 'files_only' && Boolean(gallery.archivedAt);
  const isDue = daysRemaining <= 0 && !alreadyCleared;

  return {
    deleteAfterAt: new Date(deleteAfterMs).toISOString(),
    daysRemaining,
    isDue,
  };
}

export async function executeRetentionCleanup(
  db: DrizzleD1Database<typeof schema>,
  env: Env,
  options?: { force?: boolean; logger?: Logger },
): Promise<{ processedGalleries: number; deletedObjectsCount: number; lastCleanupAt: string }> {
  const logger = options?.logger ?? rootLogger;
  const settings = await getOrCreateStudioSettings(db);
  const nowIso = new Date().toISOString();

  if (!options?.force) {
    if (!settings.autoDeleteEnabled) {
      return {
        processedGalleries: 0,
        deletedObjectsCount: 0,
        lastCleanupAt: settings.lastCleanupAt ?? nowIso,
      };
    }
    if (settings.lastCleanupAt) {
      const lastMs = Date.parse(settings.lastCleanupAt);
      if (Number.isFinite(lastMs) && Date.now() - lastMs < CLEANUP_COOLDOWN_MS) {
        return {
          processedGalleries: 0,
          deletedObjectsCount: 0,
          lastCleanupAt: settings.lastCleanupAt,
        };
      }
    }
  }

  const deliveredRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.status, 'DELIVERED'));

  let processedGalleries = 0;
  let deletedObjectsCount = 0;

  for (const gallery of deliveredRows) {
    const retention = computeGalleryRetention(gallery, settings);
    if (!retention.isDue) continue;

    const photoRows = await db
      .select({
        id: schema.photos.id,
        proofR2Key: schema.photos.proofR2Key,
        thumbR2Key: schema.photos.thumbR2Key,
      })
      .from(schema.photos)
      .where(eq(schema.photos.galleryId, gallery.id));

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

    const keys: string[] = [];
    for (const p of photoRows) {
      keys.push(p.proofR2Key, p.thumbR2Key);
    }
    for (const v of versionRows) {
      keys.push(v.reviewR2Key);
      if (v.finalHiresR2Key) keys.push(v.finalHiresR2Key);
      if (v.finalWebR2Key) keys.push(v.finalWebR2Key);
    }

    const uniqueKeys = [...new Set(keys.filter(Boolean))];
    if (uniqueKeys.length > 0) {
      const results = await Promise.allSettled(
        uniqueKeys.map((k) => deleteStorageObject(env, k, logger)),
      );
      const failedCount = results.filter((r) => r.status === 'rejected').length;
      if (failedCount > 0) {
        logger.warn('retention.storage_delete_partial_failure', {
          galleryId: gallery.id,
          failedCount,
          attemptedCount: uniqueKeys.length,
        });
      }
      deletedObjectsCount += uniqueKeys.length - failedCount;
    }

    if (settings.autoDeleteMode === 'full_gallery') {
      await db.delete(schema.galleries).where(eq(schema.galleries.id, gallery.id));
    } else {
      await db.delete(schema.photos).where(eq(schema.photos.galleryId, gallery.id));
      await db
        .update(schema.galleries)
        .set({
          archivedAt: nowIso,
          storageBytes: 0,
          coverPhotoId: null,
        })
        .where(eq(schema.galleries.id, gallery.id));
    }

    processedGalleries += 1;
  }

  await db
    .update(schema.studioSettings)
    .set({ lastCleanupAt: nowIso, updatedAt: nowIso })
    .where(eq(schema.studioSettings.id, 'default'));

  if (processedGalleries > 0 || options?.force) {
    logger.info('retention.cleanup_completed', {
      force: Boolean(options?.force),
      processedGalleries,
      deletedObjectsCount,
    });
  }

  return { processedGalleries, deletedObjectsCount, lastCleanupAt: nowIso };
}
