import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import {
  getPhotoInGallery,
  cascadeDeletePhoto,
  refreshGalleryCounters,
  updateGallery,
  getGallery,
} from '../shared/db/repository';
import { deleteStorageObjects } from '../shared/storage';
import { runBackground } from '../shared/notify';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const galleryId = req.param('id');
  const photoId = req.param('photoId');
  const photo = await getPhotoInGallery(galleryId, photoId);

  if (!photo) return fail(404, 'Photo not found.');

  const keys = await cascadeDeletePhoto(photo);

  req.logger.info('photo.deleted', { galleryId, photoId, deletedStorageKeys: keys.length });
  runBackground(deleteStorageObjects(keys), req.logger, 'photo_delete_storage');

  const gallery = await getGallery(galleryId);

  if (gallery?.coverPhotoId === photoId) await updateGallery(galleryId, { coverPhotoId: null });

  await refreshGalleryCounters(galleryId).catch(() => undefined);

  return json({ ok: true });
});
