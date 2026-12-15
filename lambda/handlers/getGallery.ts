import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  getGallery,
  getPhotoById,
  listDownloadLogs,
  listNotificationsByGallery,
} from 'delivery-manager-shared/db/repository';
import { hydrateGalleryPhotosPage, toGalleryDTO } from 'delivery-manager-shared/galleryMapper';
import { getLiveStorageUsage } from 'delivery-manager-shared/storage';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const row = await getGallery(id);

  if (!row) return fail(404, 'Gallery not found.');

  const limitParam = Number(req.queryParam('limit'));
  const offsetParam = Number(req.queryParam('offset'));
  const { photos, totalPhotos, selectedCount, hasMore } = await hydrateGalleryPhotosPage(id, {
    includeAdminKeys: true,
    limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50,
    offset: Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0,
  });
  let coverKey: string | null = null;

  if (row.coverPhotoId) {
    const p = await getPhotoById(row.coverPhotoId).catch(() => null);

    coverKey = p?.thumbS3Key ?? null;
  }

  const gallery = await toGalleryDTO(row, {
    includeDownloadPin: true,
    coverThumbS3Key: coverKey,
    photoCount: totalPhotos,
    selectedCount,
  });

  try {
    const live = await getLiveStorageUsage(`galleries/${id}/`, req.logger);

    if (live) gallery.storageBytes = live.totalBytes;
  } catch {
    /* keep stored */
  }

  const [downloadLogs, notifs] = await Promise.all([
    listDownloadLogs(id, 100),
    listNotificationsByGallery(id),
  ]);

  return json({
    gallery,
    photos,
    totalPhotos,
    hasMore,
    downloadLogs: downloadLogs.map((l) => ({
      id: l.id,
      galleryId: l.galleryId,
      photoId: l.photoId,
      filename: l.filename,
      variant: l.variant,
      userAgent: l.userAgent,
      createdAt: l.createdAt,
    })),
    notifications: notifs.slice(0, 50).map((n) => ({
      id: n.id,
      galleryId: n.galleryId,
      type: n.type,
      title: n.title,
      message: n.message,
      flaggedPhotoCount: n.flaggedPhotoCount,
      isRead: n.isRead,
      createdAt: n.createdAt,
      gallerySlug: row.slug,
      galleryTitle: row.title,
      clientName: row.clientName,
    })),
  });
});
