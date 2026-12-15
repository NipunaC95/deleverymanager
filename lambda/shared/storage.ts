import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from './env';
import { rootLogger, type Logger } from './logger';

let cached: S3Client | undefined;

export function s3(): S3Client {
  if (!cached) {
    const endpoint = env.s3Endpoint();

    cached = new S3Client(
      endpoint
        ? {
            region: env.region(),
            endpoint,
            forcePathStyle: true,
            credentials: env.awsCredentials(),
          }
        : { region: env.region() },
    );
  }

  return cached;
}

export function isStorageConfigured(): boolean {
  return Boolean(env.assetsBucket());
}

const TTL = 900;

export async function presignPut(
  key: string,
  contentType: string,
  ttl = TTL,
): Promise<{ uploadUrl: string; headers: Record<string, string> }> {
  const url = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: env.assetsBucket(), Key: key, ContentType: contentType }),
    { expiresIn: ttl },
  );

  return { uploadUrl: url, headers: { 'Content-Type': contentType } };
}

export async function presignGet(
  key: string,
  opts?: { ttlSeconds?: number; downloadFilename?: string },
): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: env.assetsBucket(),
    Key: key,
    ...(opts?.downloadFilename
      ? {
          ResponseContentDisposition: `attachment; filename="${opts.downloadFilename.replace(/["\\]/g, '_')}"`,
        }
      : {}),
  });

  return getSignedUrl(s3(), cmd, { expiresIn: opts?.ttlSeconds ?? TTL });
}

export async function deleteStorageObject(key: string, logger: Logger = rootLogger): Promise<void> {
  if (!env.assetsBucket()) return;

  try {
    await s3().send(new DeleteObjectCommand({ Bucket: env.assetsBucket(), Key: key }));
  } catch (err) {
    logger.warn('storage.s3_delete_failed', {
      key,
      reason: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function deleteStorageObjects(keys: string[]): Promise<void> {
  const unique = [...new Set(keys.filter(Boolean))];

  if (!unique.length || !env.assetsBucket()) return;

  for (let i = 0; i < unique.length; i += 1000) {
    await s3().send(
      new DeleteObjectsCommand({
        Bucket: env.assetsBucket(),
        Delete: { Objects: unique.slice(i, i + 1000).map((Key) => ({ Key })) },
      }),
    );
  }
}

export interface LiveStorageUsage {
  totalBytes: number;
  totalObjects: number;
  bytesByGallery: Record<string, number>;
  source: 's3';
}

export async function getLiveStorageUsage(
  prefix?: string,
  logger: Logger = rootLogger,
): Promise<LiveStorageUsage | null> {
  if (!env.assetsBucket()) return null;

  let totalBytes = 0,
    totalObjects = 0;
  const bytesByGallery: Record<string, number> = {};
  let token: string | undefined;

  try {
    do {
      const r = await s3().send(
        new ListObjectsV2Command({
          Bucket: env.assetsBucket(),
          Prefix: prefix,
          ContinuationToken: token,
          MaxKeys: 1000,
        }),
      );

      for (const o of r.Contents ?? []) {
        totalBytes += o.Size ?? 0;
        totalObjects++;

        const m = o.Key?.match(/^galleries\/([^/]+)\//);

        if (m?.[1]) bytesByGallery[m[1]] = (bytesByGallery[m[1]] ?? 0) + (o.Size ?? 0);
      }

      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
  } catch (err) {
    logger.warn('storage.s3_list_failed', {
      reason: err instanceof Error ? err.message : String(err),
    });

    return null;
  }

  return { totalBytes, totalObjects, bytesByGallery, source: 's3' };
}

export function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

export function buildS3Key(
  galleryId: string,
  kind: 'proof' | 'thumb' | 'review' | 'final-hires' | 'final-web' | 'logo',
  filename: string,
  photoId?: string,
  versionNumber?: number,
): string {
  const clean = sanitizeFilename(filename || 'asset');
  const unique = crypto.randomUUID().slice(0, 8);

  if (kind === 'logo') return `galleries/${galleryId}/branding/${unique}-${clean}`;

  if (kind === 'thumb') return `galleries/${galleryId}/thumbs/${photoId ?? unique}-${unique}.webp`;

  if (kind === 'proof') return `galleries/${galleryId}/proofs/${photoId ?? unique}-${unique}.webp`;

  const ver = versionNumber ?? 1;

  return `galleries/${galleryId}/versions/${photoId ?? unique}/v${ver}/${kind}-${unique}-${clean}`;
}
