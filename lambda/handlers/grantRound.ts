import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import { getGallery, updateGallery } from '../shared/db/repository';
import { toGalleryDTO } from '../shared/galleryMapper';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const existing = await getGallery(id);

  if (!existing) return fail(404, 'Gallery not found.');

  const nextMax = existing.maxRevisionRounds + 1;

  await updateGallery(id, { maxRevisionRounds: nextMax });

  const updated = await getGallery(id);

  req.logger.info('gallery.revision_round_granted', { galleryId: id, maxRevisionRounds: nextMax });

  return json({ gallery: await toGalleryDTO(updated!, { includeDownloadPin: true }) });
});
