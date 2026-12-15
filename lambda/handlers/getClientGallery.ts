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
  // Selected-only fetching: explicit ?selectedOnly=true| false wins; otherwise
  // every post-proofing phase defaults to selected-only (unselected photos are
  // never needed again), while PROOFING defaults to all photos.
  const selectedOnlyParam = req.queryParam('selectedOnly');
  const postProofing = gallery.status !== 'DRAFT' && gallery.status !== 'PROOFING';
  const selectedOnly =
    selectedOnlyParam !== undefined ? selectedOnlyParam === 'true' : postProofing;
  const page =
    gallery.status === 'DRAFT'
      ? { photos: [], totalPhotos: 0, totalAllPhotos: 0, selectedCount: 0, hasMore: false }
      : await hydrateGalleryPhotosPage(gallery.id, {
          includeAdminKeys: false,
          selectedOnly,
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
    photoCount: page.totalAllPhotos,
    selectedCount: page.selectedCount,
  });
  const pinRequired = Boolean(gallery.downloadPin && gallery.downloadPin.trim().length > 0);

  return json({
    gallery: galleryDto,
    photos: page.photos,
    totalPhotos: page.totalPhotos,
    totalAllPhotos: page.totalAllPhotos,
    selectedOnly,
    hasMore: page.hasMore,
    pinRequired,
    pinVerified: !pinRequired || session.pinVerified,
  });
});
