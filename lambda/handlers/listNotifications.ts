import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { listNotifications, getSettings } from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const rows = await listNotifications(50);
  const settings = await getSettings(false).catch(() => null);
  const unreadCount = settings?.unreadCount ?? rows.filter((r) => !r.isRead).length;

  return json({
    notifications: rows.map((r) => ({
      id: r.id,
      galleryId: r.galleryId,
      gallerySlug: r.gallerySlug,
      galleryTitle: r.galleryTitle,
      clientName: r.clientName,
      type: r.type,
      title: r.title,
      message: r.message,
      flaggedPhotoCount: r.flaggedPhotoCount,
      isRead: r.isRead,
      createdAt: r.createdAt,
    })),
    unreadCount,
  });
});
