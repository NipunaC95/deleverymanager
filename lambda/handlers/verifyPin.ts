import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import { issueClientCookie } from 'delivery-manager-shared/auth';
import {
  isAttemptLocked,
  registerFailedAttempt,
  clearFailedAttempts,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'DELIVERED') return fail(403, 'Gallery downloads are not yet released.');

  const body = req.json<{ pin?: string }>();
  const pin = body.pin?.trim() ?? '';

  // Free brute-force protection: 10 failed attempts per gallery per 15 minutes.
  if (gallery.downloadPin && (await isAttemptLocked('pin', gallery.id, 10, 900))) {
    req.logger.warn('client.pin_locked', { galleryId: gallery.id, slug });

    return fail(429, 'Too many failed attempts. Please try again later.');
  }

  if (gallery.downloadPin && gallery.downloadPin !== pin) {
    await registerFailedAttempt('pin', gallery.id, 900);
    req.logger.warn('client.pin_verify_failed', { galleryId: gallery.id, slug });

    return fail(401, 'Invalid 4-digit download PIN.');
  }

  await clearFailedAttempts('pin', gallery.id);
  req.logger.info('client.pin_verified', { galleryId: gallery.id, slug });

  return json({ ok: true, pinVerified: true }, 200, [
    issueClientCookie({ galleryId: gallery.id, slug: gallery.slug, pinVerified: true }),
  ]);
});
