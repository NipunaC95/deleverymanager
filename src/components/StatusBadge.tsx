import {
  GALLERY_STATUS_LABELS,
  type GalleryStatus,
  type PhotoApprovalStatus,
} from '@shared/types';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const GALLERY_STYLE: Record<GalleryStatus, string> = {
  DRAFT: 'border-border bg-secondary text-secondary-foreground',
  PROOFING:
    'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  SELECTION_SUBMITTED:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  EDITING:
    'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  IN_REVIEW:
    'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  CHANGES_REQUESTED:
    'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300',
  APPROVED:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  DELIVERED:
    'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
};

const PHOTO_STYLE: Record<PhotoApprovalStatus, string> = {
  PENDING: 'border-border bg-secondary text-secondary-foreground',
  APPROVED:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  CHANGES_REQUESTED:
    'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300',
};

const PHOTO_LABELS: Record<PhotoApprovalStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes Requested',
};

export function GalleryStatusBadge({ status }: { status: GalleryStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-mono text-[11px] font-medium uppercase tracking-wider',
        GALLERY_STYLE[status],
      )}
    >
      {GALLERY_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PhotoApprovalBadge({ status }: { status: PhotoApprovalStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-mono text-[11px] font-medium uppercase tracking-wider',
        PHOTO_STYLE[status],
      )}
    >
      {PHOTO_LABELS[status]}
    </Badge>
  );
}
