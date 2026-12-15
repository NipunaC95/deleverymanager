import { createHandler, json, fail } from 'delivery-manager-shared/http';
import {
  sessionGallery,
  isExpired,
  insertNotification,
  notifyClientEvent,
} from 'delivery-manager-shared/clientPortal';
import { listPhotos, listAnnotations, updateGallery } from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'PROOFING') return fail(400, 'Selections have already been submitted.');

  if (isExpired(gallery.selectionDeadline)) return fail(403, 'The selection deadline has passed.');

  const all = await listPhotos(gallery.id);
  const selected = all.filter((p) => p.isSelected);

  if (!selected.length) return fail(400, 'Please select at least one photo before submitting.');

  if (selected.length > gallery.maxSelections)
    return fail(
      400,
      `You have selected ${selected.length} photos, exceeding the ${gallery.maxSelections} limit.`,
    );

  const flagged: typeof selected = [];

  for (const p of selected) {
    const anns = await listAnnotations(p.id);

    if (anns.some((a) => !a.resolved) || (p.selectionNote && p.selectionNote.trim()))
      flagged.push(p);
  }

  await updateGallery(gallery.id, { status: 'SELECTION_SUBMITTED' });

  const preview = flagged
    .slice(0, 3)
    .map((p) => p.originalFilename)
    .join(', ');
  const message = flagged.length
    ? `${selected.length} selected (${flagged.length} marked with notes/pen requests: ` +
      `${preview}${flagged.length > 3 ? '…' : ''})`
    : `${selected.length} photo(s) selected and locked for editing.`;

  await insertNotification(
    gallery,
    'SELECTION_SUBMITTED',
    `Selection Submitted — ${gallery.clientName}`,
    message,
    flagged.length,
  );
  req.logger.info('client.selection_submitted', {
    galleryId: gallery.id,
    slug,
    selectedCount: selected.length,
    flaggedCount: flagged.length,
  });
  notifyClientEvent(req, 'SELECTION_SUBMITTED', gallery, { selectedCount: selected.length });

  return json({ ok: true, status: 'SELECTION_SUBMITTED', selectedCount: selected.length });
});
