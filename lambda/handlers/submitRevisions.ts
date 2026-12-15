import { createHandler, json, fail } from 'delivery-manager-shared/http';
import {
  sessionGallery,
  insertNotification,
  notifyClientEvent,
} from 'delivery-manager-shared/clientPortal';
import { listPhotos, listAnnotations, updateGallery } from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'IN_REVIEW') return fail(400, 'Gallery is not currently in review.');

  if (gallery.currentRevisionRound >= gallery.maxRevisionRounds)
    return fail(403, 'Revision cap reached. Only final approval is allowed.');

  const nextRound = gallery.currentRevisionRound + 1;
  const photos = await listPhotos(gallery.id);
  const flagged: typeof photos = [];
  let openCount = 0;

  for (const p of photos) {
    const anns = await listAnnotations(p.id);
    const open = anns.filter((a) => !a.resolved);

    openCount += open.length;

    if (p.approvalStatus === 'CHANGES_REQUESTED' || open.length) flagged.push(p);
  }

  await updateGallery(gallery.id, { currentRevisionRound: nextRound, status: 'CHANGES_REQUESTED' });

  const names = flagged
    .slice(0, 3)
    .map((p) => p.originalFilename)
    .join(', ');
  const message = flagged.length
    ? `Round ${nextRound} of ${gallery.maxRevisionRounds}: ${flagged.length} photo(s) flagged (!) ` +
      `with ${openCount} open request(s) (${names}${flagged.length > 3 ? '…' : ''})`
    : `Round ${nextRound} of ${gallery.maxRevisionRounds} revision requests submitted.`;

  await insertNotification(
    gallery,
    'REVISION_REQUESTED',
    `Revision Requests — ${gallery.clientName}`,
    message,
    flagged.length,
  );
  req.logger.info('client.revisions_submitted', {
    galleryId: gallery.id,
    slug,
    revisionRound: nextRound,
    flaggedCount: flagged.length,
  });
  notifyClientEvent(req, 'REVISION_REQUESTED', gallery, {
    revisionRound: nextRound,
    maxRevisionRounds: gallery.maxRevisionRounds,
  });

  return json({ ok: true, status: 'CHANGES_REQUESTED', currentRevisionRound: nextRound });
});
