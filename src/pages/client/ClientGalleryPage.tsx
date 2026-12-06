import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  Archive,
  Check,
  Download,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  AnnotationDTO,
  AnnotationPoint,
  ClientGalleryResponse,
  FinalDownloadAsset,
  PhotoApprovalStatus,
  PhotoDTO,
} from '@shared/types';
import { apiFetch, ApiError } from '@/lib/api';
import { downloadAssetsAsZip, type ZipProgress } from '@/lib/zipDownload';
import { Button } from '@/components/Button';
import { GalleryStatusBadge, PhotoApprovalBadge } from '@/components/StatusBadge';
import { Modal } from '@/components/Modal';
import { Lightbox } from '@/components/Lightbox';
import { useToast } from '@/components/Toast';
import formStyles from '@/components/FormField.module.scss';
import styles from './ClientGalleryPage.module.scss';

interface PublicInfo {
  slug: string;
  title: string;
  clientName: string;
  status: string;
  expired: boolean;
  authenticated: boolean;
  selectionDeadline: string | null;
  expiresAt: string | null;
}

export function ClientGalleryPage() {
  const { slug } = useParams<{ slug: string }>();
  const { showToast } = useToast();

  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [data, setData] = useState<ClientGalleryResponse | null>(null);
  const [downloads, setDownloads] = useState<FinalDownloadAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [password, setPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [filterSelected, setFilterSelected] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  const [zipProgress, setZipProgress] = useState<ZipProgress | null>(null);

  const loadGalleryData = useCallback(async () => {
    if (!slug) return;
    const galleryRes = await apiFetch<ClientGalleryResponse>(`/api/g/${slug}`);
    setData(galleryRes);

    if (galleryRes.gallery.status === 'DELIVERED' && galleryRes.pinVerified) {
      const dlRes = await apiFetch<{ assets: FinalDownloadAsset[] }>(
        `/api/g/${slug}/downloads`,
      );
      setDownloads(dlRes.assets);
    }
  }, [slug]);

  const bootstrap = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const publicInfo = await apiFetch<PublicInfo>(`/api/g/${slug}/info`);
      setInfo(publicInfo);
      if (publicInfo.authenticated && !publicInfo.expired) {
        await loadGalleryData();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to open gallery', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [slug, loadGalleryData, showToast]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setUnlockError(null);
    setUnlocking(true);
    try {
      await apiFetch(`/api/g/${slug}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      await loadGalleryData();
      setInfo((prev) => (prev ? { ...prev, authenticated: true } : prev));
    } catch (err) {
      setUnlockError(err instanceof ApiError ? err.message : 'Invalid password');
    } finally {
      setUnlocking(false);
    }
  };

  const photos = data?.photos ?? [];
  const gallery = data?.gallery;

  const selectedCount = useMemo(
    () => photos.filter((p) => p.isSelected).length,
    [photos],
  );

  const visibleProofs = useMemo(
    () => (filterSelected ? photos.filter((p) => p.isSelected) : photos),
    [photos, filterSelected],
  );

  const reviewPhotos = useMemo(() => {
    const selected = photos.filter((p) => p.isSelected);
    return selected.length > 0 ? selected : photos;
  }, [photos]);

  const handleToggleSelect = async (photo: PhotoDTO) => {
    if (!slug || !gallery || gallery.status !== 'PROOFING') return;
    const nextSelected = !photo.isSelected;
    if (nextSelected && selectedCount >= gallery.maxSelections) {
      showToast(
        `Selection cap reached (${gallery.maxSelections} maximum). Deselect another photo first.`,
        'error',
      );
      return;
    }

    // Optimistic update
    setData((prev) =>
      prev
        ? {
            ...prev,
            photos: prev.photos.map((p) =>
              p.id === photo.id ? { ...p, isSelected: nextSelected } : p,
            ),
          }
        : prev,
    );

    try {
      await apiFetch(`/api/g/${slug}/photos/${photo.id}/selection`, {
        method: 'PATCH',
        body: JSON.stringify({ isSelected: nextSelected }),
      });
    } catch (err) {
      // Revert
      setData((prev) =>
        prev
          ? {
              ...prev,
              photos: prev.photos.map((p) =>
                p.id === photo.id ? { ...p, isSelected: photo.isSelected } : p,
              ),
            }
          : prev,
      );
      showToast(err instanceof Error ? err.message : 'Selection failed', 'error');
    }
  };

  const handleSaveNote = async (photo: PhotoDTO, note: string) => {
    if (!slug) return;
    await apiFetch(`/api/g/${slug}/photos/${photo.id}/selection`, {
      method: 'PATCH',
      body: JSON.stringify({ selectionNote: note }),
    });
    setData((prev) =>
      prev
        ? {
            ...prev,
            photos: prev.photos.map((p) =>
              p.id === photo.id ? { ...p, selectionNote: note.trim() || null } : p,
            ),
          }
        : prev,
    );
    showToast('Editing note saved', 'success');
  };

  const handleSubmitSelection = async () => {
    if (!slug) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/g/${slug}/submit-selection`, { method: 'POST' });
      setSubmitModalOpen(false);
      await loadGalleryData();
      showToast('Final selection submitted to studio', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Submission failed', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleAddPhotoAnnotation = async (
    photoId: string,
    xPercent: number,
    yPercent: number,
    comment: string,
    strokes?: AnnotationPoint[][],
  ) => {
    if (!slug) return;
    const res = await apiFetch<{ annotation: AnnotationDTO }>(
      `/api/g/${slug}/photos/${photoId}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify({ xPercent, yPercent, comment, strokes }),
      },
    );

    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        photos: prev.photos.map((p) =>
          p.id === photoId
            ? { ...p, annotations: [...p.annotations, res.annotation] }
            : p,
        ),
      };
    });
    showToast('Area comment saved', 'success');
  };

  const handleAddVersionAnnotation = async (
    versionId: string,
    xPercent: number,
    yPercent: number,
    comment: string,
    strokes?: AnnotationPoint[][],
  ) => {
    if (!slug) return;
    const res = await apiFetch<{ annotation: AnnotationDTO }>(
      `/api/g/${slug}/versions/${versionId}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify({ xPercent, yPercent, comment, strokes }),
      },
    );

    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        photos: prev.photos.map((p) => {
          const hasVer = p.versions.some((v) => v.id === versionId);
          if (!hasVer) return p;
          return {
            ...p,
            approvalStatus: 'CHANGES_REQUESTED',
            versions: p.versions.map((v) =>
              v.id === versionId
                ? { ...v, annotations: [...v.annotations, res.annotation] }
                : v,
            ),
          };
        }),
      };
    });
    showToast('Area comment saved', 'success');
  };

  const handleDeleteAnnotation = async (annotationId: string) => {
    if (!slug) return;
    await apiFetch(`/api/g/${slug}/annotations/${annotationId}`, {
      method: 'DELETE',
    });
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        photos: prev.photos.map((p) => ({
          ...p,
          annotations: p.annotations.filter((a) => a.id !== annotationId),
          versions: p.versions.map((v) => ({
            ...v,
            annotations: v.annotations.filter((a) => a.id !== annotationId),
          })),
        })),
      };
    });
  };

  const handleSetApproval = async (photoId: string, approvalStatus: PhotoApprovalStatus) => {
    if (!slug) return;
    try {
      await apiFetch(`/api/g/${slug}/photos/${photoId}/approval`, {
        method: 'POST',
        body: JSON.stringify({ approvalStatus }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              photos: prev.photos.map((p) =>
                p.id === photoId ? { ...p, approvalStatus } : p,
              ),
            }
          : prev,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update status', 'error');
    }
  };

  const handleSubmitRevisions = async () => {
    if (!slug) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/g/${slug}/submit-revisions`, { method: 'POST' });
      await loadGalleryData();
      showToast('Revision requests sent to studio', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit revisions', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleApproveGallery = async () => {
    if (!slug) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/g/${slug}/approve-gallery`, { method: 'POST' });
      await loadGalleryData();
      showToast('Gallery approved! Studio will prepare final files.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to approve gallery', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleVerifyPin = async (e: FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setPinError(null);
    setVerifyingPin(true);
    try {
      await apiFetch(`/api/g/${slug}/verify-pin`, {
        method: 'POST',
        body: JSON.stringify({ pin: pinInput }),
      });
      await loadGalleryData();
      showToast('Download PIN verified', 'success');
    } catch (err) {
      setPinError(err instanceof ApiError ? err.message : 'Invalid PIN');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleZipDownload = async (variant: 'hires' | 'web') => {
    if (!gallery || zipProgress) return;
    try {
      await downloadAssetsAsZip(
        downloads,
        variant,
        `${gallery.slug}-${variant}.zip`,
        setZipProgress,
      );
      showToast('ZIP download ready', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ZIP download failed', 'error');
    } finally {
      setZipProgress(null);
    }
  };

  if (loading) {
    return (
      <main className={styles.gatePage}>
        <div className={styles.gateCard}>
          <span className="eyebrow">Delivery Manager</span>
          <p className="muted">Loading private client gallery…</p>
        </div>
      </main>
    );
  }

  if (notFound || !info) {
    return (
      <main className={styles.gatePage}>
        <div className={styles.gateCard}>
          <span className="eyebrow">404</span>
          <h1 className="section-title">Gallery Not Found</h1>
          <p className="muted">
            Please verify the share URL provided by your photographer.
          </p>
        </div>
      </main>
    );
  }

  if (info.expired) {
    return (
      <main className={styles.gatePage}>
        <div className={styles.gateCard}>
          <span className="eyebrow">{info.clientName}</span>
          <h1 className="section-title">{info.title}</h1>
          <p className="muted">
            This gallery link has expired. Please contact the studio to request renewed access.
          </p>
        </div>
      </main>
    );
  }

  if (!data || !gallery) {
    return (
      <main className={styles.gatePage}>
        <section className={styles.gateCard}>
          <header>
            <span className="eyebrow">{info.clientName}</span>
            <h1 className="display-title" style={{ marginTop: '0.25rem' }}>
              {info.title}
            </h1>
          </header>

          <p className="muted" style={{ fontSize: '0.9rem' }}>
            Enter your private gallery password to view proofs, review edits, or download final photography.
          </p>

          <form className={formStyles.form} onSubmit={handleUnlock}>
            {unlockError ? <div className={formStyles.errorBox}>{unlockError}</div> : null}
            <div className={formStyles.field}>
              <label htmlFor="client-pass" className={formStyles.label}>
                Gallery Password
              </label>
              <input
                id="client-pass"
                type="password"
                required
                autoFocus
                className={formStyles.input}
                placeholder="Enter access password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" fullWidth loading={unlocking}>
              <Lock size={15} /> Open Gallery
            </Button>
          </form>
        </section>
      </main>
    );
  }

  const isProofingPhase =
    gallery.status === 'DRAFT' ||
    gallery.status === 'PROOFING' ||
    gallery.status === 'SELECTION_SUBMITTED' ||
    gallery.status === 'EDITING';

  const isReviewPhase =
    gallery.status === 'IN_REVIEW' ||
    gallery.status === 'CHANGES_REQUESTED' ||
    gallery.status === 'APPROVED';

  const isDeliveredPhase = gallery.status === 'DELIVERED';

  const canModifySelection = gallery.status === 'PROOFING';
  const canRequestRevisions =
    gallery.status === 'IN_REVIEW' &&
    gallery.currentRevisionRound < gallery.maxRevisionRounds;

  const displayRound =
    gallery.status === 'IN_REVIEW'
      ? Math.min(gallery.currentRevisionRound + 1, Math.max(1, gallery.maxRevisionRounds))
      : gallery.currentRevisionRound;

  const hasHires = downloads.some((d) => Boolean(d.hiresUrl));
  const hasWeb = downloads.some((d) => Boolean(d.webUrl));

  return (
    <div
      className={styles.page}
      onContextMenu={(e) => {
        if (!isDeliveredPhase) e.preventDefault();
      }}
    >
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.titleGroup}>
            <span className="eyebrow">{gallery.clientName}</span>
            <h1 className="section-title">{gallery.title}</h1>
          </div>

          <div className={styles.headerActions}>
            <GalleryStatusBadge status={gallery.status} />

            {isProofingPhase ? (
              <span className={styles.counterPill}>
                {selectedCount} / {gallery.maxSelections} selected
              </span>
            ) : null}

            {isReviewPhase ? (
              <span className={styles.roundPill}>
                Review Round {displayRound} of {gallery.maxRevisionRounds}
              </span>
            ) : null}

            {gallery.status === 'PROOFING' ? (
              <Button
                size="sm"
                disabled={selectedCount === 0}
                onClick={() => setSubmitModalOpen(true)}
              >
                <Send size={14} /> Submit Final Selection
              </Button>
            ) : null}

            {gallery.status === 'IN_REVIEW' ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canRequestRevisions}
                  loading={submittingAction}
                  onClick={handleSubmitRevisions}
                >
                  Submit Revision Requests
                </Button>
                <Button
                  size="sm"
                  loading={submittingAction}
                  onClick={handleApproveGallery}
                >
                  <ShieldCheck size={14} /> Approve Final Gallery
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className={styles.main}>
        {gallery.status === 'DRAFT' ? (
          <section className={styles.banner}>
            <div>
              <h2 className="card-title">Gallery In Preparation</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                Your photographer is preparing the stamped proofs. Check back shortly.
              </p>
            </div>
          </section>
        ) : null}

        {gallery.status === 'SELECTION_SUBMITTED' || gallery.status === 'EDITING' ? (
          <section className={styles.banner}>
            <div>
              <h2 className="card-title">Selection Received & Locked</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                You selected {selectedCount} photograph{selectedCount === 1 ? '' : 's'}. The studio is now retouching your selections.
              </p>
            </div>
          </section>
        ) : null}

        {gallery.status === 'CHANGES_REQUESTED' ? (
          <section className={styles.banner}>
            <div>
              <h2 className="card-title">Revision Requests Sent</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                Round {gallery.currentRevisionRound} of {gallery.maxRevisionRounds} feedback submitted. Your photographer will upload updated versions soon.
              </p>
            </div>
          </section>
        ) : null}

        {gallery.status === 'IN_REVIEW' && !canRequestRevisions ? (
          <section className={styles.banner}>
            <div>
              <h2 className="card-title">Included Revision Rounds Complete</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                All {gallery.maxRevisionRounds} included revision round(s) have been used. Please review the latest edits and click <strong>Approve Final Gallery</strong>, or contact the studio if you need an extra round.
              </p>
            </div>
          </section>
        ) : null}

        {gallery.status === 'APPROVED' ? (
          <section className={styles.banner}>
            <div>
              <h2 className="card-title">Final Gallery Approved</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                Thank you! The studio is preparing your clean high-resolution and web-sized downloads.
              </p>
            </div>
          </section>
        ) : null}

        {/* PHASE 1: STAMPED PHOTO SELECTION */}
        {isProofingPhase && gallery.status !== 'DRAFT' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
              <div className={styles.filterTabs}>
                <button
                  type="button"
                  className={`${styles.filterBtn} ${!filterSelected ? styles.filterBtnActive : ''}`}
                  onClick={() => setFilterSelected(false)}
                >
                  All Proofs ({photos.length})
                </button>
                <button
                  type="button"
                  className={`${styles.filterBtn} ${filterSelected ? styles.filterBtnActive : ''}`}
                  onClick={() => setFilterSelected(true)}
                >
                  Selected ({selectedCount})
                </button>
              </div>
              {gallery.selectionDeadline ? (
                <span className="mono muted" style={{ fontSize: '0.75rem' }}>
                  Selection deadline: {gallery.selectionDeadline}
                </span>
              ) : null}
            </div>

            <section className={styles.masonryGrid}>
              {visibleProofs.map((photo, idx) => (
                <article
                  key={photo.id}
                  className={`${styles.proofItem} ${
                    photo.isSelected ? styles.proofItemSelected : ''
                  }`}
                >
                  <div
                    className={styles.proofImageWrap}
                    onClick={() => setLightboxIndex(idx)}
                  >
                    <img
                      src={photo.thumbUrl}
                      alt={photo.originalFilename}
                      className={styles.proofImg}
                      loading="lazy"
                      draggable={false}
                    />
                    {canModifySelection ? (
                      <button
                        type="button"
                        className={`${styles.selectBtn} ${
                          photo.isSelected ? styles.selectBtnActive : ''
                        }`}
                        disabled={!photo.isSelected && selectedCount >= gallery.maxSelections}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleSelect(photo);
                        }}
                        aria-label={
                          photo.isSelected
                            ? `Deselect ${photo.originalFilename}`
                            : `Select ${photo.originalFilename}`
                        }
                      >
                        <Check size={16} />
                      </button>
                    ) : null}
                  </div>
                  <div className={styles.proofFooter}>
                    <span className={styles.proofName}>{photo.originalFilename}</span>
                    {photo.selectionNote || photo.annotations.length > 0 ? (
                      <span className={styles.noteBadge} title={photo.selectionNote ?? ''}>
                        <MessageSquare size={12} style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
                        {photo.annotations.length > 0 ? `${photo.annotations.length} mark(s)` : 'Note'}
                      </span>
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          </>
        ) : null}

        {/* PHASE 2: EDITED REVIEW & REVISION ROUNDS */}
        {isReviewPhase ? (
          <section className={styles.reviewGrid}>
            {reviewPhotos.map((photo, idx) => {
              const latest = photo.versions[photo.versions.length - 1];
              const pinCount = latest?.annotations.length ?? 0;

              return (
                <article key={photo.id} className={styles.reviewCard}>
                  <div
                    className={styles.reviewImgWrap}
                    onClick={() => setLightboxIndex(idx)}
                  >
                    <img
                      src={latest?.reviewUrl || photo.thumbUrl}
                      alt={photo.originalFilename}
                      className={styles.reviewImg}
                      loading="lazy"
                      draggable={false}
                    />
                  </div>
                  <div className={styles.reviewMeta}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                      }}
                    >
                      <span className="mono" style={{ fontSize: '0.78rem' }}>
                        {photo.originalFilename}
                      </span>
                      <PhotoApprovalBadge status={photo.approvalStatus} />
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.75rem',
                      }}
                    >
                      <span className="mono muted">
                        {latest ? `v${latest.versionNumber}` : 'Pending edit'} · {pinCount} pin(s)
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setLightboxIndex(idx)}
                      >
                        Inspect & Pin
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}

        {/* PHASE 3: CLEAN FINAL DELIVERY */}
        {isDeliveredPhase ? (
          data.pinRequired && !data.pinVerified ? (
            <section className={styles.gateCard} style={{ margin: '2rem auto' }}>
              <span className="eyebrow">Final Delivery Protection</span>
              <h2 className="section-title">Enter 4-Digit Download PIN</h2>
              <p className="muted" style={{ fontSize: '0.875rem' }}>
                Enter the 4-digit PIN provided by your photographer to unlock unwatermarked high-resolution and web-size downloads.
              </p>
              <form className={formStyles.form} onSubmit={handleVerifyPin}>
                {pinError ? <div className={formStyles.errorBox}>{pinError}</div> : null}
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  className={styles.pinInput}
                  placeholder="0000"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                />
                <Button type="submit" loading={verifyingPin}>
                  Unlock Downloads
                </Button>
              </form>
            </section>
          ) : (
            <>
              <section className={styles.deliveryToolbar}>
                <div>
                  <span className="eyebrow">Final Clean Delivery</span>
                  <h2 className="section-title">
                    {downloads.length} Final Photograph{downloads.length === 1 ? '' : 's'} Ready
                  </h2>
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {hasHires ? (
                    <Button
                      disabled={Boolean(zipProgress)}
                      onClick={() => handleZipDownload('hires')}
                    >
                      <Archive size={15} /> Download All High-Res (.ZIP)
                    </Button>
                  ) : null}
                  {hasWeb ? (
                    <Button
                      variant="secondary"
                      disabled={Boolean(zipProgress)}
                      onClick={() => handleZipDownload('web')}
                    >
                      <Archive size={15} /> Download All Web-Size (.ZIP)
                    </Button>
                  ) : null}
                </div>

                {zipProgress ? (
                  <div className={styles.zipProgress}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.78rem',
                      }}
                    >
                      <span className="mono">
                        Packing {zipProgress.completed} / {zipProgress.total}:{' '}
                        {zipProgress.currentFilename}
                      </span>
                      <span className="mono">
                        {Math.round((zipProgress.completed / zipProgress.total) * 100)}%
                      </span>
                    </div>
                    <div className={styles.zipBar}>
                      <div
                        className={styles.zipFill}
                        style={{
                          width: `${(zipProgress.completed / zipProgress.total) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : null}
              </section>

              <section className={styles.downloadGrid}>
                {downloads.map((asset) => {
                  const photo = photos.find((p) => p.id === asset.photoId);
                  const latestVer = photo?.versions[photo.versions.length - 1];
                  return (
                    <article key={asset.photoId} className={styles.downloadCard}>
                      <img
                        src={latestVer?.reviewUrl || photo?.thumbUrl}
                        alt={asset.filename}
                        className={styles.reviewImg}
                        style={{ aspectRatio: '4 / 3' }}
                      />
                      <div className={styles.downloadActions}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="mono" style={{ fontSize: '0.78rem' }}>
                            {asset.filename}
                          </span>
                          <span className="mono muted" style={{ fontSize: '0.72rem' }}>
                            v{asset.versionNumber}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {asset.hiresUrl ? (
                            <a href={asset.hiresUrl} download>
                              <Button size="sm">
                                <Download size={13} /> High-Res
                              </Button>
                            </a>
                          ) : null}
                          {asset.webUrl ? (
                            <a href={asset.webUrl} download>
                              <Button size="sm" variant="secondary">
                                <Download size={13} /> Web-Size
                              </Button>
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            </>
          )
        ) : null}
      </main>

      <Modal
        open={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        title="Submit Final Selection"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSubmitModalOpen(false)}>
              Keep Reviewing
            </Button>
            <Button loading={submittingAction} onClick={handleSubmitSelection}>
              Confirm & Lock Selection
            </Button>
          </>
        }
      >
        <p style={{ fontSize: '0.9375rem' }}>
          You have selected <strong>{selectedCount}</strong> of{' '}
          <strong>{gallery.maxSelections}</strong> allowed photographs. Once submitted, your selection will lock and the studio will begin retouching.
        </p>
      </Modal>

      {lightboxIndex !== null ? (
        <Lightbox
          photos={isProofingPhase ? visibleProofs : reviewPhotos}
          activeIndex={lightboxIndex}
          mode={isProofingPhase ? 'proofing' : 'review'}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
          canSelect={canModifySelection}
          selectedCount={selectedCount}
          maxSelections={gallery.maxSelections}
          onToggleSelect={handleToggleSelect}
          onSaveSelectionNote={handleSaveNote}
          onAddPhotoAnnotation={handleAddPhotoAnnotation}
          canAnnotate={canRequestRevisions}
          canApprove={gallery.status === 'IN_REVIEW'}
          onAddVersionAnnotation={handleAddVersionAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onSetApproval={handleSetApproval}
        />
      ) : null}
    </div>
  );
}
