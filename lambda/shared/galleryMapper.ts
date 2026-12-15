import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type AnnotationDTO,
  type GalleryBrandingConfig,
  type GalleryDTO,
  type GalleryStatus,
  type PhotoApprovalStatus,
  type PhotoDTO,
  type PhotoVersionDTO,
  type WatermarkConfig,
} from '@shared/types';
import type { GalleryItem, PhotoItem } from './db/types';
import { listPhotos, listVersions, listAnnotations } from './db/repository';
import { presignGet } from './storage';

export function parseBrandingConfig(input: unknown): GalleryBrandingConfig {
  if (!input) return { ...DEFAULT_BRANDING_CONFIG };

  try {
    const parsed = (
      typeof input === 'string' ? JSON.parse(input) : input
    ) as Partial<GalleryBrandingConfig>;

    return { ...DEFAULT_BRANDING_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_BRANDING_CONFIG };
  }
}

export function parseWatermarkConfig(input: unknown): WatermarkConfig {
  try {
    const parsed = (
      typeof input === 'string' ? JSON.parse(input) : input
    ) as Partial<WatermarkConfig>;
    const base = { ...DEFAULT_WATERMARK_CONFIG, ...(parsed ?? {}) };

    if ((base as WatermarkConfig).logoDataUrl === undefined) base.logoDataUrl = null;

    if ((base as WatermarkConfig).logoR2Key === undefined) base.logoR2Key = null;

    return base as WatermarkConfig;
  } catch {
    return { ...DEFAULT_WATERMARK_CONFIG };
  }
}

function toAnnotationDTO(a: {
  id: string;
  photoId: string;
  photoVersionId: string | null;
  revisionRound: number;
  xPercent: number;
  yPercent: number;
  strokes: unknown;
  comment: string;
  resolved: boolean;
  createdAt: string;
}): AnnotationDTO {
  return {
    id: a.id,
    photoId: a.photoId,
    photoVersionId: a.photoVersionId,
    revisionRound: a.revisionRound,
    xPercent: a.xPercent,
    yPercent: a.yPercent,
    strokes: (a.strokes as AnnotationDTO['strokes']) ?? null,
    comment: a.comment,
    resolved: a.resolved,
    createdAt: a.createdAt,
  };
}

export interface HydrateOptions {
  includeAdminKeys?: boolean;
  limit?: number;
  offset?: number;
  /** Restrict the page to selected photos only (counted/paginated before hydration). */
  selectedOnly?: boolean;
}

export async function hydratePhoto(photo: PhotoItem, opts: HydrateOptions = {}): Promise<PhotoDTO> {
  const [thumbUrl, proofUrl, versions, annotations] = await Promise.all([
    presignGet(photo.thumbS3Key).catch(() => ''),
    presignGet(photo.proofS3Key).catch(() => ''),
    listVersions(photo.id),
    listAnnotations(photo.id),
  ]);
  const annByVersion = new Map<string, AnnotationDTO[]>();
  const annByPhoto: AnnotationDTO[] = [];

  for (const a of annotations) {
    const dto = toAnnotationDTO(a);

    if (a.photoVersionId) {
      const l = annByVersion.get(a.photoVersionId) ?? [];

      l.push(dto);
      annByVersion.set(a.photoVersionId, l);
    } else annByPhoto.push(dto);
  }

  const versionDTOs: PhotoVersionDTO[] = await Promise.all(
    versions.map(async (v) => ({
      id: v.id,
      photoId: v.photoId,
      versionNumber: v.versionNumber,
      reviewUrl: await presignGet(v.reviewS3Key).catch(() => null),
      hasFinalHires: Boolean(v.finalHiresS3Key),
      hasFinalWeb: Boolean(v.finalWebS3Key),
      ...(opts.includeAdminKeys
        ? {
            reviewR2Key: v.reviewS3Key,
            finalHiresR2Key: v.finalHiresS3Key,
            finalWebR2Key: v.finalWebS3Key,
          }
        : {}),
      createdAt: v.createdAt,
      annotations: annByVersion.get(v.id) ?? [],
    })),
  );

  return {
    id: photo.id,
    galleryId: photo.galleryId,
    originalFilename: photo.originalFilename,
    thumbUrl,
    proofUrl,
    isSelected: photo.isSelected,
    selectionNote: photo.selectionNote,
    approvalStatus: photo.approvalStatus as PhotoApprovalStatus,
    sortOrder: photo.sortOrder,
    width: photo.width,
    height: photo.height,
    annotations: annByPhoto,
    versions: versionDTOs,
  };
}

export interface PaginatedPhotosResult {
  photos: PhotoDTO[];
  /** Photos matching the current filter (all photos, or selected-only when selectedOnly). */
  totalPhotos: number;
  /** All photos in the gallery regardless of filter. */
  totalAllPhotos: number;
  selectedCount: number;
  hasMore: boolean;
}

export async function hydrateGalleryPhotosPage(
  galleryId: string,
  options: HydrateOptions = {},
): Promise<PaginatedPhotosResult> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const all = await listPhotos(galleryId);
  const selectedCount = all.filter((p) => p.isSelected).length;
  const visible = options.selectedOnly ? all.filter((p) => p.isSelected) : all;
  const totalPhotos = visible.length;

  if (totalPhotos === 0 || offset >= totalPhotos)
    return { photos: [], totalPhotos, totalAllPhotos: all.length, selectedCount, hasMore: false };

  const page = visible.slice(offset, offset + limit);
  const photos = await Promise.all(page.map((p) => hydratePhoto(p, options)));

  return {
    photos,
    totalPhotos,
    totalAllPhotos: all.length,
    selectedCount,
    hasMore: offset + photos.length < totalPhotos,
  };
}

export async function hydrateGalleryPhotos(
  galleryId: string,
  options: HydrateOptions = {},
): Promise<PhotoDTO[]> {
  const all = await listPhotos(galleryId);

  return Promise.all(all.map((p) => hydratePhoto(p, options)));
}

export interface GalleryDTOOptions {
  includeDownloadPin?: boolean;
  coverThumbS3Key?: string | null;
  photoCount?: number;
  selectedCount?: number;
  flaggedCount?: number;
}

export async function toGalleryDTO(
  row: GalleryItem,
  options: GalleryDTOOptions = {},
): Promise<GalleryDTO> {
  const watermarkConfig = parseWatermarkConfig(row.watermarkConfig);
  const branding = parseBrandingConfig(row.branding);

  if (watermarkConfig.logoR2Key && !watermarkConfig.logoDataUrl) {
    watermarkConfig.logoDataUrl = await presignGet(watermarkConfig.logoR2Key).catch(() => null);
  }

  const coverThumbUrl = options.coverThumbS3Key
    ? await presignGet(options.coverThumbS3Key).catch(() => null)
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
