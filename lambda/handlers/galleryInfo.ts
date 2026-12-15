import { createHandler, json, fail } from '../shared/http';
import { readClientSession } from '../shared/auth';
import { getGalleryBySlug } from '../shared/db/repository';
import { isExpired } from '../shared/clientPortal';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const gallery = await getGalleryBySlug(slug);

  if (!gallery) return fail(404, 'Gallery not found.');

  const session = readClientSession(req, slug);
  const expired = isExpired(gallery.expiresAt);

  return json({
    slug: gallery.slug,
    title: gallery.title,
    clientName: gallery.clientName,
    status: gallery.status,
    expired,
    authenticated: Boolean(session && session.galleryId === gallery.id && !expired),
    selectionDeadline: gallery.selectionDeadline,
    expiresAt: gallery.expiresAt,
  });
});
