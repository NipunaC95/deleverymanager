// Single-table DynamoDB entity shapes (stored items, mirrors shared DTO inputs).
export type GalleryStatus =
  | 'DRAFT'
  | 'PROOFING'
  | 'SELECTION_SUBMITTED'
  | 'EDITING'
  | 'IN_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'DELIVERED';

export interface GalleryItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entity: 'GALLERY';
  id: string;
  slug: string;
  title: string;
  clientName: string;
  clientEmail: string | null;
  passwordHash: string;
  status: GalleryStatus;
  maxSelections: number;
  maxRevisionRounds: number;
  currentRevisionRound: number;
  downloadPin: string | null;
  coverPhotoId: string | null;
  selectionDeadline: string | null;
  expiresAt: string | null;
  storageBytes: number;
  branding: unknown;
  watermarkConfig: unknown;
  deliveredAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  photoCount?: number;
  selectedCount?: number;
  flaggedCount?: number;
}

export interface PhotoItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entity: 'PHOTO';
  id: string;
  galleryId: string;
  originalFilename: string;
  proofS3Key: string;
  thumbS3Key: string;
  isSelected: boolean;
  selectionNote: string | null;
  approvalStatus: string;
  sortOrder: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface PhotoVersionItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entity: 'VERSION';
  id: string;
  photoId: string;
  galleryId: string;
  versionNumber: number;
  reviewS3Key: string;
  finalHiresS3Key: string | null;
  finalWebS3Key: string | null;
  createdAt: string;
}

export interface AnnotationItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entity: 'ANNOTATION';
  id: string;
  photoId: string;
  galleryId: string;
  photoVersionId: string | null;
  revisionRound: number;
  xPercent: number;
  yPercent: number;
  strokes: unknown;
  comment: string;
  resolved: boolean;
  createdAt: string;
}

export interface NotificationItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entity: 'NOTIFICATION';
  id: string;
  galleryId: string;
  gallerySlug: string;
  galleryTitle: string;
  clientName: string;
  type: string;
  title: string;
  message: string;
  flaggedPhotoCount: number;
  isRead: boolean;
  createdAt: string;
}

export interface DownloadLogItem {
  PK: string;
  SK: string;
  entity: 'DOWNLOAD_LOG';
  id: string;
  galleryId: string;
  photoId: string | null;
  filename: string;
  variant: string;
  userAgent: string | null;
  createdAt: string;
  ttlEpoch?: number;
}

export interface AttemptItem {
  PK: string;
  SK: string;
  entity: 'ATTEMPT';
  count: number;
  windowStartEpoch: number;
  ttlEpoch: number;
}

export interface SettingsItem {
  PK: string;
  SK: string;
  entity: 'SETTINGS';
  autoDeleteEnabled: boolean;
  autoDeleteDays: number;
  autoDeleteMode: string;
  storageQuotaGb: number;
  lastCleanupAt: string | null;
  updatedAt: string;
  unreadCount?: number;
}

export type AnyItem =
  | GalleryItem
  | PhotoItem
  | PhotoVersionItem
  | AnnotationItem
  | NotificationItem
  | DownloadLogItem
  | AttemptItem
  | SettingsItem;
