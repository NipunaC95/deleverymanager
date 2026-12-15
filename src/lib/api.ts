import type { PresignUploadResponse } from '@shared/types';
import { logger } from './logger';
import { getAccessToken, clearTokens } from './cognito';

export class ApiError extends Error {
  readonly status: number;
  readonly requestId?: string;

  constructor(message: string, status: number, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.requestId = requestId;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  // Admin routes are protected by the API Gateway Cognito JWT authorizer.
  if (path.startsWith('/api/admin')) {
    const token = getAccessToken();
    if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    logger.error('api.network_error', err, { method, path });
    throw err;
  }

  const headerRequestId = res.headers.get('X-Request-Id') ?? undefined;
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  const requestId =
    headerRequestId ??
    (typeof parsed.requestId === 'string' ? parsed.requestId : undefined);

  if (!res.ok) {
    const message =
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `Request failed (${res.status})`;
    const apiErr = new ApiError(message, res.status, requestId);
    if (res.status >= 500) {
      logger.error('api.server_error', apiErr, {
        method,
        path,
        status: res.status,
        requestId,
      });
    } else {
      logger.warn('api.client_error', {
        method,
        path,
        status: res.status,
        requestId,
        errorMessage: message,
      });
    }
    throw apiErr;
  }

  if (path === '/api/admin/logout') clearTokens();
  return parsed as T;
}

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
