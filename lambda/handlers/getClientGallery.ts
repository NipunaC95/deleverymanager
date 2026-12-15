import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { getPhotoById } from 'delivery-manager-shared/db/repository';
import { sessionGallery, isExpired } from 'delivery-manager-shared/clientPortal';
import { hydrateGalleryPhotosPage, toGalleryDTO } from 'delivery-manager-shared/galleryMapper';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { session, gallery } = r;

  if (gallery.slug !== slug) return fail(404, 'Gallery not found.');

  if (isExpired(gallery.expiresAt)) return fail(403, 'This gallery link has expired.');

  const limitParam = Number(req.queryParam('limit'));
  const offsetParam = Number(req.queryParam('offset'));
  const page =
    gallery.status === 'DRAFT'
      ? { photos: [], totalPhotos: 0, selectedCount: 0, hasMore: false }
      : await hydrateGalleryPhotosPage(gallery.id, {
          includeAdminKeys: false,
          limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50,
          offset: Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0,
        });
  let coverKey: string | null = null;

  if (gallery.coverPhotoId) {
    const p = await getPhotoById(gallery.coverPhotoId).catch(() => null);

    coverKey = p?.thumbS3Key ?? null;
  }

  const galleryDto = await toGalleryDTO(gallery, {
    includeDownloadPin: false,
    coverThumbS3Key: coverKey,
    photoCount: page.totalPhotos,
    selectedCount: page.selectedCount,
  });
  const pinRequired = Boolean(gallery.downloadPin && gallery.downloadPin.trim().length > 0);

  return json({
    gallery: galleryDto,
    photos: page.photos,
    totalPhotos: page.totalPhotos,
    hasMore: page.hasMore,
    pinRequired,
    pinVerified: !pinRequired || session.pinVerified,
  });
});
