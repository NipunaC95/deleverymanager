import type { PresignUploadRequest, PresignUploadResponse } from '@shared/types';
import { logger } from '../logger';
import { presignUpload } from './adminGalleries';

export function uploadToPresignedUrl(
  presign: PresignUploadResponse,
  body: Blob,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const targetOrigin = (() => {
    try {
      const url = new URL(presign.uploadUrl);
      return `${url.origin}${url.pathname}`;
    } catch {
      return 'unknown';
    }
  })();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(presign.method, presign.uploadUrl, true);
    xhr.withCredentials = false;

    for (const [k, v] of Object.entries(presign.headers)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        const err = new Error(`Upload failed with status ${xhr.status}`);
        logger.error('upload.http_error', err, {
          status: xhr.status,
          target: targetOrigin,
          bytes: body.size,
        });
        reject(err);
      }
    };

    xhr.onerror = () => {
      const err = new Error('Network error while uploading to R2 storage');
      logger.error('upload.network_error', err, {
        target: targetOrigin,
        bytes: body.size,
      });
      reject(err);
    };

    xhr.send(body);
  });
}

/**
 * Presign an upload slot for a gallery and PUT the bytes to it.
 * Returns the presign response (callers need its `key` for registration calls).
 */
export async function presignAndUpload(
  galleryId: string,
  request: PresignUploadRequest,
  body: Blob,
  onProgress?: (percent: number) => void,
): Promise<PresignUploadResponse> {
  const presign = await presignUpload(galleryId, request);

  await uploadToPresignedUrl(presign, body, onProgress);

  return presign;
}
