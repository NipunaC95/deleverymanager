import { asc, eq, inArray, sql } from 'drizzle-orm';
import { chunkArray } from './dbChunk';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import type { Env } from '../types';
import { presignR2Get } from './r2';
import { rootLogger } from './logger';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type AnnotationDTO,
  type AnnotationPoint,
  type GalleryBrandingConfig,
  type GalleryDTO,
  type GalleryStatus,
  type PhotoApprovalStatus,
  type PhotoDTO,
  type PhotoVersionDTO,
  type WatermarkConfig,
} from '@shared/types';

export function parseBrandingConfig(json: string | null): GalleryBrandingConfig {
  if (!json) return { ...DEFAULT_BRANDING_CONFIG };
  try {
    const parsed = JSON.parse(json) as Partial<GalleryBrandingConfig>;
    return {
      ...DEFAULT_BRANDING_CONFIG,
      ...parsed,
    };
  } catch (err) {
    rootLogger.warn('mapper.invalid_branding_json', {
      reason: err instanceof Error ? err.message : String(err),
    });
    return { ...DEFAULT_BRANDING_CONFIG };
  }
}

function parseStrokes(json: string | null): AnnotationPoint[][] | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as AnnotationPoint[][]) : null;
  } catch (err) {
    rootLogger.warn('mapper.invalid_strokes_json', {
      reason: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export function parseWatermarkConfig(json: string): WatermarkConfig {
  try {
    const parsed = JSON.parse(json) as Partial<WatermarkConfig>;
    return {
      ...DEFAULT_WATERMARK_CONFIG,
      ...parsed,
    };
  } catch (err) {
    rootLogger.warn('mapper.invalid_watermark_json', {
      reason: err instanceof Error ? err.message : String(err),
    });
    return { ...DEFAULT_WATERMARK_CONFIG };
  }
}

export interface PaginatedPhotosResult {
  photos: PhotoDTO[];
  totalPhotos: number;
  selectedCount: number;
  hasMore: boolean;
}

export async function hydrateGalleryPhotosPage(
  db: DrizzleD1Database<typeof schema>,
  env: Env,
  origin: string,
  galleryId: string,
  options: { includeAdminKeys?: boolean; limit?: number; offset?: number },
): Promise<PaginatedPhotosResult> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const [countRow] = await db
    .select({
      total: sql<number>`count(*)`,
      selected: sql<number>`sum(case when ${schema.photos.isSelected} = 1 then 1 else 0 end)`,
    })
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, galleryId));

  const totalPhotos = Number(countRow?.total ?? 0);
  const selectedCount = Number(countRow?.selected ?? 0);

  if (totalPhotos === 0 || offset >= totalPhotos) {
    return { photos: [], totalPhotos, selectedCount, hasMore: false };
  }

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, galleryId))
    .orderBy(asc(schema.photos.sortOrder), asc(schema.photos.createdAt))
    .limit(limit)
    .offset(offset);

  const photos = await hydratePhotoRows(db, env, origin, photoRows, options);
  return {
    photos,
    totalPhotos,
    selectedCount,
    hasMore: offset + photos.length < totalPhotos,
  };
}

export async function hydrateGalleryPhotos(
  db: DrizzleD1Database<typeof schema>,
  env: Env,
  origin: string,
  galleryId: string,
  options: { includeAdminKeys?: boolean },
): Promise<PhotoDTO[]> {
  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, galleryId))
    .orderBy(asc(schema.photos.sortOrder), asc(schema.photos.createdAt));

  return hydratePhotoRows(db, env, origin, photoRows, options);
}

