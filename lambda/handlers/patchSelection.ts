import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery, isExpired } from 'delivery-manager-shared/clientPortal';
import {
  getPhotoInGallery,
  listPhotos,
  updatePhoto,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const photoId = req.param('photoId');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (isExpired(gallery.expiresAt)) return fail(403, 'This gallery has expired.');

  if (gallery.status !== 'PROOFING') return fail(403, 'Selections are locked for this gallery.');

  if (isExpired(gallery.selectionDeadline)) return fail(403, 'The selection deadline has passed.');

  const body = req.json<{ isSelected?: boolean; selectionNote?: string | null }>();
  const photo = await getPhotoInGallery(gallery.id, photoId);

  if (!photo) return fail(404, 'Photo not found.');

  const nextSelected = body.isSelected !== undefined ? Boolean(body.isSelected) : photo.isSelected;

  if (nextSelected && !photo.isSelected) {
    const all = await listPhotos(gallery.id);
    const otherSelected = all.filter((p) => p.isSelected && p.id !== photoId).length;

    if (otherSelected >= gallery.maxSelections)
      return fail(
        400,
        `Selection limit reached (${gallery.maxSelections} maximum). Deselect another photo first.`,
      );
  }

  const nextNote =
    body.selectionNote !== undefined ? body.selectionNote?.trim() || null : photo.selectionNote;

  await updatePhoto(gallery.id, photoId, { isSelected: nextSelected, selectionNote: nextNote });
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json({ ok: true, photoId, isSelected: nextSelected, selectionNote: nextNote });
});
