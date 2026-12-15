import type { LambdaRequest } from './http';
import { readClientSession, type ClientSession } from './auth';
import { getGallery } from './db/repository';
import type { GalleryItem } from './db/types';
import { dispatchNotificationWebhook, runBackground } from './notify';
import { createNotification } from './db/repository';

export function isExpired(iso: string | null): boolean {
  if (!iso) return false;

  const ts = Date.parse(iso);

  return Number.isFinite(ts) && ts < Date.now();
}

export async function sessionGallery(
  req: LambdaRequest,
  slug: string,
): Promise<{ session: ClientSession; gallery: GalleryItem } | { error: string; status: number }> {
  const session = readClientSession(req, slug);

  if (!session) return { error: 'Gallery access required.', status: 401 };

  const gallery = await getGallery(session.galleryId);

  if (!gallery) return { error: 'Gallery not found.', status: 404 };

  return { session, gallery };
}

export function notifyClientEvent(
  req: LambdaRequest,
  event: 'SELECTION_SUBMITTED' | 'REVISION_REQUESTED' | 'GALLERY_APPROVED',
  gallery: GalleryItem,
  details?: Record<string, unknown>,
) {
  runBackground(
    dispatchNotificationWebhook(
      {
        event,
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        details,
        timestamp: new Date().toISOString(),
      },
      req.logger,
    ),
    req.logger,
    event.toLowerCase(),
  );
}

export async function insertNotification(
  gallery: GalleryItem,
  type: string,
  title: string,
  message: string,
  flaggedCount: number,
) {
  await createNotification({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    gallerySlug: gallery.slug,
    galleryTitle: gallery.title,
    clientName: gallery.clientName,
    type,
    title,
    message,
    flaggedPhotoCount: flaggedCount,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
}
