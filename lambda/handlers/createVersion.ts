import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  getPhotoInGallery,
  createVersion,
  addStorageBytes,
  updatePhoto,
  nextVersionNumber,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const galleryId = req.param('id');
  const photoId = req.param('photoId');

  if (!(await getPhotoInGallery(galleryId, photoId)))
    return fail(404, 'Photo not found in this gallery.');

  const body = req.json<{
    versionNumber?: number;
    reviewR2Key?: string;
    reviewS3Key?: string;
    finalHiresR2Key?: string | null;
    finalHiresS3Key?: string | null;
    finalWebR2Key?: string | null;
    finalWebS3Key?: string | null;
    sizeBytes?: number;
  }>();
  const reviewS3Key = body.reviewS3Key ?? body.reviewR2Key;

  if (!reviewS3Key) return fail(400, 'reviewR2Key is required.');

  let versionNumber = body.versionNumber ?? (await nextVersionNumber(photoId));
  const versionId = crypto.randomUUID();

  try {
    await createVersion({
      id: versionId,
      photoId,
      galleryId,
      versionNumber,
      reviewS3Key,
      finalHiresS3Key: body.finalHiresS3Key ?? body.finalHiresR2Key ?? null,
      finalWebS3Key: body.finalWebS3Key ?? body.finalWebR2Key ?? null,
      createdAt: new Date().toISOString(),
    });
  } catch {
    versionNumber = await nextVersionNumber(photoId);
    await createVersion({
      id: versionId,
      photoId,
      galleryId,
      versionNumber,
      reviewS3Key,
      finalHiresS3Key: body.finalHiresS3Key ?? body.finalHiresR2Key ?? null,
      finalWebS3Key: body.finalWebS3Key ?? body.finalWebR2Key ?? null,
      createdAt: new Date().toISOString(),
    });
  }

  if (typeof body.sizeBytes === 'number' && body.sizeBytes > 0)
    await addStorageBytes(galleryId, Math.round(body.sizeBytes));

  await updatePhoto(galleryId, photoId, { approvalStatus: 'PENDING' });

  return json({ id: versionId, versionNumber }, 201);
});
