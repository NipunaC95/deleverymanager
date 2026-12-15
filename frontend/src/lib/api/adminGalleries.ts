import type {
  AdminGalleryDetailResponse,
  GalleryBrandingConfig,
  GalleryDTO,
  GalleryStatus,
  PresignUploadRequest,
  PresignUploadResponse,
  StorageSummaryDTO,
  WatermarkConfig,
} from '@shared/types';
import { apiFetch } from './client';

export interface ListGalleriesResponse {
  galleries: GalleryDTO[];
  storageSummary?: StorageSummaryDTO;
}

export type AdminGalleryDetailPageResponse = AdminGalleryDetailResponse & {
  totalPhotos?: number;
  hasMore?: boolean;
};

export interface CreateGalleryPayload {
  title: string;
  clientName: string;
  clientEmail?: string | null;
  slug?: string;
  password: string;
  maxSelections: number;
  maxRevisionRounds: number;
  downloadPin?: string | null;
  selectionDeadline?: string | null;
  expiresAt?: string | null;
  watermarkConfig?: Partial<WatermarkConfig>;
  branding?: Partial<GalleryBrandingConfig>;
}

export interface UpdateGalleryPayload {
  title?: string;
  clientName?: string;
  clientEmail?: string | null;
  password?: string;
  status?: GalleryStatus;
  forceStatus?: boolean;
  maxSelections?: number;
  maxRevisionRounds?: number;
  downloadPin?: string | null;
  coverPhotoId?: string | null;
  selectionDeadline?: string | null;
  expiresAt?: string | null;
  branding?: Partial<GalleryBrandingConfig>;
  watermarkConfig?: Partial<WatermarkConfig>;
}

export interface RegisterPhotoInput {
  id?: string;
  originalFilename: string;
  proofR2Key: string;
  thumbR2Key: string;
  sortOrder?: number;
  width?: number | null;
  height?: number | null;
  sizeBytes?: number;
}

export interface CreatePhotoVersionPayload {
  versionNumber?: number;
  reviewR2Key: string;
  finalHiresR2Key?: string | null;
  finalWebR2Key?: string | null;
  sizeBytes?: number;
}

export interface ExportSelectionsData {
  count: number;
  filenames: string[];
  lightroomList: string;
  lightroomBasenames: string;
  captureOneList: string;
  csv: string;
}

export interface ReminderResult {
  emailSent: boolean;
  emailNote: string | null;
  webhookDispatched: boolean;
}

export interface ArchivePreviewsResult {
  purgedCount: number;
  archivedAt: string;
}

const base = (galleryId: string) => `/api/admin/galleries/${galleryId}`;

export async function listGalleries(): Promise<ListGalleriesResponse> {
  return apiFetch<ListGalleriesResponse>('/api/admin/galleries');
}

export async function getGalleryDetail(
  galleryId: string,
  opts: { limit?: number; offset?: number } = {},
): Promise<AdminGalleryDetailPageResponse> {
  const params = new URLSearchParams({
    limit: String(opts.limit ?? 50),
    offset: String(opts.offset ?? 0),
  });

  return apiFetch<AdminGalleryDetailPageResponse>(`${base(galleryId)}?${params}`);
}

export async function createGallery(payload: CreateGalleryPayload): Promise<GalleryDTO> {
  const res = await apiFetch<{ gallery: GalleryDTO }>('/api/admin/galleries', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  return res.gallery;
}

export async function updateGallery(
  galleryId: string,
  payload: UpdateGalleryPayload,
): Promise<GalleryDTO> {
  const res = await apiFetch<{ gallery: GalleryDTO }>(base(galleryId), {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

  return res.gallery;
}

export async function deleteGallery(galleryId: string): Promise<void> {
  await apiFetch(base(galleryId), { method: 'DELETE' });
}

export async function grantRevisionRound(galleryId: string): Promise<GalleryDTO> {
  const res = await apiFetch<{ gallery: GalleryDTO }>(`${base(galleryId)}/grant-round`, {
    method: 'POST',
  });

  return res.gallery;
}

export async function presignUpload(
  galleryId: string,
  request: PresignUploadRequest,
): Promise<PresignUploadResponse> {
  return apiFetch<PresignUploadResponse>(`${base(galleryId)}/presign-upload`, {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export async function createPhotos(
  galleryId: string,
  photos: RegisterPhotoInput[],
): Promise<string[]> {
  const res = await apiFetch<{ insertedIds: string[] }>(`${base(galleryId)}/photos`, {
    method: 'POST',
    body: JSON.stringify({ photos }),
  });

  return res.insertedIds;
}

export async function deletePhoto(galleryId: string, photoId: string): Promise<void> {
  await apiFetch(`${base(galleryId)}/photos/${photoId}`, { method: 'DELETE' });
}

export async function createPhotoVersion(
  galleryId: string,
  photoId: string,
  payload: CreatePhotoVersionPayload,
): Promise<{ id: string; versionNumber: number }> {
  return apiFetch(`${base(galleryId)}/photos/${photoId}/versions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function patchAdminAnnotation(
  galleryId: string,
  annotationId: string,
  resolved: boolean,
): Promise<void> {
  await apiFetch(`${base(galleryId)}/annotations/${annotationId}`, {
    method: 'PATCH',
    body: JSON.stringify({ resolved }),
  });
}

/** Direct download URL for the CSV/TXT selection export (browser navigation). */
export function galleryExportUrl(galleryId: string, format: 'csv' | 'txt'): string {
  return `${base(galleryId)}/export-selections?format=${format}`;
}

export async function exportSelections(galleryId: string): Promise<ExportSelectionsData> {
  return apiFetch<ExportSelectionsData>(`${base(galleryId)}/export-selections`);
}

export async function archivePreviews(galleryId: string): Promise<ArchivePreviewsResult> {
  return apiFetch<ArchivePreviewsResult>(`${base(galleryId)}/archive-previews`, {
    method: 'POST',
  });
}

export async function sendReminder(galleryId: string): Promise<ReminderResult> {
  return apiFetch<ReminderResult>(`${base(galleryId)}/send-reminder`, { method: 'POST' });
}
