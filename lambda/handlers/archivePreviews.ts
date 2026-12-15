import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  getGallery,
  listPhotos,
  updatePhoto,
  updateGallery,
} from 'delivery-manager-shared/db/repository';
import { deleteStorageObjects } from 'delivery-manager-shared/storage';
import { runBackground } from 'delivery-manager-shared/notify';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const gallery = await getGallery(id);

  if (!gallery) return fail(404, 'Gallery not found.');

  if (gallery.status !== 'DELIVERED' && gallery.status !== 'APPROVED')
    return fail(
      400,
      'Archive cleanup is only available once the gallery is Approved or Delivered.',
    );

  const photos = await listPhotos(id);
  const keysToPurge: string[] = [];

  for (const photo of photos) {
    if (!photo.isSelected && photo.proofS3Key !== photo.thumbS3Key) {
      keysToPurge.push(photo.proofS3Key);
      await updatePhoto(id, photo.id, { proofS3Key: photo.thumbS3Key });
    }
  }

  const archivedAt = new Date().toISOString();

  await updateGallery(id, { archivedAt });
  req.logger.info('gallery.previews_archived', { galleryId: id, purgedCount: keysToPurge.length });

  if (keysToPurge.length)
    runBackground(deleteStorageObjects(keysToPurge), req.logger, 'archive_previews_storage');

  return json({ ok: true, archivedAt, purgedCount: keysToPurge.length });
});
