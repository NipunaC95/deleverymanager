import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { getGallery, cascadeDeleteGallery } from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const gallery = await getGallery(id);

  if (!gallery) return fail(404, 'Gallery not found.');

  const { keys } = await cascadeDeleteGallery(gallery);

  req.logger.info('gallery.deleted', { galleryId: id, deletedStorageKeys: keys.length });

  return json({ ok: true });
});
