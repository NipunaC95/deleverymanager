import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery, isExpired } from 'delivery-manager-shared/clientPortal';
import {
  getPhotoInGallery,
  createAnnotation,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';
import type { AnnotationPoint } from '@shared/types';
import { sanitizeStrokes } from 'delivery-manager-shared/annotations';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const photoId = req.param('photoId');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (isExpired(gallery.expiresAt)) return fail(403, 'This gallery has expired.');

  if (gallery.status !== 'PROOFING')
    return fail(403, 'Selection comments can only be added while proofing.');

  if (isExpired(gallery.selectionDeadline)) return fail(403, 'The selection deadline has passed.');

  const photo = await getPhotoInGallery(gallery.id, photoId);

  if (!photo) return fail(404, 'Photo not found.');

  if (!photo.isSelected)
    return fail(400, 'Please select this photo first before adding area comments.');

  const body = req.json<{
    xPercent?: number;
    yPercent?: number;
    comment?: string;
    strokes?: AnnotationPoint[][];
  }>();
  const xPercent = Number(body.xPercent);
  const yPercent = Number(body.yPercent);
  const comment = body.comment?.trim() ?? '';
  const strokes = sanitizeStrokes(body.strokes);

  if (
    !Number.isFinite(xPercent) ||
    !Number.isFinite(yPercent) ||
    xPercent < 0 ||
    xPercent > 100 ||
    yPercent < 0 ||
    yPercent > 100 ||
    !comment
  )
    return fail(400, 'Valid coordinates (0-100%) and comment are required.');

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  await createAnnotation({
    id,
    photoId: photo.id,
    galleryId: gallery.id,
    photoVersionId: null,
    revisionRound: 0,
    xPercent,
    yPercent,
    strokes,
    comment,
    resolved: false,
    createdAt,
  });
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json(
    {
      annotation: {
        id,
        photoId: photo.id,
        photoVersionId: null,
        revisionRound: 0,
        xPercent,
        yPercent,
        strokes,
        comment,
        resolved: false,
        createdAt,
      },
    },
    201,
  );
});
