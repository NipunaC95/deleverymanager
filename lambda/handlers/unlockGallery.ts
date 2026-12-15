import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { verifyPassword } from 'delivery-manager-shared/crypto';
import { issueClientCookie } from 'delivery-manager-shared/auth';
import { getGalleryBySlug } from 'delivery-manager-shared/db/repository';
import { isExpired } from 'delivery-manager-shared/clientPortal';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const body = req.json<{ password?: string }>();
  const password = body.password?.trim() ?? '';

  if (!password) return fail(400, 'Gallery password is required.');

  const gallery = await getGalleryBySlug(slug);

  if (!gallery) return fail(404, 'Gallery not found.');

  if (isExpired(gallery.expiresAt)) {
    req.logger.warn('client.unlock_expired', { galleryId: gallery.id, slug });

    return fail(403, 'This gallery link has expired.');
  }

  const ok = await verifyPassword(password, gallery.passwordHash);

  if (!ok) {
    req.logger.warn('client.unlock_invalid_password', { galleryId: gallery.id, slug });

    return fail(401, 'Incorrect gallery password.');
  }

  req.logger.info('client.unlock_success', { galleryId: gallery.id, slug });

  return json({ ok: true }, 200, [
    issueClientCookie({
      galleryId: gallery.id,
      slug: gallery.slug,
      pinVerified: !gallery.downloadPin,
    }),
  ]);
});
