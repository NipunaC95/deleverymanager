import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  listGalleries,
  refreshGalleryCounters,
  getPhotoById,
} from 'delivery-manager-shared/db/repository';
import { toGalleryDTO } from 'delivery-manager-shared/galleryMapper';
import { getLiveStorageUsage } from 'delivery-manager-shared/storage';
import { executeRetentionCleanup } from 'delivery-manager-shared/retention';
import { runBackground } from 'delivery-manager-shared/notify';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  runBackground(executeRetentionCleanup({ logger: req.logger }), req.logger, 'retention_cleanup');

  const rows = await listGalleries();
  let liveStorage = null;

  try {
    liveStorage = await getLiveStorageUsage(undefined, req.logger);
  } catch {
    liveStorage = null;
  }

  const galleries = await Promise.all(
    rows.map(async (row) => {
      const counts =
        row.photoCount !== undefined
          ? {
              photoCount: row.photoCount,
              selectedCount: row.selectedCount ?? 0,
              flaggedCount: row.flaggedCount ?? 0,
            }
          : await refreshGalleryCounters(row.id).catch(() => ({
              photoCount: 0,
              selectedCount: 0,
              flaggedCount: 0,
            }));
      let coverKey: string | null = null;

      if (row.coverPhotoId) {
        const p = await getPhotoById(row.coverPhotoId).catch(() => null);

        coverKey = p?.thumbS3Key ?? null;
      }

      const dto = await toGalleryDTO(row, {
        includeDownloadPin: true,
        coverThumbS3Key: coverKey,
        photoCount: counts.photoCount,
        selectedCount: counts.selectedCount,
        flaggedCount: counts.flaggedCount,
      });

      if (liveStorage) dto.storageBytes = liveStorage.bytesByGallery[row.id] ?? 0;

      return dto;
    }),
  );
  const fallbackTotalBytes = galleries.reduce((s, g) => s + (g.storageBytes ?? 0), 0);

  return json({
    galleries,
    storageSummary: {
      totalBytes: liveStorage?.totalBytes ?? fallbackTotalBytes,
      totalObjects: liveStorage?.totalObjects ?? 0,
      source: liveStorage?.source ?? 'dynamodb-estimate',
    },
  });
});
