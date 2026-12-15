import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import { updatePhoto, refreshGalleryCounters } from 'delivery-manager-shared/db/repository';
import type { PhotoApprovalStatus } from '@shared/types';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const photoId = req.param('photoId');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'IN_REVIEW') return fail(403, 'Gallery is not currently in review.');

  const body = req.json<{ approvalStatus?: PhotoApprovalStatus }>();

  if (
    body.approvalStatus !== 'APPROVED' &&
    body.approvalStatus !== 'CHANGES_REQUESTED' &&
    body.approvalStatus !== 'PENDING'
  )
    return fail(400, 'Invalid approval status.');

  if (
    body.approvalStatus === 'CHANGES_REQUESTED' &&
    gallery.currentRevisionRound >= gallery.maxRevisionRounds
  )
    return fail(403, 'Maximum included revision rounds have been used.');

  await updatePhoto(gallery.id, photoId, { approvalStatus: body.approvalStatus });
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json({ ok: true, approvalStatus: body.approvalStatus });
});
