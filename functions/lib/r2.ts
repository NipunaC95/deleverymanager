import { AwsClient } from 'aws4fetch';
import type { Env } from '../types';
import { getJwtSecret, signJwt, verifyJwt } from './crypto';

const DEFAULT_URL_TTL_SECONDS = 900; // 15 minutes

function hasS3PresignCredentials(env: Env): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID?.trim() &&
      env.R2_ACCESS_KEY_ID?.trim() &&
      env.R2_SECRET_ACCESS_KEY?.trim() &&
      env.R2_BUCKET_NAME?.trim(),
  );
}

function buildS3ObjectUrl(env: Env, key: string): string {
  const accountId = env.R2_ACCOUNT_ID!.trim();
  const bucket = env.R2_BUCKET_NAME!.trim();
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${encodedKey}`;
}

export interface LocalR2TokenPayload {
  op: 'put' | 'get';
  key: string;
  contentType?: string;
  downloadFilename?: string;
}

export async function presignR2Put(
  env: Env,
  origin: string,
  key: string,
  contentType: string,
  ttlSeconds = DEFAULT_URL_TTL_SECONDS,
): Promise<{ uploadUrl: string; headers: Record<string, string> }> {
  if (hasS3PresignCredentials(env)) {
    const aws = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
      service: 's3',
      region: 'auto',
    });

    const url = new URL(buildS3ObjectUrl(env, key));
    url.searchParams.set('X-Amz-Expires', String(ttlSeconds));

    const signed = await aws.sign(
      new Request(url.toString(), {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
        },
      }),
      {
        aws: { signQuery: true },
      },
    );

    return {
      uploadUrl: signed.url,
      headers: {
        'Content-Type': contentType,
      },
    };
  }

  // Local Wrangler Miniflare R2 fallback (signed short-lived token)
  const token = await signJwt(
    { op: 'put', key, contentType } satisfies LocalR2TokenPayload,
    getJwtSecret(env.JWT_SECRET),
    ttlSeconds,
  );
  return {
    uploadUrl: `${origin}/api/r2-local?token=${encodeURIComponent(token)}`,
    headers: {
      'Content-Type': contentType,
    },
  };
}

export async function presignR2Get(
  env: Env,
  origin: string,
  key: string,
  options?: {
    ttlSeconds?: number;
    downloadFilename?: string;
  },
): Promise<string> {
  const ttlSeconds = options?.ttlSeconds ?? DEFAULT_URL_TTL_SECONDS;
  const downloadFilename = options?.downloadFilename;

  if (hasS3PresignCredentials(env)) {
    const aws = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
      service: 's3',
      region: 'auto',
    });

    const url = new URL(buildS3ObjectUrl(env, key));
    url.searchParams.set('X-Amz-Expires', String(ttlSeconds));
    if (downloadFilename) {
      const safeName = downloadFilename.replace(/["\\]/g, '_');
      url.searchParams.set(
        'response-content-disposition',
        `attachment; filename="${safeName}"`,
      );
    }

    const signed = await aws.sign(
      new Request(url.toString(), {
        method: 'GET',
      }),
      {
        aws: { signQuery: true },
      },
    );
    return signed.url;
  }

  const token = await signJwt(
    {
      op: 'get',
      key,
      downloadFilename,
    } satisfies LocalR2TokenPayload,
    getJwtSecret(env.JWT_SECRET),
    ttlSeconds,
  );
  return `${origin}/api/r2-local?token=${encodeURIComponent(token)}`;
}

export async function verifyLocalR2Token(
  env: Env,
  token: string,
): Promise<LocalR2TokenPayload | null> {
  return verifyJwt<LocalR2TokenPayload>(token, getJwtSecret(env.JWT_SECRET));
}

export function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

export function buildR2Key(
  galleryId: string,
  kind: 'proof' | 'thumb' | 'review' | 'final-hires' | 'final-web' | 'logo',
  filename: string,
  photoId?: string,
  versionNumber?: number,
): string {
  const clean = sanitizeFilename(filename || 'asset');
  const unique = crypto.randomUUID().slice(0, 8);
  if (kind === 'logo') {
    return `galleries/${galleryId}/branding/${unique}-${clean}`;
  }
  if (kind === 'thumb') {
    return `galleries/${galleryId}/thumbs/${photoId ?? unique}-${unique}.webp`;
  }
  if (kind === 'proof') {
    return `galleries/${galleryId}/proofs/${photoId ?? unique}-${unique}.webp`;
  }
  const ver = versionNumber ?? 1;
  return `galleries/${galleryId}/versions/${photoId ?? unique}/v${ver}/${kind}-${unique}-${clean}`;
}
