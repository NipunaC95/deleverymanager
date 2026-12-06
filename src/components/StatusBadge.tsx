import {
  GALLERY_STATUS_LABELS,
  type GalleryStatus,
  type PhotoApprovalStatus,
} from '@shared/types';
import styles from './StatusBadge.module.scss';

type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

const GALLERY_TONE: Record<GalleryStatus, Tone> = {
  DRAFT: 'neutral',
  PROOFING: 'info',
  SELECTION_SUBMITTED: 'warning',
  EDITING: 'info',
  IN_REVIEW: 'warning',
  CHANGES_REQUESTED: 'danger',
  APPROVED: 'success',
  DELIVERED: 'success',
};

const PHOTO_TONE: Record<PhotoApprovalStatus, Tone> = {
  PENDING: 'neutral',
  APPROVED: 'success',
  CHANGES_REQUESTED: 'danger',
};

const PHOTO_LABELS: Record<PhotoApprovalStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes Requested',
};

export function GalleryStatusBadge({ status }: { status: GalleryStatus }) {
  const tone = GALLERY_TONE[status] ?? 'neutral';
  return (
    <span className={`${styles.badge} ${styles[tone]}`}>
      {GALLERY_STATUS_LABELS[status]}
    </span>
  );
}

export function PhotoApprovalBadge({ status }: { status: PhotoApprovalStatus }) {
  const tone = PHOTO_TONE[status] ?? 'neutral';
  return <span className={`${styles.badge} ${styles[tone]}`}>{PHOTO_LABELS[status]}</span>;
}
