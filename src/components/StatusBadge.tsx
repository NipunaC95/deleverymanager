import {
  GALLERY_STATUS_LABELS,
  type GalleryStatus,
  type PhotoApprovalStatus,
} from '@shared/types';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const GALLERY_STYLE: Record<GalleryStatus, string> = {
  DRAFT: 'border-border bg-secondary text-muted-foreground',
  PROOFING:
    'border-[#cfd9f5] bg-[#e9edf8] text-[#1f4fd6] dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  SELECTION_SUBMITTED:
    'border-[#edd7c4] bg-[#f8ece2] text-[#a84e0b] dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  EDITING:
    'border-[#cfd2d7] bg-[#e6e8ec] text-[#3a3e46] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
  IN_REVIEW:
    'border-[#edd7c4] bg-[#f8ece2] text-[#a84e0b] dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  CHANGES_REQUESTED:
    'border-[#f2c8d6] bg-[#ffe9f1] text-[#b4321b] dark:border-red-800 dark:bg-red-950/60 dark:text-red-300',
  APPROVED:
    'border-[#c4dfd1] bg-[#e4f1ea] text-[#147046] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  DELIVERED:
    'border-[#b2d8c5] bg-[#e4f1ea] text-[#147046] dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
};

const PHOTO_STYLE: Record<PhotoApprovalStatus, string> = {
  PENDING: 'border-border bg-secondary text-muted-foreground',
  APPROVED:
    'border-[#c4dfd1] bg-[#e4f1ea] text-[#147046] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  CHANGES_REQUESTED:
    'border-[#f2c8d6] bg-[#ffe9f1] text-[#b4321b] dark:border-red-800 dark:bg-red-950/60 dark:text-red-300',
};

const PHOTO_LABELS: Record<PhotoApprovalStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes Requested',
};

export function GalleryStatusBadge({ status }: { status: GalleryStatus }) {
  const showGreenDot = status === 'APPROVED' || status === 'DELIVERED' || status === 'PROOFING';
  return (
    <Badge
      variant="outline"
      className={cn(
        'h-6 gap-1.5 rounded-[6px] px-2 font-sans text-[12px] font-semibold leading-none',
        GALLERY_STYLE[status],
      )}
    >
      {showGreenDot ? (
        <span
          className={cn(
            'size-1.5 rounded-full',
            status === 'PROOFING' ? 'bg-[#1f4fd6] dark:bg-blue-400' : 'bg-[#147046] dark:bg-emerald-400',
          )}
        />
      ) : null}
      {GALLERY_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PhotoApprovalBadge({ status }: { status: PhotoApprovalStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'h-6 rounded-[6px] px-2 font-sans text-[12px] font-semibold leading-none',
        PHOTO_STYLE[status],
      )}
    >
      {PHOTO_LABELS[status]}
    </Badge>
  );
}
