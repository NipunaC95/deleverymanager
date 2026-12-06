import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Layers,
  Plus,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  GALLERY_STATUSES,
  GALLERY_STATUS_LABELS,
  type AdminGalleryDetailResponse,
  type GalleryDTO,
  type GalleryStatus,
  type PhotoDTO,
  type PresignUploadResponse,
  type WatermarkConfig,
  type WatermarkPosition,
} from '@shared/types';
import { apiFetch, ApiError, uploadToPresignedUrl } from '@/lib/api';
import { fileToDataUrl, processImageInWorker } from '@/lib/imageProcessor';
import { Button } from '@/components/Button';
import { GalleryStatusBadge, PhotoApprovalBadge } from '@/components/StatusBadge';
import { Lightbox } from '@/components/Lightbox';
import { NotificationBell } from '@/components/NotificationBell';
import { WatermarkPreview } from '@/components/WatermarkPreview';
import { useToast } from '@/components/Toast';
import formStyles from '@/components/FormField.module.scss';
import styles from './AdminGalleryDetailPage.module.scss';

type TabKey = 'proofs' | 'selections' | 'edits' | 'settings';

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
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialTab = (searchParams.get('tab') as TabKey | null) ?? 'proofs';
  const [gallery, setGallery] = useState<GalleryDTO | null>(null);
  const [photos, setPhotos] = useState<PhotoDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>(
    ['proofs', 'selections', 'edits', 'settings'].includes(initialTab)
      ? initialTab
      : 'proofs',
  );
  const [onlyFlaggedEdits, setOnlyFlaggedEdits] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get('tab') as TabKey | null;
    if (tabParam && ['proofs', 'selections', 'edits', 'settings'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [uploadingProofs, setUploadingProofs] = useState(false);

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxMode, setLightboxMode] = useState<'proofing' | 'admin-review'>('proofing');

  const [exportData, setExportData] = useState<ExportData | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<{
    title: string;
    clientName: string;
    password: string;
    maxSelections: number;
    maxRevisionRounds: number;
    downloadPin: string;
    selectionDeadline: string;
    expiresAt: string;
    watermarkConfig: WatermarkConfig;
  } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Version upload per photo state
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
      password: '',
      maxSelections: g.maxSelections,
      maxRevisionRounds: g.maxRevisionRounds,
      downloadPin: g.downloadPin ?? '',
      selectionDeadline: g.selectionDeadline ?? '',
      expiresAt: g.expiresAt ?? '',
      watermarkConfig: g.watermarkConfig,
    });
  }, []);

  const loadGallery = useCallback(async () => {
    if (!id) return;
    try {
      const data = await apiFetch<AdminGalleryDetailResponse>(`/api/admin/galleries/${id}`);
      setGallery(data.gallery);
      setPhotos(data.photos);
      syncSettingsFromGallery(data.gallery);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      showToast(err instanceof Error ? err.message : 'Failed to load gallery', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, navigate, showToast, syncSettingsFromGallery]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  useEffect(() => {
    if (activeTab !== 'selections' || !id) return;
    void apiFetch<ExportData>(`/api/admin/galleries/${id}/export-selections`)
      .then(setExportData)
      .catch(() => {});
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
      showToast(`Gallery moved to ${GALLERY_STATUS_LABELS[nextStatus]}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Status update failed', 'error');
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
      showToast(
        `Granted extra revision round (now ${res.gallery.maxRevisionRounds} total)`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not grant round', 'error');
    }
  };

  const handleProofFiles = async (files: FileList | File[]) => {
    if (!gallery || uploadingProofs) return;
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      showToast('Please drop valid image files (JPEG, PNG, WebP).', 'error');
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
        showToast(`Uploaded ${registeredPayload.length} stamped proof(s)`, 'success');
        await loadGallery();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to register proofs', 'error');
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
      showToast('Cover photo updated', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to set cover', 'error');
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
      showToast('Photo removed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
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

      await apiFetch(`/api/admin/galleries/${gallery.id}/photos/${photo.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          versionNumber: nextVersionNumber,
          reviewR2Key: reviewPresign.key,
          finalHiresR2Key,
          finalWebR2Key,
        }),
      });

      showToast(`Uploaded v${nextVersionNumber} for ${photo.originalFilename}`, 'success');
      setActiveUploadPhotoId(null);
      setVersionReviewFile(null);
      setVersionHiresFile(null);
      setVersionWebFile(null);
      await loadGallery();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Version upload failed', 'error');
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
      showToast(err instanceof Error ? err.message : 'Failed to update annotation', 'error');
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
      showToast('Watermark logo uploaded (save settings to persist)', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Logo upload failed', 'error');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!gallery || !settingsForm) return;
    setSavingSettings(true);
    try {
      const wmToPersist: WatermarkConfig = {
        ...settingsForm.watermarkConfig,
        // Don't bloat D1 JSON if stored in R2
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
            password: settingsForm.password || undefined,
            maxSelections: settingsForm.maxSelections,
            maxRevisionRounds: settingsForm.maxRevisionRounds,
            downloadPin: settingsForm.downloadPin.trim() || null,
            selectionDeadline: settingsForm.selectionDeadline || null,
            expiresAt: settingsForm.expiresAt || null,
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
      showToast('Gallery settings saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading || !gallery) {
    return (
      <div className={styles.shell}>
        <main className={styles.main}>
          <p className="muted">Loading gallery workspace…</p>
        </main>
      </div>
    );
  }

  const currentIdx = GALLERY_STATUSES.indexOf(gallery.status);
  const nextAction = NEXT_STATUS_ACTION[gallery.status];
  const lightboxPhotos = lightboxMode === 'proofing' ? photos : reviewPhotos;

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Link to="/admin">
              <Button variant="ghost" size="sm">
                <ArrowLeft size={15} /> Galleries
              </Button>
            </Link>
            <span className="mono muted">/g/{gallery.slug}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <NotificationBell />
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(`${window.location.origin}/g/${gallery.slug}`);
                showToast('Copied client portal URL', 'success');
              }}
            >
              <Copy size={13} /> Copy Client Link
            </Button>
            <a href={`/g/${gallery.slug}`} target="_blank" rel="noreferrer">
              <Button size="sm" variant="secondary">
                <ExternalLink size={13} /> Client View
              </Button>
            </a>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.heroRow}>
          <div>
            <span className="eyebrow">{gallery.clientName}</span>
            <h1 className="display-title">{gallery.title}</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <GalleryStatusBadge status={gallery.status} />
            <span className="mono muted">
              {selectedPhotos.length}/{gallery.maxSelections} selected · Round{' '}
              {gallery.currentRevisionRound}/{gallery.maxRevisionRounds}
            </span>
          </div>
        </div>

        <section className={styles.stepperCard} aria-label="Workflow state machine">
          <div className={styles.stepperTrack}>
            {GALLERY_STATUSES.map((st, idx) => (
              <span
                key={st}
                className={`${styles.stepChip} ${
                  idx < currentIdx
                    ? styles.stepChipDone
                    : idx === currentIdx
                      ? styles.stepChipCurrent
                      : ''
                }`}
              >
                {GALLERY_STATUS_LABELS[st]}
              </span>
            ))}
          </div>

          <div className={styles.workflowBar}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {nextAction ? (
                <Button size="sm" onClick={() => handleStatusChange(nextAction.next)}>
                  {nextAction.label}
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={handleGrantExtraRound}>
                <Plus size={14} /> Grant +1 Revision Round
              </Button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <label htmlFor="manual-status" className="mono muted" style={{ fontSize: '0.75rem' }}>
                Override Stage:
              </label>
              <select
                id="manual-status"
                className={formStyles.select}
                style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                value={gallery.status}
                onChange={(e) => handleStatusChange(e.target.value as GalleryStatus, true)}
              >
                {GALLERY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {GALLERY_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <nav className={styles.tabs} aria-label="Gallery workspace sections">
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'proofs' ? styles.tabBtnActive : ''}`}
            onClick={() => setActiveTab('proofs')}
          >
            Proofs & Upload ({photos.length})
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'selections' ? styles.tabBtnActive : ''}`}
            onClick={() => setActiveTab('selections')}
          >
            Selections & Export ({selectedPhotos.length})
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'edits' ? styles.tabBtnActive : ''}`}
            onClick={() => setActiveTab('edits')}
          >
            Edits & Versions ({reviewPhotos.length})
            {flaggedReviewPhotos.length > 0 ? ` · ! ${flaggedReviewPhotos.length}` : ''}
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'settings' ? styles.tabBtnActive : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            Settings & Watermark
          </button>
        </nav>

        {activeTab === 'proofs' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              className={`${styles.dropzone} ${dragActive ? styles.dropzoneActive : ''}`}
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
              <ImagePlus size={28} strokeWidth={1.5} />
              <div>
                <p className="card-title">Drop RAW exports / JPEGs to stamp & upload proofs</p>
                <p className="muted" style={{ fontSize: '0.84rem' }}>
                  Thumbnails and watermarked WebP proofs are generated inside your browser Web Worker and uploaded directly to Cloudflare R2.
                </p>
              </div>
              <Button size="sm" variant="secondary" disabled={uploadingProofs}>
                <Upload size={14} /> Select Photos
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
              <div className={styles.queueList}>
                <span className="eyebrow">Upload Queue</span>
                {queue.map((item) => (
                  <div key={item.id} className={styles.queueItem}>
                    <span className="mono">{item.filename}</span>
                    <span className="mono muted">
                      {item.stage === 'error' ? item.error : `${item.stage} · ${item.progress}%`}
                    </span>
                    <div className={styles.progressTrack}>
                      <div
                        className={styles.progressFill}
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            <div className={styles.photoGrid}>
              {photos.map((photo, idx) => {
                const { isFlagged, openAnnotations } = getPhotoRequests(photo);
                return (
                  <article key={photo.id} className={styles.photoCard}>
                    <div
                      className={styles.photoThumbWrap}
                      onClick={() => {
                        setLightboxMode('proofing');
                        setLightboxIndex(idx);
                      }}
                    >
                      <img
                        src={photo.thumbUrl}
                        alt={photo.originalFilename}
                        className={styles.photoThumb}
                        loading="lazy"
                      />
                      {photo.isSelected ? (
                        <span className={styles.selectedPill}>Selected</span>
                      ) : null}
                      {gallery.coverPhotoId === photo.id ? (
                        <span className={styles.coverPill}>Cover</span>
                      ) : null}
                      {isFlagged ? (
                        <span
                          className={styles.alertMark}
                          title={`Client request: ${openAnnotations.length} open markup(s)`}
                        >
                          !
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.photoMeta}>
                      <span className={styles.photoName} title={photo.originalFilename}>
                        {photo.originalFilename}
                      </span>
                      <div className={styles.photoActions}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSetCover(photo.id)}
                          disabled={gallery.coverPhotoId === photo.id}
                        >
                          <Star size={13} /> {gallery.coverPhotoId === photo.id ? 'Cover' : 'Set Cover'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDeletePhoto(photo)}
                          aria-label={`Delete ${photo.originalFilename}`}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {activeTab === 'selections' ? (
          <section className={styles.panelCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <span className="eyebrow">Lightroom & Capture One Export</span>
                <h2 className="section-title">
                  {selectedPhotos.length} Selected Photo{selectedPhotos.length === 1 ? '' : 's'}
                </h2>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!exportData || exportData.count === 0}
                  onClick={async () => {
                    if (!exportData) return;
                    await navigator.clipboard.writeText(exportData.lightroomList);
                    showToast('Copied Lightroom filename list', 'success');
                  }}
                >
                  <Copy size={13} /> Copy Lightroom List
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!exportData || exportData.count === 0}
                  onClick={async () => {
                    if (!exportData) return;
                    await navigator.clipboard.writeText(exportData.lightroomBasenames);
                    showToast('Copied basenames (no extensions)', 'success');
                  }}
                >
                  <Copy size={13} /> Copy Basenames
                </Button>
                <a
                  href={`/api/admin/galleries/${gallery.id}/export-selections?format=csv`}
                  download
                >
                  <Button size="sm">
                    <Download size={13} /> Export CSV
                  </Button>
                </a>
                <a
                  href={`/api/admin/galleries/${gallery.id}/export-selections?format=txt`}
                  download
                >
                  <Button size="sm" variant="secondary">
                    <Download size={13} /> Export .TXT
                  </Button>
                </a>
              </div>
            </div>

            {exportData && exportData.count > 0 ? (
              <>
                <div>
                  <span className="eyebrow">Lightroom Library Filter (Comma-Separated)</span>
                  <pre className={styles.exportPre}>{exportData.lightroomList}</pre>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <span className="eyebrow">Per-Photo Selection Notes</span>
                  {selectedPhotos.map((photo) => {
                    const reviewIdx = reviewPhotos.findIndex((p) => p.id === photo.id);
                    const { isFlagged } = getPhotoRequests(photo);
                    return (
                      <div
                        key={photo.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '1rem',
                          padding: '0.65rem 0',
                          borderBottom: '1px solid var(--border-hairline)',
                        }}
                      >
                        <span className="mono">
                          {isFlagged ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '1.2rem',
                                height: '1.2rem',
                                borderRadius: '999px',
                                backgroundColor: '#b91c1c',
                                color: '#fff',
                                fontWeight: 700,
                                fontSize: '0.75rem',
                                marginRight: '0.5rem',
                              }}
                              title="Client added requests on this photo"
                            >
                              !
                            </span>
                          ) : null}
                          {photo.originalFilename}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span className="muted" style={{ fontSize: '0.84rem' }}>
                            {photo.selectionNote || 'No note'}
                            {photo.annotations.length > 0
                              ? ` · ${photo.annotations.length} area markup(s)`
                              : ''}
                          </span>
                          {photo.annotations.length > 0 && reviewIdx >= 0 ? (
                            <Button
                              size="sm"
                              variant="secondary"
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
              </>
            ) : (
              <p className="muted">No photos selected by the client yet.</p>
            )}
          </section>
        ) : null}

        {activeTab === 'edits' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {reviewPhotos.length > 0 ? (
              <div className={styles.filterRow}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className={`${styles.filterBtn} ${!onlyFlaggedEdits ? styles.filterBtnActive : ''}`}
                    onClick={() => setOnlyFlaggedEdits(false)}
                  >
                    All ({reviewPhotos.length})
                  </button>
                  <button
                    type="button"
                    className={`${styles.filterBtn} ${onlyFlaggedEdits ? styles.filterBtnActive : ''}`}
                    onClick={() => setOnlyFlaggedEdits(true)}
                  >
                    ! Flagged Requests ({flaggedReviewPhotos.length})
                  </button>
                </div>
              </div>
            ) : null}

            {visibleReviewPhotos.length === 0 ? (
              <div className={styles.panelCard}>
                <p className="muted">
                  {onlyFlaggedEdits
                    ? 'No photos currently flagged with open client requests.'
                    : 'Upload proofs first before attaching edited versions.'}
                </p>
              </div>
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
                  <article key={photo.id} className={styles.reviewRow}>
                    <div
                      className={styles.reviewThumbWrap}
                      onClick={() => {
                        setLightboxMode('admin-review');
                        setLightboxIndex(fullIdx);
                      }}
                    >
                      <img
                        src={latest?.reviewUrl || photo.thumbUrl}
                        alt={photo.originalFilename}
                        className={styles.reviewThumb}
                      />
                      {isFlagged ? (
                        <span
                          className={styles.alertMark}
                          title="Submitted client request requires editor attention"
                        >
                          !
                        </span>
                      ) : null}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '0.5rem',
                        }}
                      >
                        <div>
                          <span className="mono" style={{ fontWeight: 500 }}>
                            {isFlagged ? '! ' : ''}
                            {photo.originalFilename}
                          </span>
                          {photo.selectionNote ? (
                            <p className="muted" style={{ fontSize: '0.8125rem' }}>
                              Client note: “{photo.selectionNote}”
                            </p>
                          ) : null}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <PhotoApprovalBadge status={photo.approvalStatus} />
                          <span className="mono muted" style={{ fontSize: '0.75rem' }}>
                            {photo.versions.length} version(s) · {openAnnotations.length}/{totalAnnotations} open pins
                          </span>
                        </div>
                      </div>

                      {openAnnotations.length > 0 ? (
                        <div className={styles.requestList}>
                          {openAnnotations.map((ann, aIdx) => (
                            <div key={ann.id} className={styles.requestItem}>
                              <strong>! #{aIdx + 1}:</strong> {ann.comment}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setLightboxMode('admin-review');
                            setLightboxIndex(fullIdx);
                          }}
                        >
                          <Layers size={14} /> Inspect Pins & Versions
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
                          <Upload size={14} /> Upload v{photo.versions.length + 1}
                        </Button>
                      </div>

                      {latest ? (
                        <div className="mono muted" style={{ fontSize: '0.72rem' }}>
                          Latest: v{latest.versionNumber} · High-Res:{' '}
                          {latest.hasFinalHires ? 'Attached' : 'Missing'} · Web-Size:{' '}
                          {latest.hasFinalWeb ? 'Attached' : 'Missing'}
                        </div>
                      ) : null}

                      {isUploadingThis ? (
                        <div className={styles.versionUploadBox}>
                          <div className={formStyles.field}>
                            <label className={formStyles.label}>
                              1. Edited Image (Review Source) *
                            </label>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) =>
                                setVersionReviewFile(e.target.files?.[0] ?? null)
                              }
                            />
                          </div>

                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem' }}>
                            <input
                              type="checkbox"
                              checked={stampReviewPreview}
                              onChange={(e) => setStampReviewPreview(e.target.checked)}
                            />
                            Stamp watermarked WebP review preview automatically in browser
                          </label>

                          {stampReviewPreview ? (
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem' }}>
                              <input
                                type="checkbox"
                                checked={reuseCleanAsHires}
                                onChange={(e) => setReuseCleanAsHires(e.target.checked)}
                              />
                              Also upload this clean edited file as the High-Res Final asset
                            </label>
                          ) : null}

                          <div className={formStyles.row}>
                            <div className={formStyles.field}>
                              <label className={formStyles.label}>
                                2. Clean High-Res Final (optional override)
                              </label>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                  setVersionHiresFile(e.target.files?.[0] ?? null)
                                }
                              />
                            </div>
                            <div className={formStyles.field}>
                              <label className={formStyles.label}>
                                3. Clean Web-Size Final (optional)
                              </label>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                  setVersionWebFile(e.target.files?.[0] ?? null)
                                }
                              />
                            </div>
                          </div>

                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <Button
                              size="sm"
                              disabled={!versionReviewFile}
                              loading={uploadingVersion}
                              onClick={() => handleUploadVersion(photo)}
                            >
                              <Check size={14} /> Upload v{photo.versions.length + 1}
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
                  </article>
                );
              })
            )}
          </section>
        ) : null}

        {activeTab === 'settings' && settingsForm ? (
          <form className={styles.settingsGrid} onSubmit={handleSaveSettings}>
            <div className={styles.panelCard}>
              <span className="eyebrow">Gallery Configuration</span>
              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label htmlFor="st-title" className={formStyles.label}>
                    Shoot Title
                  </label>
                  <input
                    id="st-title"
                    required
                    className={formStyles.input}
                    value={settingsForm.title}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, title: e.target.value })
                    }
                  />
                </div>
                <div className={formStyles.field}>
                  <label htmlFor="st-client" className={formStyles.label}>
                    Client Name
                  </label>
                  <input
                    id="st-client"
                    required
                    className={formStyles.input}
                    value={settingsForm.clientName}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, clientName: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label htmlFor="st-pass" className={formStyles.label}>
                    Reset Gallery Password (optional)
                  </label>
                  <input
                    id="st-pass"
                    minLength={4}
                    className={formStyles.input}
                    placeholder="Leave blank to keep current"
                    value={settingsForm.password}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, password: e.target.value })
                    }
                  />
                </div>
                <div className={formStyles.field}>
                  <label htmlFor="st-pin" className={formStyles.label}>
                    4-Digit Download PIN
                  </label>
                  <input
                    id="st-pin"
                    pattern="\d{4}"
                    maxLength={4}
                    className={formStyles.input}
                    placeholder="No PIN required if blank"
                    value={settingsForm.downloadPin}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, downloadPin: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label htmlFor="st-sel" className={formStyles.label}>
                    Selection Cap
                  </label>
                  <input
                    id="st-sel"
                    type="number"
                    min={1}
                    max={5000}
                    className={formStyles.input}
                    value={settingsForm.maxSelections}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        maxSelections: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className={formStyles.field}>
                  <label htmlFor="st-rev" className={formStyles.label}>
                    Max Revision Rounds
                  </label>
                  <input
                    id="st-rev"
                    type="number"
                    min={0}
                    max={20}
                    className={formStyles.input}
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

              <div className={formStyles.row}>
                <div className={formStyles.field}>
                  <label htmlFor="st-deadline" className={formStyles.label}>
                    Selection Deadline
                  </label>
                  <input
                    id="st-deadline"
                    type="date"
                    className={formStyles.input}
                    value={settingsForm.selectionDeadline}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        selectionDeadline: e.target.value,
                      })
                    }
                  />
                </div>
                <div className={formStyles.field}>
                  <label htmlFor="st-expires" className={formStyles.label}>
                    Link Expiration
                  </label>
                  <input
                    id="st-expires"
                    type="date"
                    className={formStyles.input}
                    value={settingsForm.expiresAt}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, expiresAt: e.target.value })
                    }
                  />
                </div>
              </div>

              <div>
                <Button type="submit" loading={savingSettings}>
                  Save Settings
                </Button>
              </div>
            </div>

            <div className={styles.panelCard}>
              <span className="eyebrow">Watermark Configuration</span>
              <WatermarkPreview config={settingsForm.watermarkConfig} />

              <div className={formStyles.field}>
                <label className={formStyles.label}>Watermark Mode</label>
                <select
                  className={formStyles.select}
                  value={settingsForm.watermarkConfig.mode}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      watermarkConfig: {
                        ...settingsForm.watermarkConfig,
                        mode: e.target.value as 'text' | 'logo',
                      },
                    })
                  }
                >
                  <option value="text">Text Stamp</option>
                  <option value="logo">Uploaded PNG Logo</option>
                </select>
              </div>

              {settingsForm.watermarkConfig.mode === 'text' ? (
                <div className={formStyles.field}>
                  <label className={formStyles.label}>Stamp Text</label>
                  <input
                    className={formStyles.input}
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
                <div className={formStyles.field}>
                  <label className={formStyles.label}>Upload PNG Logo Stamp</label>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/svg+xml"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleLogoUpload(file);
                    }}
                  />
                </div>
              )}

              <div className={formStyles.field}>
                <label className={formStyles.label}>Placement</label>
                <select
                  className={formStyles.select}
                  value={settingsForm.watermarkConfig.position}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      watermarkConfig: {
                        ...settingsForm.watermarkConfig,
                        position: e.target.value as WatermarkPosition,
                      },
                    })
                  }
                >
                  <option value="diagonal-tile">Diagonal Tile</option>
                  <option value="center">Center</option>
                  <option value="bottom-right">Bottom Right</option>
                </select>
              </div>

              <div className={formStyles.field}>
                <label className={formStyles.label}>
                  Opacity ({Math.round(settingsForm.watermarkConfig.opacity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  value={settingsForm.watermarkConfig.opacity}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      watermarkConfig: {
                        ...settingsForm.watermarkConfig,
                        opacity: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
            </div>
          </form>
        ) : null}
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
