import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Layers,
  Mail,
  Plus,
  Settings,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  GALLERY_STATUSES,
  GALLERY_STATUS_LABELS,
  type AdminGalleryDetailResponse,
  type DownloadLogDTO,
  type GalleryBrandingConfig,
  type GalleryDTO,
  type GalleryStatus,
  type NotificationDTO,
  type PhotoDTO,
  type PresignUploadResponse,
  type WatermarkConfig,
  type WatermarkPosition,
} from '@shared/types';
import { apiFetch, ApiError, uploadToPresignedUrl } from '@/lib/api';
import { logger } from '@/lib/logger';
import { fileToDataUrl, processImageInWorker } from '@/lib/imageProcessor';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { GalleryStatusBadge, PhotoApprovalBadge } from '@/components/StatusBadge';
import { Lightbox } from '@/components/Lightbox';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { WatermarkPreview } from '@/components/WatermarkPreview';
import { cn } from '@/lib/utils';

type TabKey = 'proofs' | 'selections' | 'edits' | 'activity' | 'settings';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

interface UploadQueueItem {
  id: string;
  filename: string;
  stage: 'watermarking' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface ExportData {
  count: number;
  filenames: string[];
  lightroomList: string;
  lightroomBasenames: string;
  captureOneList: string;
  csv: string;
}

const NEXT_STATUS_ACTION: Partial<
  Record<GalleryStatus, { label: string; next: GalleryStatus }>
> = {
  DRAFT: { label: 'Publish for Proofing', next: 'PROOFING' },
  SELECTION_SUBMITTED: { label: 'Move to Editing', next: 'EDITING' },
  EDITING: { label: 'Send to Client Review', next: 'IN_REVIEW' },
  CHANGES_REQUESTED: { label: 'Send Revised Edits to Review', next: 'IN_REVIEW' },
  APPROVED: { label: 'Mark Delivered & Unlock Downloads', next: 'DELIVERED' },
};

export function AdminGalleryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialTab = (searchParams.get('tab') as TabKey | null) ?? 'proofs';
  const [gallery, setGallery] = useState<GalleryDTO | null>(null);
  const [photos, setPhotos] = useState<PhotoDTO[]>([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [hasMorePhotos, setHasMorePhotos] = useState(false);
  const [loadingMorePhotos, setLoadingMorePhotos] = useState(false);
  const [downloadLogs, setDownloadLogs] = useState<DownloadLogDTO[]>([]);
  const [galleryNotifications, setGalleryNotifications] = useState<NotificationDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>(
    ['proofs', 'selections', 'edits', 'activity', 'settings'].includes(initialTab)
      ? initialTab
      : 'proofs',
  );
  const [onlyFlaggedEdits, setOnlyFlaggedEdits] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get('tab') as TabKey | null;
    if (
      tabParam &&
      ['proofs', 'selections', 'edits', 'activity', 'settings'].includes(tabParam)
    ) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [uploadingProofs, setUploadingProofs] = useState(false);

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxMode, setLightboxMode] = useState<'proofing' | 'admin-review'>('proofing');

  const [exportData, setExportData] = useState<ExportData | null>(null);

  const [settingsForm, setSettingsForm] = useState<{
    title: string;
    clientName: string;
    clientEmail: string;
    password: string;
    maxSelections: number;
    maxRevisionRounds: number;
    downloadPin: string;
    selectionDeadline: string;
    expiresAt: string;
    branding: GalleryBrandingConfig;
    watermarkConfig: WatermarkConfig;
  } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [activeUploadPhotoId, setActiveUploadPhotoId] = useState<string | null>(null);
  const [versionReviewFile, setVersionReviewFile] = useState<File | null>(null);
  const [versionHiresFile, setVersionHiresFile] = useState<File | null>(null);
  const [versionWebFile, setVersionWebFile] = useState<File | null>(null);
  const [stampReviewPreview, setStampReviewPreview] = useState(true);
  const [reuseCleanAsHires, setReuseCleanAsHires] = useState(true);
  const [uploadingVersion, setUploadingVersion] = useState(false);

  const syncSettingsFromGallery = useCallback((g: GalleryDTO) => {
    setSettingsForm({
      title: g.title,
      clientName: g.clientName,
      clientEmail: g.clientEmail ?? '',
      password: '',
      maxSelections: g.maxSelections,
      maxRevisionRounds: g.maxRevisionRounds,
      downloadPin: g.downloadPin ?? '',
      selectionDeadline: g.selectionDeadline ?? '',
      expiresAt: g.expiresAt ?? '',
      branding: g.branding,
      watermarkConfig: g.watermarkConfig,
    });
  }, []);

  const loadGallery = useCallback(async () => {
    if (!id) return;
    try {
      const data = await apiFetch<
        AdminGalleryDetailResponse & { totalPhotos?: number; hasMore?: boolean }
      >(`/api/admin/galleries/${id}?limit=50&offset=0`);
      setGallery(data.gallery);
      setPhotos(data.photos);
      setTotalPhotos(data.totalPhotos ?? data.photos.length);
      setHasMorePhotos(Boolean(data.hasMore));
      setDownloadLogs(data.downloadLogs ?? []);
      setGalleryNotifications(data.notifications ?? []);
      syncSettingsFromGallery(data.gallery);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to load gallery');
    } finally {
      setLoading(false);
    }
  }, [id, navigate, syncSettingsFromGallery]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const loadMorePhotos = useCallback(async () => {
    if (!id || loadingMorePhotos || !hasMorePhotos) return;
    setLoadingMorePhotos(true);
    try {
      const data = await apiFetch<
        AdminGalleryDetailResponse & { totalPhotos?: number; hasMore?: boolean }
      >(`/api/admin/galleries/${id}?limit=50&offset=${photos.length}`);
      setPhotos((prev) => [...prev, ...data.photos]);
      setTotalPhotos(data.totalPhotos ?? photos.length + data.photos.length);
      setHasMorePhotos(Boolean(data.hasMore));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load more photos');
    } finally {
      setLoadingMorePhotos(false);
    }
  }, [id, loadingMorePhotos, hasMorePhotos, photos.length]);

  useEffect(() => {
    if (activeTab !== 'selections' || !id) return;
    void apiFetch<ExportData>(`/api/admin/galleries/${id}/export-selections`)
      .then(setExportData)
      .catch((err) => {
        logger.warn('gallery.export_selections_failed', {
          galleryId: id,
          reason: err instanceof Error ? err.message : String(err),
        });
      });
  }, [activeTab, id, photos]);

  const selectedPhotos = useMemo(() => photos.filter((p) => p.isSelected), [photos]);
  const reviewPhotos = useMemo(
    () => (selectedPhotos.length > 0 ? selectedPhotos : photos),
    [selectedPhotos, photos],
  );

  const getPhotoRequests = useCallback((photo: PhotoDTO) => {
    const openAnnotations = [
      ...photo.annotations.filter((a) => !a.resolved),
      ...photo.versions.flatMap((v) => v.annotations.filter((a) => !a.resolved)),
    ];
    const hasOpenNote =
      photo.isSelected &&
      Boolean(photo.selectionNote?.trim()) &&
      photo.approvalStatus !== 'APPROVED';
    const isFlagged =
      photo.approvalStatus === 'CHANGES_REQUESTED' ||
      openAnnotations.length > 0 ||
      hasOpenNote;
    return { openAnnotations, hasOpenNote, isFlagged };
  }, []);

  const flaggedReviewPhotos = useMemo(
    () => reviewPhotos.filter((p) => getPhotoRequests(p).isFlagged),
    [reviewPhotos, getPhotoRequests],
  );
  const visibleReviewPhotos = useMemo(
    () => (onlyFlaggedEdits ? flaggedReviewPhotos : reviewPhotos),
    [onlyFlaggedEdits, flaggedReviewPhotos, reviewPhotos],
  );

  const handleStatusChange = async (nextStatus: GalleryStatus, forceStatus = false) => {
    if (!gallery) return;
    try {
      const res = await apiFetch<{ gallery: GalleryDTO }>(
        `/api/admin/galleries/${gallery.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus, forceStatus }),
        },
      );
      setGallery((prev) =>
        prev
          ? {
              ...res.gallery,
              photoCount: prev.photoCount,
              selectedCount: prev.selectedCount,
            }
          : res.gallery,
      );
      toast.success(`Gallery moved to ${GALLERY_STATUS_LABELS[nextStatus]}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleGrantExtraRound = async () => {
    if (!gallery) return;
    try {
      const res = await apiFetch<{ gallery: GalleryDTO }>(
        `/api/admin/galleries/${gallery.id}/grant-round`,
        { method: 'POST' },
      );
      setGallery((prev) =>
        prev ? { ...prev, maxRevisionRounds: res.gallery.maxRevisionRounds } : res.gallery,
      );
      syncSettingsFromGallery(res.gallery);
      toast.success(
        `Granted extra revision round (now ${res.gallery.maxRevisionRounds} total)`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not grant round');
    }
  };

  const handleProofFiles = async (files: FileList | File[]) => {
    if (!gallery || uploadingProofs) return;
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      toast.error('Please drop valid image files (JPEG, PNG, WebP).');
      return;
    }

    setUploadingProofs(true);
    const items: UploadQueueItem[] = imageFiles.map((f) => ({
      id: crypto.randomUUID(),
      filename: f.name,
      stage: 'watermarking',
      progress: 10,
    }));
    setQueue(items);

    const registeredPayload: Array<{
      id: string;
      originalFilename: string;
      proofR2Key: string;
      thumbR2Key: string;
      width: number;
      height: number;
      sizeBytes: number;
    }> = [];

    for (let i = 0; i < imageFiles.length; i += 1) {
      const file = imageFiles[i]!;
      const item = items[i]!;

      const updateItem = (patch: Partial<UploadQueueItem>) => {
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, ...patch } : q)),
        );
      };

      try {
        const processed = await processImageInWorker(file, gallery.watermarkConfig, {
          proofMaxEdge: 1800,
          thumbMaxEdge: 640,
          includeThumb: true,
        });

        updateItem({ stage: 'uploading', progress: 35 });

        const [proofPresign, thumbPresign] = await Promise.all([
          apiFetch<PresignUploadResponse>(
            `/api/admin/galleries/${gallery.id}/presign-upload`,
            {
              method: 'POST',
              body: JSON.stringify({
                filename: file.name,
                contentType: 'image/webp',
                kind: 'proof',
                photoId: item.id,
              }),
            },
          ),
          apiFetch<PresignUploadResponse>(
            `/api/admin/galleries/${gallery.id}/presign-upload`,
            {
              method: 'POST',
              body: JSON.stringify({
                filename: file.name,
                contentType: 'image/webp',
                kind: 'thumb',
                photoId: item.id,
              }),
            },
          ),
        ]);

        await Promise.all([
          uploadToPresignedUrl(proofPresign, processed.proofBlob, (pct) => {
            updateItem({ progress: 35 + Math.round(pct * 0.55) });
          }),
          uploadToPresignedUrl(thumbPresign, processed.thumbBlob!),
        ]);

        registeredPayload.push({
          id: item.id,
          originalFilename: file.name,
          proofR2Key: proofPresign.key,
          thumbR2Key: thumbPresign.key,
          width: processed.width,
          height: processed.height,
          sizeBytes: processed.proofBlob.size + (processed.thumbBlob?.size ?? 0),
        });

        updateItem({ stage: 'done', progress: 100 });
      } catch (err) {
        updateItem({
          stage: 'error',
          error: err instanceof Error ? err.message : 'Upload failed',
        });
      }
    }

    if (registeredPayload.length > 0) {
      try {
        await apiFetch(`/api/admin/galleries/${gallery.id}/photos`, {
          method: 'POST',
          body: JSON.stringify({ photos: registeredPayload }),
        });
        toast.success(`Uploaded ${registeredPayload.length} stamped proof(s)`);
        await loadGallery();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to register proofs');
      }
    }

    setUploadingProofs(false);
  };

  const handleSetCover = async (photoId: string) => {
    if (!gallery) return;
    try {
      await apiFetch(`/api/admin/galleries/${gallery.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ coverPhotoId: photoId }),
      });
      setGallery((prev) => (prev ? { ...prev, coverPhotoId: photoId } : prev));
      toast.success('Cover photo updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to set cover');
    }
  };

  const handleDeletePhoto = async (photo: PhotoDTO) => {
    if (!gallery) return;
    if (!window.confirm(`Delete ${photo.originalFilename}?`)) return;
    try {
      await apiFetch(`/api/admin/galleries/${gallery.id}/photos/${photo.id}`, {
        method: 'DELETE',
      });
      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      toast.success('Photo removed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleUploadVersion = async (photo: PhotoDTO) => {
    if (!gallery || !versionReviewFile) return;
    setUploadingVersion(true);
    const nextVersionNumber =
      photo.versions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;

    try {
      let reviewBlob: Blob = versionReviewFile;
      let reviewContentType = versionReviewFile.type || 'image/jpeg';

      if (stampReviewPreview) {
        const processed = await processImageInWorker(
          versionReviewFile,
          gallery.watermarkConfig,
          {
            proofMaxEdge: 1800,
            thumbMaxEdge: 640,
            includeThumb: false,
          },
        );
        reviewBlob = processed.proofBlob;
        reviewContentType = 'image/webp';
      }

      const reviewPresign = await apiFetch<PresignUploadResponse>(
        `/api/admin/galleries/${gallery.id}/presign-upload`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename: versionReviewFile.name,
            contentType: reviewContentType,
            kind: 'review',
            photoId: photo.id,
            versionNumber: nextVersionNumber,
          }),
        },
      );
      await uploadToPresignedUrl(reviewPresign, reviewBlob);

      let finalHiresR2Key: string | null = null;
      const hiresSource =
        versionHiresFile ?? (stampReviewPreview && reuseCleanAsHires ? versionReviewFile : null);

      if (hiresSource) {
        const hiresPresign = await apiFetch<PresignUploadResponse>(
          `/api/admin/galleries/${gallery.id}/presign-upload`,
          {
            method: 'POST',
            body: JSON.stringify({
              filename: hiresSource.name,
              contentType: hiresSource.type || 'application/octet-stream',
              kind: 'final-hires',
              photoId: photo.id,
              versionNumber: nextVersionNumber,
            }),
          },
        );
        await uploadToPresignedUrl(hiresPresign, hiresSource);
        finalHiresR2Key = hiresPresign.key;
      }

      let finalWebR2Key: string | null = null;
      if (versionWebFile) {
        const webPresign = await apiFetch<PresignUploadResponse>(
          `/api/admin/galleries/${gallery.id}/presign-upload`,
          {
            method: 'POST',
            body: JSON.stringify({
              filename: versionWebFile.name,
              contentType: versionWebFile.type || 'image/webp',
              kind: 'final-web',
              photoId: photo.id,
              versionNumber: nextVersionNumber,
            }),
          },
        );
        await uploadToPresignedUrl(webPresign, versionWebFile);
        finalWebR2Key = webPresign.key;
      }

      let totalVersionBytes = reviewBlob.size;
      if (hiresSource) totalVersionBytes += hiresSource.size;
      if (versionWebFile) totalVersionBytes += versionWebFile.size;

      await apiFetch(`/api/admin/galleries/${gallery.id}/photos/${photo.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          versionNumber: nextVersionNumber,
          reviewR2Key: reviewPresign.key,
          finalHiresR2Key,
          finalWebR2Key,
          sizeBytes: totalVersionBytes,
        }),
      });

      toast.success(`Uploaded v${nextVersionNumber} for ${photo.originalFilename}`);
      setActiveUploadPhotoId(null);
      setVersionReviewFile(null);
      setVersionHiresFile(null);
      setVersionWebFile(null);
      await loadGallery();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Version upload failed');
    } finally {
      setUploadingVersion(false);
    }
  };

  const handleToggleResolveAnnotation = async (annotationId: string, resolved: boolean) => {
    if (!gallery) return;
    try {
      await apiFetch(`/api/admin/galleries/${gallery.id}/annotations/${annotationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      });
      setPhotos((prev) =>
        prev.map((p) => ({
          ...p,
          annotations: p.annotations.map((a) =>
            a.id === annotationId ? { ...a, resolved } : a,
          ),
          versions: p.versions.map((v) => ({
            ...v,
            annotations: v.annotations.map((a) =>
              a.id === annotationId ? { ...a, resolved } : a,
            ),
          })),
        })),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update annotation');
    }
  };

  const handleLogoUpload = async (file: File) => {
    if (!gallery || !settingsForm) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const presign = await apiFetch<PresignUploadResponse>(
        `/api/admin/galleries/${gallery.id}/presign-upload`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type || 'image/png',
            kind: 'logo',
          }),
        },
      );
      await uploadToPresignedUrl(presign, file);
      setSettingsForm({
        ...settingsForm,
        watermarkConfig: {
          ...settingsForm.watermarkConfig,
          mode: 'logo',
          logoR2Key: presign.key,
          logoDataUrl: dataUrl,
        },
      });
      toast.success('Watermark logo uploaded (save settings to persist)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Logo upload failed');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!gallery || !settingsForm) return;
    setSavingSettings(true);
    try {
      const wmToPersist: WatermarkConfig = {
        ...settingsForm.watermarkConfig,
        logoDataUrl: settingsForm.watermarkConfig.logoR2Key
          ? null
          : settingsForm.watermarkConfig.logoDataUrl,
      };
      const res = await apiFetch<{ gallery: GalleryDTO }>(
        `/api/admin/galleries/${gallery.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: settingsForm.title,
            clientName: settingsForm.clientName,
            clientEmail: settingsForm.clientEmail.trim() || null,
            password: settingsForm.password || undefined,
            maxSelections: settingsForm.maxSelections,
            maxRevisionRounds: settingsForm.maxRevisionRounds,
            downloadPin: settingsForm.downloadPin.trim() || null,
            selectionDeadline: settingsForm.selectionDeadline || null,
            expiresAt: settingsForm.expiresAt || null,
            branding: settingsForm.branding,
            watermarkConfig: wmToPersist,
          }),
        },
      );
      setGallery((prev) =>
        prev
          ? {
              ...res.gallery,
              photoCount: prev.photoCount,
              selectedCount: prev.selectedCount,
            }
          : res.gallery,
      );
      syncSettingsFromGallery(res.gallery);
      toast.success('Gallery settings saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendReminder = async () => {
    if (!gallery) return;
    try {
      const res = await apiFetch<{
        emailSent: boolean;
        emailNote: string | null;
        webhookDispatched: boolean;
      }>(`/api/admin/galleries/${gallery.id}/send-reminder`, { method: 'POST' });
      if (res.emailSent) {
        toast.success('Reminder email sent to client');
      } else if (res.webhookDispatched) {
        toast.success(`Webhook dispatched (${res.emailNote ?? 'email skipped'})`);
      } else {
        toast.info(res.emailNote ?? 'Configure RESEND_API_KEY or client email to send emails.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reminder failed');
    }
  };

  const handleArchivePreviews = async () => {
    if (!gallery) return;
    if (
      !window.confirm(
        'Purge full-size proofs of unselected photos from storage? Selected finals and thumbnails stay intact.',
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ purgedCount: number; archivedAt: string }>(
        `/api/admin/galleries/${gallery.id}/archive-previews`,
        { method: 'POST' },
      );
      setGallery((prev) => (prev ? { ...prev, archivedAt: res.archivedAt } : prev));
      toast.success(`Archived gallery and purged ${res.purgedCount} unselected proof(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Archive failed');
    }
  };

  if (loading || !gallery) {
    return (
      <div className="min-h-screen bg-background p-8 text-sm text-muted-foreground">
        Loading gallery workspace…
      </div>
    );
  }

  const currentIdx = GALLERY_STATUSES.indexOf(gallery.status);
  const nextAction = NEXT_STATUS_ACTION[gallery.status];
  const lightboxPhotos = lightboxMode === 'proofing' ? photos : reviewPhotos;

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 min-h-[64px] border-b bg-card/95 py-2 backdrop-blur sm:h-[72px] sm:py-0">
        <div className="sf-container flex h-full flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin">
                <ArrowLeft className="size-4" /> Galleries
              </Link>
            </Button>
            <span className="font-mono text-xs text-muted-foreground">/g/{gallery.slug}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            <NotificationBell />
            <Button asChild size="sm" variant="outline">
              <Link to="/admin/settings">
                <Settings className="size-3.5" /> Settings
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `${window.location.origin}/g/${gallery.slug}`,
                );
                toast.success('Copied client portal URL');
              }}
            >
              <Copy className="size-3.5" /> Copy Client Link
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`/g/${gallery.slug}`} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" /> Client View
              </a>
            </Button>
          </div>
        </div>
      </header>

      <main className="sf-container flex w-full flex-1 flex-col gap-6 py-8 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
              {gallery.clientName}
            </span>
            <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]">
              {gallery.title}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <GalleryStatusBadge status={gallery.status} />
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {selectedPhotos.length}/{gallery.maxSelections} selected · Round{' '}
              {gallery.currentRevisionRound}/{gallery.maxRevisionRounds} ·{' '}
              {formatBytes(gallery.storageBytes ?? 0)}
            </span>
          </div>
        </div>

        <Card className="rounded-[14px] sf-card-shadow">
          <CardContent className="space-y-4 pt-5">
            <div className="flex flex-wrap gap-2">
              {GALLERY_STATUSES.map((st, idx) => (
                <Badge
                  key={st}
                  variant={idx === currentIdx ? 'default' : idx < currentIdx ? 'secondary' : 'outline'}
                  className="font-mono text-[11px] uppercase tracking-wider"
                >
                  {GALLERY_STATUS_LABELS[st]}
                </Badge>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {nextAction ? (
                  <Button size="sm" onClick={() => handleStatusChange(nextAction.next)}>
                    {nextAction.label}
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={handleGrantExtraRound}>
                  <Plus className="size-3.5" /> Grant +1 Revision Round
                </Button>
                <Button size="sm" variant="outline" onClick={handleSendReminder}>
                  <Mail className="size-3.5" /> Send Reminder
                </Button>
                {gallery.status === 'APPROVED' || gallery.status === 'DELIVERED' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={Boolean(gallery.archivedAt)}
                    onClick={handleArchivePreviews}
                  >
                    <Archive className="size-3.5" />{' '}
                    {gallery.archivedAt ? 'Archived' : 'Purge Unselected Proofs'}
                  </Button>
                ) : null}
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <span className="font-mono text-xs text-muted-foreground">
                  Override Stage:
                </span>
                <Select
                  value={gallery.status}
                  onValueChange={(v) => handleStatusChange(v as GalleryStatus, true)}
                >
                  <SelectTrigger className="h-8 w-full sm:w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GALLERY_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {GALLERY_STATUS_LABELS[st]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabKey)}>
          <TabsList className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="proofs">Proofs & Upload ({photos.length})</TabsTrigger>
            <TabsTrigger value="selections">
              Selections & Export ({selectedPhotos.length})
            </TabsTrigger>
            <TabsTrigger value="edits">
              Edits & Versions ({reviewPhotos.length})
              {flaggedReviewPhotos.length > 0 ? ` · ! ${flaggedReviewPhotos.length}` : ''}
            </TabsTrigger>
            <TabsTrigger value="activity">
              Activity & Downloads ({downloadLogs.length})
            </TabsTrigger>
            <TabsTrigger value="settings">Settings & Watermark</TabsTrigger>
          </TabsList>

          <TabsContent value="proofs" className="mt-5 space-y-5">
            <div
              className={cn(
                'sf-bento-dot-bg flex cursor-pointer flex-col items-center gap-3 rounded-[24px] border-2 border-dashed p-6 text-center transition-all duration-200 hover:border-foreground/50 sm:p-10',
                dragActive
                  ? 'scale-[1.01] border-foreground bg-secondary shadow-md'
                  : 'border-border bg-secondary/50',
              )}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                void handleProofFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="size-7 text-muted-foreground" strokeWidth={1.5} />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  Drop RAW exports / JPEGs to stamp & upload proofs
                </p>
                <p className="text-xs text-muted-foreground">
                  Thumbnails and watermarked WebP proofs are generated inside your browser Web Worker and uploaded directly to storage.
                </p>
              </div>
              <Button size="sm" variant="outline" disabled={uploadingProofs}>
                <Upload className="size-3.5" /> Select Photos
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) void handleProofFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {queue.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    Upload Queue
                  </span>
                </CardHeader>
                <CardContent className="space-y-3">
                  {queue.map((item) => (
                    <div key={item.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono">{item.filename}</span>
                        <span className="font-mono text-muted-foreground">
                          {item.stage === 'error'
                            ? item.error
                            : `${item.stage} · ${item.progress}%`}
                        </span>
                      </div>
                      <Progress value={item.progress} className="h-1.5" />
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {photos.map((photo, idx) => {
                const { isFlagged, openAnnotations } = getPhotoRequests(photo);
                return (
                  <Card
                    key={photo.id}
                    style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
                    className="sf-fade-up overflow-hidden rounded-[14px] py-0 gap-0 sf-card-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-0.5"
                  >
                    <div
                      className="group relative aspect-[4/3] cursor-pointer overflow-hidden bg-muted"
                      onClick={() => {
                        setLightboxMode('proofing');
                        setLightboxIndex(idx);
                      }}
                    >
                      <img
                        src={photo.thumbUrl}
                        alt={photo.originalFilename}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        loading="lazy"
                      />
                      {photo.isSelected ? (
                        <Badge className="sf-pop-in absolute left-2 top-2 font-mono text-[10px] uppercase">
                          Selected
                        </Badge>
                      ) : null}
                      {gallery.coverPhotoId === photo.id ? (
                        <Badge
                          variant="secondary"
                          className="absolute right-2 top-2 font-mono text-[10px] uppercase"
                        >
                          Cover
                        </Badge>
                      ) : null}
                      {isFlagged ? (
                        <span
                          className="sf-pulse-ring absolute bottom-2 right-2 inline-flex size-7 items-center justify-center rounded-full border-2 border-white bg-red-600 font-mono text-sm font-bold text-white shadow"
                          title={`Client request: ${openAnnotations.length} open markup(s)`}
                        >
                          !
                        </span>
                      ) : null}
                    </div>
                    <CardContent className="space-y-2 p-3">
                      <div
                        className="truncate font-mono text-xs"
                        title={photo.originalFilename}
                      >
                        {photo.originalFilename}
                      </div>
                      <div className="flex items-center justify-between">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => handleSetCover(photo.id)}
                          disabled={gallery.coverPhotoId === photo.id}
                        >
                          <Star className="size-3.5" />{' '}
                          {gallery.coverPhotoId === photo.id ? 'Cover' : 'Set Cover'}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => handleDeletePhoto(photo)}
                          aria-label={`Delete ${photo.originalFilename}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
            {hasMorePhotos && (
              <div className="mt-6 flex justify-center">
                <Button
                  variant="outline"
                  onClick={() => void loadMorePhotos()}
                  disabled={loadingMorePhotos}
                >
                  {loadingMorePhotos
                    ? 'Loading more photos...'
                    : `Load more photos (${photos.length} of ${totalPhotos})`}
                </Button>
              </div>
            )}
          </TabsContent>

          <TabsContent value="selections" className="mt-5">
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    Lightroom & Capture One Export
                  </span>
                  <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                    {selectedPhotos.length} Selected Photo
                    {selectedPhotos.length === 1 ? '' : 's'}
                  </CardTitle>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!exportData || exportData.count === 0}
                    onClick={async () => {
                      if (!exportData) return;
                      await navigator.clipboard.writeText(exportData.lightroomList);
                      toast.success('Copied Lightroom filename list');
                    }}
                  >
                    <Copy className="size-3.5" /> Copy Lightroom List
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!exportData || exportData.count === 0}
                    onClick={async () => {
                      if (!exportData) return;
                      await navigator.clipboard.writeText(exportData.lightroomBasenames);
                      toast.success('Copied basenames (no extensions)');
                    }}
                  >
                    <Copy className="size-3.5" /> Copy Basenames
                  </Button>
                  <Button asChild size="sm">
                    <a
                      href={`/api/admin/galleries/${gallery.id}/export-selections?format=csv`}
                      download
                    >
                      <Download className="size-3.5" /> Export CSV
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <a
                      href={`/api/admin/galleries/${gallery.id}/export-selections?format=txt`}
                      download
                    >
                      <Download className="size-3.5" /> Export .TXT
                    </a>
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {exportData && exportData.count > 0 ? (
                  <>
                    <div className="space-y-1.5">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Lightroom Library Filter (Comma-Separated)
                      </span>
                      <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded-md border bg-muted p-4 font-mono text-xs">
                        {exportData.lightroomList}
                      </pre>
                    </div>

                    <div className="space-y-2">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Per-Photo Selection Notes & Markups
                      </span>
                      <div className="divide-y rounded-md border">
                        {selectedPhotos.map((photo) => {
                          const reviewIdx = reviewPhotos.findIndex((p) => p.id === photo.id);
                          const { isFlagged } = getPhotoRequests(photo);
                          return (
                            <div
                              key={photo.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                            >
                              <div className="flex items-center gap-2 font-mono text-xs">
                                {isFlagged ? (
                                  <Badge
                                    variant="destructive"
                                    className="size-5 justify-center rounded-full p-0 font-mono text-xs"
                                    title="Client added requests on this photo"
                                  >
                                    !
                                  </Badge>
                                ) : null}
                                <span>{photo.originalFilename}</span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-xs text-muted-foreground">
                                  {photo.selectionNote || 'No note'}
                                  {photo.annotations.length > 0
                                    ? ` · ${photo.annotations.length} area markup(s)`
                                    : ''}
                                </span>
                                {photo.annotations.length > 0 && reviewIdx >= 0 ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setLightboxMode('admin-review');
                                      setLightboxIndex(reviewIdx);
                                    }}
                                  >
                                    View Markups
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No photos selected by the client yet.
                  </p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="edits" className="mt-5 space-y-4">
            {reviewPhotos.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={!onlyFlaggedEdits ? 'default' : 'outline'}
                  onClick={() => setOnlyFlaggedEdits(false)}
                >
                  All ({reviewPhotos.length})
                </Button>
                <Button
                  size="sm"
                  variant={onlyFlaggedEdits ? 'default' : 'outline'}
                  onClick={() => setOnlyFlaggedEdits(true)}
                >
                  ! Flagged Requests ({flaggedReviewPhotos.length})
                </Button>
              </div>
            ) : null}

            {visibleReviewPhotos.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-sm text-muted-foreground">
                  {onlyFlaggedEdits
                    ? 'No photos currently flagged with open client requests.'
                    : 'Upload proofs first before attaching edited versions.'}
                </CardContent>
              </Card>
            ) : (
              visibleReviewPhotos.map((photo) => {
                const fullIdx = reviewPhotos.findIndex((p) => p.id === photo.id);
                const latest = photo.versions[photo.versions.length - 1];
                const { openAnnotations, isFlagged } = getPhotoRequests(photo);
                const totalAnnotations =
                  photo.annotations.length +
                  photo.versions.reduce((sum, v) => sum + v.annotations.length, 0);
                const isUploadingThis = activeUploadPhotoId === photo.id;

                return (
                  <Card key={photo.id}>
                    <CardContent className="grid grid-cols-1 gap-5 pt-6 md:grid-cols-[200px_1fr]">
                      <div
                        className="relative aspect-[4/3] cursor-pointer overflow-hidden rounded-md border bg-muted"
                        onClick={() => {
                          setLightboxMode('admin-review');
                          setLightboxIndex(fullIdx);
                        }}
                      >
                        <img
                          src={latest?.reviewUrl || photo.thumbUrl}
                          alt={photo.originalFilename}
                          className="h-full w-full object-cover"
                        />
                        {isFlagged ? (
                          <span
                            className="sf-pulse-ring absolute bottom-2 right-2 inline-flex size-7 items-center justify-center rounded-full border-2 border-white bg-red-600 font-mono text-sm font-bold text-white shadow"
                            title="Submitted client request requires editor attention"
                          >
                            !
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-mono text-sm font-medium">
                              {isFlagged ? '! ' : ''}
                              {photo.originalFilename}
                            </div>
                            {photo.selectionNote ? (
                              <p className="text-xs text-muted-foreground">
                                Client note: “{photo.selectionNote}”
                              </p>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-2">
                            <PhotoApprovalBadge status={photo.approvalStatus} />
                            <span className="font-mono text-xs text-muted-foreground">
                              {photo.versions.length} version(s) · {openAnnotations.length}/
                              {totalAnnotations} open pins
                            </span>
                          </div>
                        </div>

                        {openAnnotations.length > 0 ? (
                          <Alert variant="destructive">
                            <AlertDescription className="space-y-1">
                              {openAnnotations.map((ann, aIdx) => (
                                <div key={ann.id} className="text-xs">
                                  <strong>! #{aIdx + 1}:</strong> {ann.comment}
                                </div>
                              ))}
                            </AlertDescription>
                          </Alert>
                        ) : null}

                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setLightboxMode('admin-review');
                              setLightboxIndex(fullIdx);
                            }}
                          >
                            <Layers className="size-3.5" /> Inspect Pins & Versions
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => {
                              setActiveUploadPhotoId(isUploadingThis ? null : photo.id);
                              setVersionReviewFile(null);
                              setVersionHiresFile(null);
                              setVersionWebFile(null);
                            }}
                          >
                            <Upload className="size-3.5" /> Upload v{photo.versions.length + 1}
                          </Button>
                        </div>

                        {latest ? (
                          <div className="font-mono text-xs text-muted-foreground">
                            Latest: v{latest.versionNumber} · High-Res:{' '}
                            {latest.hasFinalHires ? 'Attached' : 'Missing'} · Web-Size:{' '}
                            {latest.hasFinalWeb ? 'Attached' : 'Missing'}
                          </div>
                        ) : null}

                        {isUploadingThis ? (
                          <div className="space-y-3 rounded-md border bg-muted/40 p-4">
                            <div className="space-y-1.5">
                              <Label>1. Edited Image (Review Source) *</Label>
                              <Input
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                  setVersionReviewFile(e.target.files?.[0] ?? null)
                                }
                              />
                            </div>

                            <label className="flex items-center gap-2 text-xs">
                              <Checkbox
                                checked={stampReviewPreview}
                                onCheckedChange={(c) => setStampReviewPreview(Boolean(c))}
                              />
                              Stamp watermarked WebP review preview automatically in browser
                            </label>

                            {stampReviewPreview ? (
                              <label className="flex items-center gap-2 text-xs">
                                <Checkbox
                                  checked={reuseCleanAsHires}
                                  onCheckedChange={(c) => setReuseCleanAsHires(Boolean(c))}
                                />
                                Also upload this clean edited file as the High-Res Final asset
                              </label>
                            ) : null}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <Label>2. Clean High-Res Final (optional override)</Label>
                                <Input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) =>
                                    setVersionHiresFile(e.target.files?.[0] ?? null)
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label>3. Clean Web-Size Final (optional)</Label>
                                <Input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) =>
                                    setVersionWebFile(e.target.files?.[0] ?? null)
                                  }
                                />
                              </div>
                            </div>

                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                disabled={!versionReviewFile || uploadingVersion}
                                onClick={() => handleUploadVersion(photo)}
                              >
                                <Check className="size-3.5" />{' '}
                                {uploadingVersion
                                  ? 'Uploading…'
                                  : `Upload v${photo.versions.length + 1}`}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setActiveUploadPhotoId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </TabsContent>

          <TabsContent value="activity" className="mt-5 space-y-6">
            <Card className="rounded-[14px] sf-card-shadow">
              <CardHeader>
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Delivery Proof & Audit Trail
                </span>
                <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                  Client Download Log ({downloadLogs.length})
                </CardTitle>
                <CardDescription>
                  Every individual high-res, web-size, and bulk ZIP download is recorded automatically.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {downloadLogs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No downloads recorded yet.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Asset / Archive</TableHead>
                        <TableHead>Variant</TableHead>
                        <TableHead>Device / Client</TableHead>
                        <TableHead className="text-right">Downloaded At</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {downloadLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="font-mono text-xs">{log.filename}</TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="font-mono text-[11px] uppercase">
                              {log.variant}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                            {log.userAgent || 'Browser'}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-[14px] sf-card-shadow">
              <CardHeader>
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Submission History
                </span>
                <CardTitle className="text-xl font-semibold tracking-[-0.02em]">
                  Gallery Activity Timeline ({galleryNotifications.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                {galleryNotifications.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No client submissions yet.</p>
                ) : (
                  <div className="divide-y rounded-md border">
                    {galleryNotifications.map((n) => (
                      <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <div className="space-y-0.5">
                          <div className="text-sm font-medium">{n.title}</div>
                          <div className="text-xs text-muted-foreground">{n.message}</div>
                        </div>
                        <span className="font-mono text-xs text-muted-foreground">
                          {new Date(n.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="settings" className="mt-5">
            {settingsForm ? (
              <form
                className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]"
                onSubmit={handleSaveSettings}
              >
                <Card>
                  <CardHeader>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Gallery Configuration
                    </span>
                    <CardDescription>
                      Update access password, selection limits, and delivery PIN.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="st-title">Shoot Title</Label>
                        <Input
                          id="st-title"
                          required
                          value={settingsForm.title}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, title: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="st-client">Client Name</Label>
                        <Input
                          id="st-client"
                          required
                          value={settingsForm.clientName}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, clientName: e.target.value })
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="st-email">Client Email (for reminder emails)</Label>
                      <Input
                        id="st-email"
                        type="email"
                        placeholder="client@example.com"
                        value={settingsForm.clientEmail}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, clientEmail: e.target.value })
                        }
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="st-pass">Reset Gallery Password (optional)</Label>
                        <Input
                          id="st-pass"
                          minLength={4}
                          placeholder="Leave blank to keep current"
                          value={settingsForm.password}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, password: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="st-pin">4-Digit Download PIN</Label>
                        <Input
                          id="st-pin"
                          pattern="\d{4}"
                          maxLength={4}
                          placeholder="No PIN required if blank"
                          value={settingsForm.downloadPin}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              downloadPin: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="st-sel">Selection Cap</Label>
                        <Input
                          id="st-sel"
                          type="number"
                          min={1}
                          max={5000}
                          value={settingsForm.maxSelections}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              maxSelections: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="st-rev">Max Revision Rounds</Label>
                        <Input
                          id="st-rev"
                          type="number"
                          min={0}
                          max={20}
                          value={settingsForm.maxRevisionRounds}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              maxRevisionRounds: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="st-deadline">Selection Deadline</Label>
                        <Input
                          id="st-deadline"
                          type="date"
                          value={settingsForm.selectionDeadline}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              selectionDeadline: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="st-expires">Link Expiration</Label>
                        <Input
                          id="st-expires"
                          type="date"
                          value={settingsForm.expiresAt}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              expiresAt: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-3 rounded-[10px] border bg-secondary/40 p-4">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Branded Client Splash Cover
                      </span>
                      <div className="space-y-2">
                        <Label htmlFor="st-studio">Studio Display Name</Label>
                        <Input
                          id="st-studio"
                          value={settingsForm.branding.studioName}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              branding: {
                                ...settingsForm.branding,
                                studioName: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="st-welcome">Welcome Note</Label>
                        <Textarea
                          id="st-welcome"
                          value={settingsForm.branding.welcomeNote}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              branding: {
                                ...settingsForm.branding,
                                welcomeNote: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={settingsForm.branding.showSplashCover}
                          onCheckedChange={(c) =>
                            setSettingsForm({
                              ...settingsForm,
                              branding: {
                                ...settingsForm.branding,
                                showSplashCover: Boolean(c),
                              },
                            })
                          }
                        />
                        Show full-bleed Splash Cover hero above client gallery
                      </label>
                    </div>

                    <Button type="submit" disabled={savingSettings}>
                      {savingSettings ? 'Saving…' : 'Save Settings'}
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Watermark Configuration
                    </span>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <WatermarkPreview config={settingsForm.watermarkConfig} />

                    <div className="space-y-2">
                      <Label>Watermark Mode</Label>
                      <Select
                        value={settingsForm.watermarkConfig.mode}
                        onValueChange={(v) =>
                          setSettingsForm({
                            ...settingsForm,
                            watermarkConfig: {
                              ...settingsForm.watermarkConfig,
                              mode: v as 'text' | 'logo',
                            },
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text">Text Stamp</SelectItem>
                          <SelectItem value="logo">Uploaded PNG Logo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {settingsForm.watermarkConfig.mode === 'text' ? (
                      <div className="space-y-2">
                        <Label>Stamp Text</Label>
                        <Input
                          value={settingsForm.watermarkConfig.text}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              watermarkConfig: {
                                ...settingsForm.watermarkConfig,
                                text: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Label>Upload PNG Logo Stamp</Label>
                        <Input
                          type="file"
                          accept="image/png,image/webp,image/svg+xml"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleLogoUpload(file);
                          }}
                        />
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label>Placement</Label>
                      <Select
                        value={settingsForm.watermarkConfig.position}
                        onValueChange={(v) =>
                          setSettingsForm({
                            ...settingsForm,
                            watermarkConfig: {
                              ...settingsForm.watermarkConfig,
                              position: v as WatermarkPosition,
                            },
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="diagonal-tile">Diagonal Tile</SelectItem>
                          <SelectItem value="center">Center</SelectItem>
                          <SelectItem value="bottom-right">Bottom Right</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>
                        Opacity ({Math.round(settingsForm.watermarkConfig.opacity * 100)}%)
                      </Label>
                      <Slider
                        min={0.1}
                        max={0.95}
                        step={0.05}
                        value={[settingsForm.watermarkConfig.opacity]}
                        onValueChange={(vals) =>
                          setSettingsForm({
                            ...settingsForm,
                            watermarkConfig: {
                              ...settingsForm.watermarkConfig,
                              opacity: vals[0] ?? 0.35,
                            },
                          })
                        }
                      />
                    </div>
                  </CardContent>
                </Card>
              </form>
            ) : null}
          </TabsContent>
        </Tabs>
      </main>

      {lightboxIndex !== null && lightboxPhotos[lightboxIndex] ? (
        <Lightbox
          photos={lightboxPhotos}
          activeIndex={lightboxIndex}
          mode={lightboxMode}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
          onToggleResolveAnnotation={handleToggleResolveAnnotation}
        />
      ) : null}
    </div>
  );
}
