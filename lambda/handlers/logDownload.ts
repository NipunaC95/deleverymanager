import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import { createDownloadLog } from 'delivery-manager-shared/db/repository';
import type { DownloadVariant } from '@shared/types';

const VALID: DownloadVariant[] = ['hires', 'web', 'zip-hires', 'zip-web'];
export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { session, gallery } = r;

  if (gallery.status !== 'DELIVERED') return fail(403, 'Gallery downloads are not active.');

  if (gallery.downloadPin && !session.pinVerified) return fail(403, 'PIN verification required.');

  const body = req.json<{
    photoId?: string | null;
    filename?: string;
    variant?: DownloadVariant;
  }>();

  if (!body.filename || !body.variant || !VALID.includes(body.variant))
    return fail(400, 'Valid filename and download variant required.');

  await createDownloadLog({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    photoId: body.photoId ?? null,
    filename: body.filename.slice(0, 160),
    variant: body.variant,
    userAgent: (req.header('user-agent') ?? '').slice(0, 180) || null,
    createdAt: new Date().toISOString(),
  });

  return json({ ok: true }, 201);
});
