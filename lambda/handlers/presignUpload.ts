import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { getGallery } from 'delivery-manager-shared/db/repository';
import { buildS3Key, presignPut, isStorageConfigured } from 'delivery-manager-shared/storage';
import type { PresignUploadRequest } from '@shared/types';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  if (!isStorageConfigured()) {
    req.logger.error('storage.unconfigured', undefined, { galleryId: req.param('id') });

    return fail(503, 'Object storage (S3 assets bucket) is not configured.');
  }

  const id = req.param('id');

  if (!(await getGallery(id))) return fail(404, 'Gallery not found.');

  const body = req.json<PresignUploadRequest>();

  if (!body.filename || !body.contentType || !body.kind)
    return fail(400, 'filename, contentType, and kind are required.');

  const key = buildS3Key(id, body.kind, body.filename, body.photoId, body.versionNumber);
  const { uploadUrl, headers } = await presignPut(key, body.contentType);

  return json({ key, uploadUrl, method: 'PUT' as const, headers });
});