async function hydratePhotoRows(
  db: DrizzleD1Database<typeof schema>,
  env: Env,
  origin: string,
  photoRows: (typeof schema.photos.$inferSelect)[],
  options: { includeAdminKeys?: boolean },
): Promise<PhotoDTO[]> {

  if (photoRows.length === 0) return [];

  const photoIds = photoRows.map((p) => p.id);
  const photoIdChunks = chunkArray(photoIds);

  const versionRows = (
    await Promise.all(
      photoIdChunks.map((chunk) =>
        db
          .select()
          .from(schema.photoVersions)
          .where(inArray(schema.photoVersions.photoId, chunk))
          .orderBy(asc(schema.photoVersions.versionNumber)),
      ),
    )
  ).flat();

  const annotationRows = (
    await Promise.all(
      photoIdChunks.map((chunk) =>
        db
          .select()
          .from(schema.annotations)
          .where(inArray(schema.annotations.photoId, chunk))
          .orderBy(asc(schema.annotations.createdAt)),
      ),
    )
  ).flat();

  const annotationsByVersion = new Map<string, AnnotationDTO[]>();
  const annotationsByPhoto = new Map<string, AnnotationDTO[]>();

  for (const ann of annotationRows) {
    const dto: AnnotationDTO = {
      id: ann.id,
      photoId: ann.photoId,
      photoVersionId: ann.photoVersionId,
      revisionRound: ann.revisionRound,
      xPercent: ann.xPercent,
      yPercent: ann.yPercent,
      strokes: parseStrokes(ann.strokesJson),
      comment: ann.comment,
      resolved: ann.resolved,
      createdAt: ann.createdAt,
    };
    if (ann.photoVersionId) {
      const list = annotationsByVersion.get(ann.photoVersionId) ?? [];
      list.push(dto);
      annotationsByVersion.set(ann.photoVersionId, list);
    } else {
      const list = annotationsByPhoto.get(ann.photoId) ?? [];
      list.push(dto);
      annotationsByPhoto.set(ann.photoId, list);
    }
  }

  const versionsByPhoto = new Map<string, PhotoVersionDTO[]>();
  for (const ver of versionRows) {
    const reviewUrl = await presignR2Get(env, origin, ver.reviewR2Key);
    const list = versionsByPhoto.get(ver.photoId) ?? [];
    list.push({
      id: ver.id,
      photoId: ver.photoId,
      versionNumber: ver.versionNumber,
      reviewUrl,
      hasFinalHires: Boolean(ver.finalHiresR2Key),
      hasFinalWeb: Boolean(ver.finalWebR2Key),
      ...(options.includeAdminKeys
        ? {
            reviewR2Key: ver.reviewR2Key,
            finalHiresR2Key: ver.finalHiresR2Key,
            finalWebR2Key: ver.finalWebR2Key,
          }
        : {}),
      createdAt: ver.createdAt,
      annotations: annotationsByVersion.get(ver.id) ?? [],
    });
    versionsByPhoto.set(ver.photoId, list);
  }

  return Promise.all(
    photoRows.map(async (p) => {
      const [thumbUrl, proofUrl] = await Promise.all([
        presignR2Get(env, origin, p.thumbR2Key),
        presignR2Get(env, origin, p.proofR2Key),
      ]);
      return {
        id: p.id,
        galleryId: p.galleryId,
        originalFilename: p.originalFilename,
        thumbUrl,
        proofUrl,
        isSelected: p.isSelected,
        selectionNote: p.selectionNote,
        approvalStatus: p.approvalStatus as PhotoApprovalStatus,
        sortOrder: p.sortOrder,
        width: p.width,
        height: p.height,
        annotations: annotationsByPhoto.get(p.id) ?? [],
        versions: versionsByPhoto.get(p.id) ?? [],
      };
    }),
  );
}

export async function toGalleryDTO(
  row: typeof schema.galleries.$inferSelect,
  env: Env,
  origin: string,
  options: {
    includeDownloadPin?: boolean;
    coverThumbR2Key?: string | null;
    photoCount?: number;
    selectedCount?: number;
    flaggedCount?: number;
  },
): Promise<GalleryDTO> {
  const watermarkConfig = parseWatermarkConfig(row.watermarkConfigJson);
  const branding = parseBrandingConfig(row.brandingJson);
  if (watermarkConfig.logoR2Key && !watermarkConfig.logoDataUrl) {
    watermarkConfig.logoDataUrl = await presignR2Get(env, origin, watermarkConfig.logoR2Key);
  }
  const coverThumbUrl = options.coverThumbR2Key
    ? await presignR2Get(env, origin, options.coverThumbR2Key)
    : null;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    clientName: row.clientName,
    ...(options.includeDownloadPin ? { clientEmail: row.clientEmail } : {}),
    status: row.status as GalleryStatus,
    maxSelections: row.maxSelections,
    maxRevisionRounds: row.maxRevisionRounds,
    currentRevisionRound: row.currentRevisionRound,
    hasDownloadPin: Boolean(row.downloadPin && row.downloadPin.trim().length > 0),
    ...(options.includeDownloadPin ? { downloadPin: row.downloadPin } : {}),
    coverPhotoId: row.coverPhotoId,
    coverThumbUrl,
    selectionDeadline: row.selectionDeadline,
    expiresAt: row.expiresAt,
    storageBytes: row.storageBytes ?? 0,
    deliveredAt: row.deliveredAt ?? null,
    archivedAt: row.archivedAt ?? null,
    branding,
    watermarkConfig,
    createdAt: row.createdAt,
    photoCount: options.photoCount,
    selectedCount: options.selectedCount,
    flaggedCount: options.flaggedCount,
  };
}
