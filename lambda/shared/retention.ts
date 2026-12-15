import type { StudioSettingsDTO, AutoDeleteMode } from '@shared/types';
import { type Logger } from './logger';
import {
  getSettings,
  updateSettings,
  listGalleriesByStatus,
  purgeGalleryFiles,
  cascadeDeleteGallery,
  getGallery,
} from './db/repository';
import type { GalleryItem } from './db/types';

export async function getOrCreateStudioSettings(): Promise<StudioSettingsDTO> {
  const s = await getSettings();

  return {
    autoDeleteEnabled: s.autoDeleteEnabled,
    autoDeleteDays: s.autoDeleteDays,
    autoDeleteMode: (s.autoDeleteMode === 'full_gallery'
      ? 'full_gallery'
      : 'files_only') as AutoDeleteMode,
    storageQuotaGb: s.storageQuotaGb,
    lastCleanupAt: s.lastCleanupAt,
    updatedAt: s.updatedAt,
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
) {
  if (gallery.status !== 'DELIVERED')
    return { deleteAfterAt: null, daysRemaining: null, isDue: false };

  const baseMs = Date.parse(gallery.deliveredAt || gallery.createdAt);

  if (!Number.isFinite(baseMs)) return { deleteAfterAt: null, daysRemaining: null, isDue: false };

  const deleteAfterMs = baseMs + settings.autoDeleteDays * 86_400_000;
  const daysRemaining = Math.ceil((deleteAfterMs - Date.now()) / 86_400_000);
  const alreadyCleared = settings.autoDeleteMode === 'files_only' && Boolean(gallery.archivedAt);

  return {
    deleteAfterAt: new Date(deleteAfterMs).toISOString(),
    daysRemaining,
    isDue: daysRemaining <= 0 && !alreadyCleared,
  };
}

const COOLDOWN_MS = 60 * 60 * 1000;

export async function executeRetentionCleanup(options?: {
  force?: boolean;
  logger?: Logger;
}): Promise<{ processedGalleries: number; deletedObjectsCount: number; lastCleanupAt: string }> {
  const logger = options?.logger;
  const settings = await getOrCreateStudioSettings();
  const nowIso = new Date().toISOString();

  if (!options?.force) {
    if (!settings.autoDeleteEnabled)
      return {
        processedGalleries: 0,
        deletedObjectsCount: 0,
        lastCleanupAt: settings.lastCleanupAt ?? nowIso,
      };

    if (settings.lastCleanupAt && Date.now() - Date.parse(settings.lastCleanupAt) < COOLDOWN_MS) {
      return {
        processedGalleries: 0,
        deletedObjectsCount: 0,
        lastCleanupAt: settings.lastCleanupAt,
      };
    }
  }

  const delivered = await listGalleriesByStatus('DELIVERED');
  let processedGalleries = 0,
    deletedObjectsCount = 0;

  for (const gallery of delivered) {
    const retention = computeGalleryRetention(gallery as GalleryItem, settings);

    if (!retention.isDue) continue;

    if (settings.autoDeleteMode === 'full_gallery') {
      const { keys } = await cascadeDeleteGallery(gallery);

      deletedObjectsCount += keys.length;
    } else {
      deletedObjectsCount += await purgeGalleryFiles(gallery.id);

      const { updateGallery } = await import('./db/repository');

      await updateGallery(gallery.id, { archivedAt: nowIso, storageBytes: 0, coverPhotoId: null });
    }

    processedGalleries++;
  }

  await updateSettings({ lastCleanupAt: nowIso });

  if (processedGalleries > 0 || options?.force)
    logger?.info('retention.cleanup_completed', {
      force: Boolean(options?.force),
      processedGalleries,
      deletedObjectsCount,
    });

  return { processedGalleries, deletedObjectsCount, lastCleanupAt: nowIso };
}

export { getGallery };
