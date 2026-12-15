import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  Archive,
  ArrowDown,
  Check,
  Download,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AnnotationDTO,
  AnnotationPoint,
  ClientGalleryResponse,
  DownloadVariant,
  FinalDownloadAsset,
  PhotoApprovalStatus,
  PhotoDTO,
} from '@shared/types';
import { apiFetch, ApiError } from '@/lib/api';
import { logger } from '@/lib/logger';
import { downloadAssetsAsZip, type ZipProgress } from '@/lib/zipDownload';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { GalleryStatusBadge, PhotoApprovalBadge } from '@/components/StatusBadge';
import { Lightbox } from '@/components/Lightbox';
import { ThemeToggle } from '@/components/ThemeToggle';
import { cn } from '@/lib/utils';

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
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [hasMorePhotos, setHasMorePhotos] = useState(false);
  const [loadingMorePhotos, setLoadingMorePhotos] = useState(false);

  const [serverSelectedTotal, setServerSelectedTotal] = useState<number | null>(null);
  const autoSelectedOnlyRef = useRef(false);

  const loadGalleryData = useCallback(
    async (selectedOnly = false) => {
      if (!slug) return;
      const galleryRes = await apiFetch<
        ClientGalleryResponse & { totalPhotos?: number; hasMore?: boolean; selectedOnly?: boolean }
      >(`/api/g/${slug}?limit=50&offset=0${selectedOnly ? '&selectedOnly=true' : ''}`);
      setData(galleryRes);
      setServerSelectedTotal(galleryRes.gallery.selectedCount ?? null);
      if (galleryRes.selectedOnly !== undefined) setFilterSelected(galleryRes.selectedOnly);
      setTotalPhotos(galleryRes.totalPhotos ?? galleryRes.photos.length);
      setHasMorePhotos(Boolean(galleryRes.hasMore));

      if (galleryRes.gallery.status === 'DELIVERED' && galleryRes.pinVerified) {
        const dlRes = await apiFetch<{ assets: FinalDownloadAsset[] }>(
          `/api/g/${slug}/downloads`,
        );
        setDownloads(dlRes.assets);
      }
    },
    [slug],
  );

  const loadMorePhotos = useCallback(async () => {
    if (!slug || !data || loadingMorePhotos || !hasMorePhotos) return;
    setLoadingMorePhotos(true);
    try {
      const nextRes = await apiFetch<
        ClientGalleryResponse & { totalPhotos?: number; hasMore?: boolean; selectedOnly?: boolean }
      >(
        `/api/g/${slug}?limit=50&offset=${data.photos.length}${filterSelected ? '&selectedOnly=true' : ''}`,
      );
      setServerSelectedTotal(nextRes.gallery.selectedCount ?? null);
      setData((prev) =>
        prev
          ? {
              ...prev,
              photos: [...prev.photos, ...nextRes.photos],
            }
          : prev,
      );
      setTotalPhotos(nextRes.totalPhotos ?? data.photos.length + nextRes.photos.length);
      setHasMorePhotos(Boolean(nextRes.hasMore));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load more photos');
    } finally {
      setLoadingMorePhotos(false);
    }
  }, [slug, data, loadingMorePhotos, hasMorePhotos, filterSelected]);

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
        toast.error(err instanceof Error ? err.message : 'Unable to open gallery');
      }
    } finally {
      setLoading(false);
    }
  }, [slug, loadGalleryData]);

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

  const photos = useMemo(() => data?.photos ?? [], [data]);
  const gallery = data?.gallery;

  const selectedCount = useMemo(
    () => photos.filter((p) => p.isSelected).length,
    [photos],
  );

  // Server-reported total selections (accurate even when only a page is loaded);
  // kept in sync on toggle via setServerSelectedTotal in handleToggleSelect.
  const effectiveSelectedCount = serverSelectedTotal ?? selectedCount;
  const reachedCap =
    gallery?.status === 'PROOFING' &&
    gallery.maxSelections > 0 &&
    effectiveSelectedCount >= gallery.maxSelections;

  // At the selection cap, automatically switch to server-fetched selected-only
  // mode; dropping below the cap leaves it again (unless manually overridden).
  useEffect(() => {
    if (!gallery || gallery.status !== 'PROOFING' || lightboxIndex !== null) return;

    if (reachedCap && !filterSelected) {
      autoSelectedOnlyRef.current = true;
      setFilterSelected(true);
      toast.success(
        `You've selected all ${gallery.maxSelections} photos — showing only your selections.`,
      );
      void loadGalleryData(true);
    } else if (!reachedCap && autoSelectedOnlyRef.current && filterSelected) {
      autoSelectedOnlyRef.current = false;
      setFilterSelected(false);
      void loadGalleryData(false);
    }
  }, [reachedCap, filterSelected, gallery, lightboxIndex, loadGalleryData]);

  const handleSetSelectedOnly = (next: boolean) => {
    autoSelectedOnlyRef.current = false;
    setFilterSelected(next);
    void loadGalleryData(next);
  };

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
    if (nextSelected && effectiveSelectedCount >= gallery.maxSelections) {
      toast.error(
        `Selection cap reached (${gallery.maxSelections} maximum). Deselect another photo first.`,
      );
      return;
    }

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
      setServerSelectedTotal((prev) =>
        prev === null ? prev : prev + (nextSelected ? 1 : -1),
      );
    } catch (err) {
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
      toast.error(err instanceof Error ? err.message : 'Selection failed');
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
    toast.success('Editing note saved');
  };

  const handleSubmitSelection = async () => {
    if (!slug) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/g/${slug}/submit-selection`, { method: 'POST' });
      setSubmitModalOpen(false);
      await loadGalleryData();
      toast.success('Final selection submitted to studio');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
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
    toast.success('Area comment saved');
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
    toast.success('Area comment saved');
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
      toast.error(err instanceof Error ? err.message : 'Unable to update status');
    }
  };

  const handleSubmitRevisions = async () => {
    if (!slug) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/g/${slug}/submit-revisions`, { method: 'POST' });
      await loadGalleryData();
      toast.success('Revision requests sent to studio');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit revisions');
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
      toast.success('Gallery approved! Studio will prepare final files.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to approve gallery');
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
      toast.success('Download PIN verified');
    } catch (err) {
      setPinError(err instanceof ApiError ? err.message : 'Invalid PIN');
    } finally {
      setVerifyingPin(false);
    }
  };

  const logDownload = useCallback(
    (filename: string, variant: DownloadVariant, photoId?: string | null) => {
      if (!slug) return;
      void apiFetch(`/api/g/${slug}/downloads/log`, {
        method: 'POST',
        body: JSON.stringify({ filename, variant, photoId: photoId ?? null }),
      }).catch((err) => {
        logger.warn('client.download_log_failed', {
          slug,
          filename,
          variant,
          reason: err instanceof Error ? err.message : String(err),
        });
      });
    },
    [slug],
  );

  const handleZipDownload = async (variant: 'hires' | 'web') => {
    if (!gallery || zipProgress) return;
    const zipFilename = `${gallery.slug}-${variant}.zip`;
    try {
      await downloadAssetsAsZip(downloads, variant, zipFilename, setZipProgress);
      logDownload(zipFilename, variant === 'hires' ? 'zip-hires' : 'zip-web', null);
      toast.success('ZIP download ready');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ZIP download failed');
    } finally {
      setZipProgress(null);
    }
  };

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Delivery Manager
            </span>
            <CardDescription>Loading private client gallery…</CardDescription>
          </CardHeader>
        </Card>
        {hasMorePhotos && data && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void loadMorePhotos()}
              disabled={loadingMorePhotos}
            >
              {loadingMorePhotos
                ? 'Loading more photos...'
                : `Load more photos (${data.photos.length} of ${totalPhotos})`}
            </Button>
          </div>
        )}
      </main>
    );
  }

  if (notFound || !info) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              404
            </span>
            <CardTitle className="font-serif text-2xl font-normal">
              Gallery Not Found
            </CardTitle>
            <CardDescription>
              Please verify the share URL provided by your photographer.
            </CardDescription>
          </CardHeader>
        </Card>
        {hasMorePhotos && data && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void loadMorePhotos()}
              disabled={loadingMorePhotos}
            >
              {loadingMorePhotos
                ? 'Loading more photos...'
                : `Load more photos (${data.photos.length} of ${totalPhotos})`}
            </Button>
          </div>
        )}
      </main>
    );
  }

  if (info.expired) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {info.clientName}
            </span>
            <CardTitle className="font-serif text-2xl font-normal">{info.title}</CardTitle>
            <CardDescription>
              This gallery link has expired. Please contact the studio to request renewed access.
            </CardDescription>
          </CardHeader>
        </Card>
        {hasMorePhotos && data && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void loadMorePhotos()}
              disabled={loadingMorePhotos}
            >
              {loadingMorePhotos
                ? 'Loading more photos...'
                : `Load more photos (${data.photos.length} of ${totalPhotos})`}
            </Button>
          </div>
        )}
      </main>
    );
  }

  if (!data || !gallery) {
    return (
      <main className="relative grid min-h-screen place-items-center bg-background p-6">
        <div className="absolute right-6 top-6">
          <ThemeToggle />
        </div>
        <Card className="w-full max-w-md rounded-[24px] sf-float-shadow">
          <CardHeader>
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              {info.clientName}
            </span>
            <CardTitle className="text-3xl font-semibold tracking-[-0.02em]">
              {info.title}
            </CardTitle>
            <CardDescription>
              Enter your private gallery password to view proofs, review edits, or download final photography.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handleUnlock}>
              {unlockError ? (
                <Alert variant="destructive">
                  <AlertDescription>{unlockError}</AlertDescription>
                </Alert>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="client-pass">Gallery Password</Label>
                <Input
                  id="client-pass"
                  type="password"
                  required
                  autoFocus
                  placeholder="Enter access password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={unlocking}>
                <Lock className="size-4" /> {unlocking ? 'Unlocking…' : 'Open Gallery'}
              </Button>
            </form>
          </CardContent>
        </Card>
        {hasMorePhotos && data && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void loadMorePhotos()}
              disabled={loadingMorePhotos}
            >
              {loadingMorePhotos
                ? 'Loading more photos...'
                : `Load more photos (${data.photos.length} of ${totalPhotos})`}
            </Button>
          </div>
        )}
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
      className="min-h-screen flex flex-col bg-background text-foreground"
      onContextMenu={(e) => {
        if (!isDeliveredPhase) e.preventDefault();
      }}
    >
      <header className="sticky top-0 z-30 min-h-[64px] border-b bg-card/95 py-2.5 backdrop-blur sm:h-[72px] sm:py-0">
        <div className="sf-container flex h-full flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          <div className="min-w-0">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              {gallery.clientName}
            </span>
            <h1 className="truncate text-xl font-semibold leading-tight tracking-[-0.02em] sm:text-2xl">
              {gallery.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <ThemeToggle />
            <GalleryStatusBadge status={gallery.status} />

            {isProofingPhase ? (
              <Badge variant="outline" className="font-mono text-xs">
                {effectiveSelectedCount} / {gallery.maxSelections} selected
              </Badge>
            ) : null}

            {isReviewPhase ? (
              <Badge
                variant="outline"
                className="border-amber-200 bg-amber-50 font-mono text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
              >
                Review Round {displayRound} of {gallery.maxRevisionRounds}
              </Badge>
            ) : null}

            {gallery.status === 'PROOFING' ? (
              <Button
                size="sm"
                disabled={effectiveSelectedCount === 0}
                onClick={() => setSubmitModalOpen(true)}
              >
                <Send className="size-3.5" /> Submit Final Selection
              </Button>
            ) : null}

            {gallery.status === 'IN_REVIEW' ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canRequestRevisions || submittingAction}
                  onClick={handleSubmitRevisions}
                >
                  Submit Revision Requests
                </Button>
                <Button
                  size="sm"
                  disabled={submittingAction}
                  onClick={handleApproveGallery}
                >
                  <ShieldCheck className="size-3.5" /> Approve Final Gallery
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className="sf-container flex w-full flex-1 flex-col gap-6 py-8 pb-20">
        {gallery.branding?.showSplashCover &&
        gallery.coverThumbUrl &&
        gallery.status !== 'DRAFT' ? (
          <section className="sf-fade-up relative overflow-hidden rounded-[20px] border bg-zinc-950 text-white sf-float-shadow sm:rounded-[24px]">
            <img
              src={gallery.coverThumbUrl}
              alt={gallery.title}
              className="sf-ken-burns h-[280px] w-full object-cover opacity-45 sm:h-[380px] md:h-[420px]"
              draggable={false}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/55 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-5 sm:gap-3 sm:p-10">
              <span className="font-mono text-[11px] uppercase tracking-widest text-zinc-300 sm:text-xs">
                {gallery.branding.studioName} · {gallery.clientName}
              </span>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-5xl">
                {gallery.title}
              </h2>
              {gallery.branding.welcomeNote ? (
                <p className="max-w-2xl text-sm leading-relaxed text-zinc-200 sm:text-base">
                  {gallery.branding.welcomeNote}
                </p>
              ) : null}
              <div className="pt-2">
                <Button
                  size="sm"
                  className="rounded-full bg-white text-zinc-950 hover:bg-zinc-200"
                  onClick={() => {
                    document
                      .getElementById('gallery-workspace')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  Enter Gallery <ArrowDown className="size-3.5" />
                </Button>
              </div>
            </div>
          </section>
        ) : null}

        <div id="gallery-workspace" />
        {gallery.status === 'DRAFT' ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Gallery In Preparation</CardTitle>
              <CardDescription>
                Your photographer is preparing the stamped proofs. Check back shortly.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {gallery.status === 'SELECTION_SUBMITTED' || gallery.status === 'EDITING' ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Selection Received & Locked</CardTitle>
              <CardDescription>
                You selected {effectiveSelectedCount} photograph{effectiveSelectedCount === 1 ? '' : 's'}. The studio is now retouching your selections.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {gallery.status === 'CHANGES_REQUESTED' ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Revision Requests Sent</CardTitle>
              <CardDescription>
                Round {gallery.currentRevisionRound} of {gallery.maxRevisionRounds} feedback submitted. Your photographer will upload updated versions soon.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {gallery.status === 'IN_REVIEW' && !canRequestRevisions ? (
          <Alert>
            <AlertDescription>
              All {gallery.maxRevisionRounds} included revision round(s) have been used. Please review the latest edits and click <strong>Approve Final Gallery</strong>, or contact the studio if you need an extra round.
            </AlertDescription>
          </Alert>
        ) : null}

        {gallery.status === 'APPROVED' ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Final Gallery Approved</CardTitle>
              <CardDescription>
                Thank you! The studio is preparing your clean high-resolution and web-sized downloads.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {/* PHASE 1: STAMPED PHOTO SELECTION */}
        {isProofingPhase && gallery.status !== 'DRAFT' ? (
          <>
            {reachedCap && filterSelected ? (
              <Alert>
                <AlertDescription>
                  You've selected all {gallery.maxSelections} photos — showing only your
                  selections. Deselect one (or switch to All Proofs) to change your pick.
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={!filterSelected ? 'default' : 'outline'}
                  onClick={() => handleSetSelectedOnly(false)}
                >
                  All Proofs ({gallery.photoCount ?? photos.length})
                </Button>
                <Button
                  size="sm"
                  variant={filterSelected ? 'default' : 'outline'}
                  onClick={() => handleSetSelectedOnly(true)}
                >
                  Selected ({effectiveSelectedCount})
                </Button>
              </div>
              {gallery.selectionDeadline ? (
                <span className="font-mono text-xs text-muted-foreground">
                  Selection deadline: {gallery.selectionDeadline}
                </span>
              ) : null}
            </div>

            <section className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
              {visibleProofs.map((photo, idx) => (
                <Card
                  key={photo.id}
                  style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
                  className={cn(
                    'sf-fade-up mb-4 break-inside-avoid overflow-hidden rounded-[14px] py-0 gap-0 sf-card-shadow transition-all duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-0.5',
                    photo.isSelected && 'ring-2 ring-foreground',
                  )}
                >
                  <div
                    className="group relative cursor-zoom-in select-none overflow-hidden bg-muted"
                    onClick={() => setLightboxIndex(idx)}
                  >
                    <img
                      src={photo.thumbUrl}
                      alt={photo.originalFilename}
                      className="block h-auto w-full select-none transition-transform duration-300 group-hover:scale-[1.02]"
                      loading="lazy"
                      draggable={false}
                    />
                    {canModifySelection ? (
                      <button
                        type="button"
                        className={cn(
                          'absolute right-3 top-3 inline-flex size-9 items-center justify-center rounded-full border-2 border-white/90 text-white transition-transform duration-200 hover:scale-110 disabled:cursor-not-allowed disabled:opacity-40',
                          photo.isSelected ? 'sf-pop-in bg-foreground' : 'bg-zinc-950/60',
                        )}
                        disabled={!photo.isSelected && effectiveSelectedCount >= gallery.maxSelections}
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
                        <Check className="size-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {photo.originalFilename}
                    </span>
                    {photo.selectionNote || photo.annotations.length > 0 ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground"
                        title={photo.selectionNote ?? ''}
                      >
                        <MessageSquare className="size-3" />
                        {photo.annotations.length > 0
                          ? `${photo.annotations.length} mark(s)`
                          : 'Note'}
                      </span>
                    ) : null}
                  </div>
                </Card>
              ))}
            </section>
          </>
        ) : null}

        {/* PHASE 2: EDITED REVIEW & REVISION ROUNDS */}
        {isReviewPhase ? (
          <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {reviewPhotos.map((photo, idx) => {
              const latest = photo.versions[photo.versions.length - 1];
              const pinCount = latest?.annotations.length ?? 0;

              return (
                <Card
                  key={photo.id}
                  style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}
                  className="sf-fade-up overflow-hidden rounded-[14px] py-0 gap-0 sf-card-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-1"
                >
                  <div
                    className="group aspect-[4/3] cursor-pointer select-none overflow-hidden bg-muted"
                    onClick={() => setLightboxIndex(idx)}
                  >
                    <img
                      src={latest?.reviewUrl || photo.thumbUrl}
                      alt={photo.originalFilename}
                      className="h-full w-full select-none object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      loading="lazy"
                      draggable={false}
                    />
                  </div>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs">
                        {photo.originalFilename}
                      </span>
                      <PhotoApprovalBadge status={photo.approvalStatus} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-muted-foreground">
                        {latest ? `v${latest.versionNumber}` : 'Pending edit'} · {pinCount}{' '}
                        pin(s)
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setLightboxIndex(idx)}
                      >
                        Inspect & Pin
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </section>
        ) : null}

        {/* PHASE 3: CLEAN FINAL DELIVERY */}
        {isDeliveredPhase ? (
          data.pinRequired && !data.pinVerified ? (
            <Card className="mx-auto my-8 w-full max-w-md">
              <CardHeader>
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Final Delivery Protection
                </span>
                <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                  Enter 4-Digit Download PIN
                </CardTitle>
                <CardDescription>
                  Enter the 4-digit PIN provided by your photographer to unlock unwatermarked high-resolution and web-size downloads.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={handleVerifyPin}>
                  {pinError ? (
                    <Alert variant="destructive">
                      <AlertDescription>{pinError}</AlertDescription>
                    </Alert>
                  ) : null}
                  <Input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    required
                    className="w-36 text-center font-mono text-2xl tracking-[0.35em]"
                    placeholder="0000"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                  />
                  <Button type="submit" disabled={verifyingPin}>
                    {verifyingPin ? 'Verifying…' : 'Unlock Downloads'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Final Clean Delivery
                    </span>
                    <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                      {downloads.length} Final Photograph
                      {downloads.length === 1 ? '' : 's'} Ready
                    </CardTitle>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {hasHires ? (
                      <Button
                        disabled={Boolean(zipProgress)}
                        onClick={() => handleZipDownload('hires')}
                      >
                        <Archive className="size-4" /> Download All High-Res (.ZIP)
                      </Button>
                    ) : null}
                    {hasWeb ? (
                      <Button
                        variant="outline"
                        disabled={Boolean(zipProgress)}
                        onClick={() => handleZipDownload('web')}
                      >
                        <Archive className="size-4" /> Download All Web-Size (.ZIP)
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>

                {zipProgress ? (
                  <CardContent className="space-y-2 pt-0">
                    <div className="flex justify-between font-mono text-xs">
                      <span>
                        Packing {zipProgress.completed} / {zipProgress.total}:{' '}
                        {zipProgress.currentFilename}
                      </span>
                      <span>
                        {Math.round((zipProgress.completed / zipProgress.total) * 100)}%
                      </span>
                    </div>
                    <Progress
                      value={(zipProgress.completed / zipProgress.total) * 100}
                      className="h-2"
                    />
                  </CardContent>
                ) : null}
              </Card>

              <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {downloads.map((asset, idx) => {
                  const photo = photos.find((p) => p.id === asset.photoId);
                  const latestVer = photo?.versions[photo.versions.length - 1];
                  return (
                    <Card
                      key={asset.photoId}
                      style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                      className="sf-fade-up overflow-hidden rounded-[14px] py-0 gap-0 sf-card-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-0.5"
                    >
                      <img
                        src={latestVer?.reviewUrl || photo?.thumbUrl}
                        alt={asset.filename}
                        className="aspect-[4/3] w-full object-cover"
                      />
                      <CardContent className="space-y-2.5 p-3">
                        <div className="flex items-center justify-between font-mono text-xs">
                          <span className="truncate">{asset.filename}</span>
                          <span className="text-muted-foreground">
                            v{asset.versionNumber}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {asset.hiresUrl ? (
                            <Button asChild size="sm">
                              <a
                                href={asset.hiresUrl}
                                download
                                onClick={() =>
                                  logDownload(asset.filename, 'hires', asset.photoId)
                                }
                              >
                                <Download className="size-3.5" /> High-Res
                              </a>
                            </Button>
                          ) : null}
                          {asset.webUrl ? (
                            <Button asChild size="sm" variant="outline">
                              <a
                                href={asset.webUrl}
                                download
                                onClick={() =>
                                  logDownload(asset.filename, 'web', asset.photoId)
                                }
                              >
                                <Download className="size-3.5" /> Web-Size
                              </a>
                            </Button>
                          ) : null}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </section>
            </>
          )
        ) : null}
        {hasMorePhotos && data && (
          <div className="mt-8 flex justify-center">
            <Button
              variant="outline"
              onClick={() => void loadMorePhotos()}
              disabled={loadingMorePhotos}
            >
              {loadingMorePhotos
                ? 'Loading more photos...'
                : `Load more photos (${data.photos.length} of ${totalPhotos})`}
            </Button>
          </div>
        )}
      </main>

      <Dialog open={submitModalOpen} onOpenChange={setSubmitModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-[-0.02em]">
              Submit Final Selection
            </DialogTitle>
            <DialogDescription>
              You have selected <strong>{effectiveSelectedCount}</strong> of{' '}
              <strong>{gallery.maxSelections}</strong> allowed photographs. Once submitted, your selection will lock and the studio will begin retouching.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSubmitModalOpen(false)}>
              Keep Reviewing
            </Button>
            <Button disabled={submittingAction} onClick={handleSubmitSelection}>
              {submittingAction ? 'Submitting…' : 'Confirm & Lock Selection'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lightboxIndex !== null ? (
        <Lightbox
          photos={isProofingPhase ? visibleProofs : reviewPhotos}
          activeIndex={lightboxIndex}
          mode={isProofingPhase ? 'proofing' : 'review'}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
          canSelect={canModifySelection}
          selectedCount={effectiveSelectedCount}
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
