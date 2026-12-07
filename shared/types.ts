export const GALLERY_STATUSES = [
  'DRAFT',
  'PROOFING',
  'SELECTION_SUBMITTED',
  'EDITING',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'DELIVERED',
] as const;

export type GalleryStatus = (typeof GALLERY_STATUSES)[number];

export const GALLERY_STATUS_LABELS: Record<GalleryStatus, string> = {
  DRAFT: 'Draft',
  PROOFING: 'Proofing',
  SELECTION_SUBMITTED: 'Selection Submitted',
  EDITING: 'Editing',
  IN_REVIEW: 'In Review',
  CHANGES_REQUESTED: 'Changes Requested',
  APPROVED: 'Approved',
  DELIVERED: 'Delivered',
};

export const PHOTO_APPROVAL_STATUSES = [
  'PENDING',
  'APPROVED',
  'CHANGES_REQUESTED',
] as const;

export type PhotoApprovalStatus = (typeof PHOTO_APPROVAL_STATUSES)[number];

export type WatermarkPosition = 'center' | 'bottom-right' | 'diagonal-tile';
export type WatermarkMode = 'text' | 'logo';

export interface WatermarkConfig {
  mode: WatermarkMode;
  text: string;
  logoDataUrl?: string | null;
  logoR2Key?: string | null;
  opacity: number; // 0.05 to 1.0
  position: WatermarkPosition;
  scale?: number; // relative scale multiplier, default 1.0
}

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  mode: 'text',
  text: 'DELIVERY MANAGER',
  logoDataUrl: null,
  logoR2Key: null,
  opacity: 0.35,
  position: 'diagonal-tile',
  scale: 1,
};

export interface AdminRecord {
  id: string;
  email: string;
  createdAt: string;
}

export interface GalleryBrandingConfig {
  studioName: string;
  showSplashCover: boolean;
  welcomeNote: string;
}

export const DEFAULT_BRANDING_CONFIG: GalleryBrandingConfig = {
  studioName: 'Delivery Manager Studio',
  showSplashCover: true,
  welcomeNote:
    'Browse your proofs, select your favorites, and mark any retouching requests directly on the frame.',
};

export interface GalleryDTO {
  id: string;
  slug: string;
  title: string;
  clientName: string;
  clientEmail?: string | null;
  status: GalleryStatus;
  maxSelections: number;
  maxRevisionRounds: number;
  currentRevisionRound: number;
  hasDownloadPin: boolean;
  downloadPin?: string | null; // Returned to admin only
  coverPhotoId: string | null;
  coverThumbUrl: string | null;
  selectionDeadline: string | null;
  expiresAt: string | null;
  storageBytes: number;
  deliveredAt: string | null;
  archivedAt: string | null;
  branding: GalleryBrandingConfig;
  watermarkConfig: WatermarkConfig;
  createdAt: string;
  photoCount?: number;
  selectedCount?: number;
  flaggedCount?: number;
}

export type DownloadVariant = 'hires' | 'web' | 'zip-hires' | 'zip-web';

export interface DownloadLogDTO {
  id: string;
  galleryId: string;
  photoId: string | null;
  filename: string;
  variant: DownloadVariant;
  userAgent: string | null;
  createdAt: string;
}

export type NotificationType =
  | 'SELECTION_SUBMITTED'
  | 'REVISION_REQUESTED'
  | 'GALLERY_APPROVED';

export interface NotificationDTO {
  id: string;
  galleryId: string;
  gallerySlug: string;
  galleryTitle: string;
  clientName: string;
  type: NotificationType;
  title: string;
  message: string;
  flaggedPhotoCount: number;
  isRead: boolean;
  createdAt: string;
}

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface AnnotationDTO {
  id: string;
  photoId: string;
  photoVersionId: string | null;
  revisionRound: number;
  xPercent: number;
  yPercent: number;
  strokes: AnnotationPoint[][] | null;
  comment: string;
  resolved: boolean;
  createdAt: string;
}

export interface PhotoVersionDTO {
  id: string;
  photoId: string;
  versionNumber: number;
  reviewUrl: string | null;
  hasFinalHires: boolean;
  hasFinalWeb: boolean;
  reviewR2Key?: string;
  finalHiresR2Key?: string | null;
  finalWebR2Key?: string | null;
  createdAt: string;
  annotations: AnnotationDTO[];
}

export interface PhotoDTO {
  id: string;
  galleryId: string;
  originalFilename: string;
  thumbUrl: string;
  proofUrl: string;
  isSelected: boolean;
  selectionNote: string | null;
  approvalStatus: PhotoApprovalStatus;
  sortOrder: number;
  width: number | null;
  height: number | null;
  annotations: AnnotationDTO[];
  versions: PhotoVersionDTO[];
}

export interface PresignUploadRequest {
  filename: string;
  contentType: string;
  kind: 'proof' | 'thumb' | 'review' | 'final-hires' | 'final-web' | 'logo';
  photoId?: string;
  versionNumber?: number;
}

export interface PresignUploadResponse {
  key: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
}

export type AutoDeleteMode = 'files_only' | 'full_gallery';

export interface StudioSettingsDTO {
  autoDeleteEnabled: boolean;
  autoDeleteDays: number;
  autoDeleteMode: AutoDeleteMode;
  storageQuotaGb: number;
  lastCleanupAt: string | null;
  updatedAt: string;
}

export interface RetentionGalleryItem {
  id: string;
  slug: string;
  title: string;
  clientName: string;
  status: GalleryStatus;
  storageBytes: number;
  deliveredAt: string | null;
  archivedAt: string | null;
  deleteAfterAt: string | null;
  daysRemaining: number | null;
  isDue: boolean;
}

export interface StorageSummaryDTO {
  totalBytes: number;
  totalObjects: number;
  source: string;
}

export interface AdminSettingsResponse {
  settings: StudioSettingsDTO;
  storageSummary: StorageSummaryDTO;
  galleries: RetentionGalleryItem[];
  capabilities: {
    storageConfigured: boolean;
    googleSsoConfigured: boolean;
    resendConfigured: boolean;
    webhookConfigured: boolean;
  };
}

export interface AdminGalleryDetailResponse {
  gallery: GalleryDTO;
  photos: PhotoDTO[];
  downloadLogs: DownloadLogDTO[];
  notifications: NotificationDTO[];
}

export interface ClientGalleryResponse {
  gallery: Omit<GalleryDTO, 'downloadPin'>;
  photos: PhotoDTO[];
  pinRequired: boolean;
  pinVerified: boolean;
}

export interface FinalDownloadAsset {
  photoId: string;
  filename: string;
  versionNumber: number;
  hiresUrl: string | null;
  webUrl: string | null;
}

export const VALID_ADMIN_TRANSITIONS: Record<GalleryStatus, readonly GalleryStatus[]> = {
  DRAFT: ['PROOFING'],
  PROOFING: ['DRAFT', 'SELECTION_SUBMITTED'],
  SELECTION_SUBMITTED: ['PROOFING', 'EDITING'],
  EDITING: ['IN_REVIEW', 'SELECTION_SUBMITTED'],
  IN_REVIEW: ['EDITING', 'CHANGES_REQUESTED', 'APPROVED'],
  CHANGES_REQUESTED: ['EDITING', 'IN_REVIEW'],
  APPROVED: ['DELIVERED', 'IN_REVIEW'],
  DELIVERED: ['APPROVED'],
};
