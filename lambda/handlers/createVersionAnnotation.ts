import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import {
  getVersionById,
  createAnnotation,
  updatePhoto,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';
import { sanitizeStrokes } from 'delivery-manager-shared/annotations';
import type { AnnotationPoint } from '@shared/types';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const versionId = req.param('versionId');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'IN_REVIEW')
    return fail(403, 'Annotations can only be added during review.');

  if (gallery.currentRevisionRound >= gallery.maxRevisionRounds)
    return fail(403, 'Maximum revision rounds reached. Only final approval is available.');

  const version = await getVersionById(versionId);

  if (!version || version.galleryId !== gallery.id) return fail(404, 'Photo version not found.');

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
    return fail(400, 'Valid pin coordinates (0-100%) and comment are required.');

  const id = crypto.randomUUID();
  const revisionRound = gallery.currentRevisionRound + 1;
  const createdAt = new Date().toISOString();

  await createAnnotation({
    id,
    photoId: version.photoId,
    galleryId: gallery.id,
    photoVersionId: version.id,
    revisionRound,
    xPercent,
    yPercent,
    strokes,
    comment,
    resolved: false,
    createdAt,
  });
  await updatePhoto(gallery.id, version.photoId, { approvalStatus: 'CHANGES_REQUESTED' });
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json(
    {
      annotation: {
        id,
        photoId: version.photoId,
        photoVersionId: version.id,
        revisionRound,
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
