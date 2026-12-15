import { createHandler, json, fail } from 'delivery-manager-shared/http';
import {
  sessionGallery,
  insertNotification,
  notifyClientEvent,
} from 'delivery-manager-shared/clientPortal';
import {
  listPhotos,
  updatePhoto,
  updateGallery,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'IN_REVIEW') return fail(400, 'Gallery is not currently in review.');

  const photos = await listPhotos(gallery.id);
  for (const p of photos.filter((x) => x.isSelected))
    await updatePhoto(gallery.id, p.id, { approvalStatus: 'APPROVED' });
  await updateGallery(gallery.id, { status: 'APPROVED' });
  await insertNotification(
    gallery,
    'GALLERY_APPROVED',
    `Gallery Approved — ${gallery.clientName}`,
    `Gallery '${gallery.title}' was approved by ${gallery.clientName} and is ready for final delivery.`,
    0,
  );
  req.logger.info('client.gallery_approved', { galleryId: gallery.id, slug });
  notifyClientEvent(req, 'GALLERY_APPROVED', gallery);
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json({ ok: true, status: 'APPROVED' });
});
