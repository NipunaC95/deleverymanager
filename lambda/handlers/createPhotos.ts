import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  getGallery,
  listPhotos,
  createPhoto,
  addStorageBytes,
  updateGallery,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const gallery = await getGallery(id);

  if (!gallery) return fail(404, 'Gallery not found.');

  const body = req.json<{
    photos: Array<{
      id?: string;
      originalFilename: string;
      proofR2Key?: string;
      proofS3Key?: string;
      thumbR2Key?: string;
      thumbS3Key?: string;
      sortOrder?: number;
      width?: number | null;
      height?: number | null;
      sizeBytes?: number;
    }>;
  }>();

  if (!Array.isArray(body.photos) || body.photos.length === 0)
    return fail(400, 'At least one photo payload is required.');

  const existing = await listPhotos(id);
  let nextSort = existing.reduce((m, p) => Math.max(m, p.sortOrder), -1) + 1;
  const insertedIds: string[] = [];
  let addedBytes = 0;

  for (const item of body.photos) {
    const photoId = item.id || crypto.randomUUID();

    await createPhoto({
      id: photoId,
      galleryId: id,
      originalFilename: item.originalFilename,
      proofS3Key: item.proofS3Key ?? item.proofR2Key ?? '',
      thumbS3Key: item.thumbS3Key ?? item.thumbR2Key ?? '',
      isSelected: false,
      selectionNote: null,
      approvalStatus: 'PENDING',
      sortOrder: item.sortOrder ?? nextSort++,
      width: item.width ?? null,
      height: item.height ?? null,
      createdAt: new Date().toISOString(),
    });
    insertedIds.push(photoId);

    if (typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes))
      addedBytes += Math.max(0, Math.round(item.sizeBytes));
  }

  if (addedBytes > 0) await addStorageBytes(id, addedBytes);

  if (!gallery.coverPhotoId && insertedIds[0])
    await updateGallery(id, { coverPhotoId: insertedIds[0] });

  await refreshGalleryCounters(id).catch(() => undefined);

  return json({ insertedIds }, 201);
});
