import { AwsClient } from 'aws4fetch';
import type { Env } from '../types';
import { getJwtSecret, signJwt, verifyJwt } from './crypto';

const DEFAULT_URL_TTL_SECONDS = 900; // 15 minutes

interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function inferRegion(endpoint: string, explicitRegion?: string): string {
  if (explicitRegion?.trim()) return explicitRegion.trim();
  const b2Match = endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  if (b2Match?.[1]) return b2Match[1];
  if (endpoint.includes('r2.cloudflarestorage.com')) return 'auto';
  return 'us-east-1';
}

function resolveS3Config(env: Env): S3Config | null {
  const endpoint =
    env.S3_ENDPOINT?.trim().replace(/\/+$/, '') ||
    (env.R2_ACCOUNT_ID?.trim()
      ? `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com`
      : '');
  const bucket = env.S3_BUCKET_NAME?.trim() || env.R2_BUCKET_NAME?.trim() || '';
  const accessKeyId =
    env.S3_ACCESS_KEY_ID?.trim() || env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey =
    env.S3_SECRET_ACCESS_KEY?.trim() || env.R2_SECRET_ACCESS_KEY?.trim() || '';

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    endpoint,
    region: inferRegion(endpoint, env.S3_REGION),
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

function buildS3ObjectUrl(cfg: S3Config, key: string): string {
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const parsed = new URL(cfg.endpoint);
  if (parsed.hostname.toLowerCase().startsWith(`${cfg.bucket.toLowerCase()}.`)) {
    return `${cfg.endpoint}/${encodedKey}`;
  }
  return `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${encodedKey}`;
}

function createAwsClient(cfg: S3Config): AwsClient {
  return new AwsClient({
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    service: 's3',
    region: cfg.region,
  });
}

export interface LocalR2TokenPayload {
  op: 'put' | 'get';
  key: string;
  contentType?: string;
  downloadFilename?: string;
}

export function isStorageConfigured(env: Env): boolean {
  return Boolean(resolveS3Config(env) || env.BUCKET);
}

export async function presignR2Put(
  env: Env,
  origin: string,
  key: string,
  contentType: string,
  ttlSeconds = DEFAULT_URL_TTL_SECONDS,
): Promise<{ uploadUrl: string; headers: Record<string, string> }> {
  const cfg = resolveS3Config(env);
  if (cfg) {
    const aws = createAwsClient(cfg);
    const url = new URL(buildS3ObjectUrl(cfg, key));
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

  const cfg = resolveS3Config(env);
  if (cfg) {
    const aws = createAwsClient(cfg);
    const url = new URL(buildS3ObjectUrl(cfg, key));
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

export async function deleteStorageObject(env: Env, key: string): Promise<void> {
  const cfg = resolveS3Config(env);
  if (cfg) {
    const aws = createAwsClient(cfg);
    const url = buildS3ObjectUrl(cfg, key);
    await aws.fetch(url, { method: 'DELETE' });
    return;
  }
  if (env.BUCKET) {
    await env.BUCKET.delete(key);
  }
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
