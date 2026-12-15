import type {
  AnnotationDTO,
  AnnotationPoint,
  ClientGalleryResponse,
  DownloadVariant,
  FinalDownloadAsset,
  GalleryStatus,
  PhotoApprovalStatus,
} from '@shared/types';
import { apiFetch } from './client';

export interface GalleryInfo {
  slug: string;
  title: string;
  clientName: string;
  status: GalleryStatus;
  expired: boolean;
  authenticated: boolean;
  selectionDeadline: string | null;
  expiresAt: string | null;
}

export type ClientGalleryPageResponse = ClientGalleryResponse & {
  totalPhotos?: number;
  totalAllPhotos?: number;
  selectedOnly?: boolean;
  hasMore?: boolean;
};

export interface PatchSelectionPayload {
  isSelected?: boolean;
  selectionNote?: string | null;
}

export interface CreateAnnotationPayload {
  xPercent: number;
  yPercent: number;
  comment: string;
  strokes?: AnnotationPoint[][];
}

export interface LogDownloadPayload {
  photoId?: string | null;
  filename: string;
  variant: DownloadVariant;
}

const base = (slug: string) => `/api/g/${slug}`;

export async function getGalleryInfo(slug: string): Promise<GalleryInfo> {
  return apiFetch<GalleryInfo>(`${base(slug)}/info`);
}

export async function unlockGallery(slug: string, password: string): Promise<void> {
  await apiFetch(`${base(slug)}/unlock`, {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutClientGallery(slug: string): Promise<void> {
  await apiFetch(`${base(slug)}/logout`, { method: 'POST' });
}

export async function getClientGalleryPage(
  slug: string,
  opts: { limit?: number; offset?: number; selectedOnly?: boolean } = {},
): Promise<ClientGalleryPageResponse> {
  const params = new URLSearchParams({
    limit: String(opts.limit ?? 50),
    offset: String(opts.offset ?? 0),
  });

  if (opts.selectedOnly) params.set('selectedOnly', 'true');

  return apiFetch<ClientGalleryPageResponse>(`${base(slug)}?${params}`);
}

export async function patchSelection(
  slug: string,
  photoId: string,
  payload: PatchSelectionPayload,
): Promise<void> {
  await apiFetch(`${base(slug)}/photos/${photoId}/selection`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function submitSelection(slug: string): Promise<{
  status: string;
  selectedCount: number;
}> {
  return apiFetch(`${base(slug)}/submit-selection`, { method: 'POST' });
}

export async function setPhotoApproval(
  slug: string,
  photoId: string,
  approvalStatus: PhotoApprovalStatus,
): Promise<void> {
  await apiFetch(`${base(slug)}/photos/${photoId}/approval`, {
    method: 'POST',
    body: JSON.stringify({ approvalStatus }),
  });
}

export async function createPhotoAnnotation(
  slug: string,
  photoId: string,
  payload: CreateAnnotationPayload,
): Promise<AnnotationDTO> {
  const res = await apiFetch<{ annotation: AnnotationDTO }>(
    `${base(slug)}/photos/${photoId}/annotations`,
    { method: 'POST', body: JSON.stringify(payload) },
  );

  return res.annotation;
}

export async function createVersionAnnotation(
  slug: string,
  versionId: string,
  payload: CreateAnnotationPayload,
): Promise<AnnotationDTO> {
  const res = await apiFetch<{ annotation: AnnotationDTO }>(
    `${base(slug)}/versions/${versionId}/annotations`,
    { method: 'POST', body: JSON.stringify(payload) },
  );

  return res.annotation;
}

export async function deleteClientAnnotation(slug: string, annotationId: string): Promise<void> {
  await apiFetch(`${base(slug)}/annotations/${annotationId}`, { method: 'DELETE' });
}

export async function submitRevisions(slug: string): Promise<{
  status: string;
  currentRevisionRound: number;
}> {
  return apiFetch(`${base(slug)}/submit-revisions`, { method: 'POST' });
}

export async function approveGallery(slug: string): Promise<{ status: string }> {
  return apiFetch(`${base(slug)}/approve-gallery`, { method: 'POST' });
}

export async function verifyPin(slug: string, pin: string): Promise<void> {
  await apiFetch(`${base(slug)}/verify-pin`, {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export async function getDownloads(slug: string): Promise<FinalDownloadAsset[]> {
  const res = await apiFetch<{ assets: FinalDownloadAsset[] }>(`${base(slug)}/downloads`);

  return res.assets;
}

export async function logDownload(slug: string, payload: LogDownloadPayload): Promise<void> {
  await apiFetch(`${base(slug)}/downloads/log`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
