import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  MapPin,
  PenTool,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnnotationDTO,
  AnnotationPoint,
  PhotoApprovalStatus,
  PhotoDTO,
} from '@shared/types';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { PhotoApprovalBadge } from './StatusBadge';
import { cn } from '@/lib/utils';

export interface LightboxProps {
  photos: PhotoDTO[];
  activeIndex: number;
  mode: 'proofing' | 'review' | 'admin-review';
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  canSelect?: boolean;
  selectedCount?: number;
  maxSelections?: number;
  onToggleSelect?: (photo: PhotoDTO) => void;
  onSaveSelectionNote?: (photo: PhotoDTO, note: string) => Promise<void>;
  onAddPhotoAnnotation?: (
    photoId: string,
    xPercent: number,
    yPercent: number,
    comment: string,
    strokes?: AnnotationPoint[][],
  ) => Promise<void>;
  canAnnotate?: boolean;
  canApprove?: boolean;
  onAddVersionAnnotation?: (
    versionId: string,
    xPercent: number,
    yPercent: number,
    comment: string,
    strokes?: AnnotationPoint[][],
  ) => Promise<void>;
  onDeleteAnnotation?: (annotationId: string) => Promise<void>;
  onToggleResolveAnnotation?: (annotationId: string, resolved: boolean) => Promise<void>;
  onSetApproval?: (photoId: string, status: PhotoApprovalStatus) => Promise<void>;
}

function strokesToPathD(points: AnnotationPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0]!;
    return `M ${p.x} ${p.y} L ${p.x + 0.01} ${p.y + 0.01}`;
  }
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

function computeFloatingBoxStyle(xPercent: number, yPercent: number): CSSProperties {
  const style: CSSProperties = {};
  if (xPercent > 58) {
    style.right = `calc(${100 - xPercent}% + 14px)`;
  } else {
    style.left = `calc(${xPercent}% + 14px)`;
  }

  if (yPercent > 65) {
    style.bottom = `calc(${100 - yPercent}% + 8px)`;
  } else {
    style.top = `${Math.max(4, yPercent)}%`;
  }
  return style;
}

export function Lightbox({
  photos,
  activeIndex,
  mode,
  onClose,
  onChangeIndex,
  canSelect = false,
  selectedCount = 0,
  maxSelections = 0,
  onToggleSelect,
  onSaveSelectionNote,
  onAddPhotoAnnotation,
  canAnnotate = false,
  canApprove = false,
  onAddVersionAnnotation,
  onDeleteAnnotation,
  onToggleResolveAnnotation,
  onSetApproval,
}: LightboxProps) {
  const photo = photos[activeIndex];
  const imageWrapRef = useRef<HTMLDivElement | null>(null);

  const [noteDraft, setNoteDraft] = useState(photo?.selectionNote ?? '');
  const [savingNote, setSavingNote] = useState(false);

  const versions = photo?.versions ?? [];
  const latestVersion = versions[versions.length - 1];
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    latestVersion?.id ?? null,
  );
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [comparePercent, setComparePercent] = useState(50);

  const [tool, setTool] = useState<'pen' | 'pin'>('pen');
  const [showFloatingBoxes, setShowFloatingBoxes] = useState(true);
  const [isDrawing, setIsDrawing] = useState(false);
  const [draftStrokes, setDraftStrokes] = useState<AnnotationPoint[][]>([]);
  const [draftAnchor, setDraftAnchor] = useState<{ x: number; y: number } | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [submittingMarkup, setSubmittingMarkup] = useState(false);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);

  useEffect(() => {
    setNoteDraft(photo?.selectionNote ?? '');
    const latest = photo?.versions[photo.versions.length - 1];
    setSelectedVersionId(latest?.id ?? null);
    setCompareEnabled(false);
    setIsDrawing(false);
    setDraftStrokes([]);
    setDraftAnchor(null);
    setDraftComment('');
    setActiveAnnotationId(null);
  }, [photo?.id, photo?.selectionNote, photo?.versions]);

  const activeVersion = useMemo(() => {
    if (!photo || photo.versions.length === 0) return undefined;
    return (
      photo.versions.find((v) => v.id === selectedVersionId) ??
      photo.versions[photo.versions.length - 1]
    );
  }, [photo, selectedVersionId]);

  const compareBaseVersion = useMemo(() => {
    if (!photo || photo.versions.length < 2 || !activeVersion) return undefined;
    const idx = photo.versions.findIndex((v) => v.id === activeVersion.id);
    return idx > 0 ? photo.versions[idx - 1] : photo.versions[0];
  }, [photo, activeVersion]);

  const canMarkup = useMemo(() => {
    if (!photo || compareEnabled) return false;
    if (mode === 'proofing') {
      return Boolean(canSelect && photo.isSelected && onAddPhotoAnnotation);
    }
    if (mode === 'review') {
      return Boolean(canAnnotate && activeVersion && onAddVersionAnnotation);
    }
    return false;
  }, [
    photo,
    compareEnabled,
    mode,
    canSelect,
    onAddPhotoAnnotation,
    canAnnotate,
    activeVersion,
    onAddVersionAnnotation,
  ]);

  const displayedAnnotations: AnnotationDTO[] = useMemo(() => {
    if (!photo) return [];
    if (mode === 'proofing') {
      return photo.annotations ?? [];
    }
    return [...(photo.annotations ?? []), ...(activeVersion?.annotations ?? [])];
  }, [photo, mode, activeVersion]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (draftAnchor || draftStrokes.length > 0) {
          setDraftAnchor(null);
          setDraftStrokes([]);
          setDraftComment('');
          return;
        }
        onClose();
        return;
      }

      if (isTyping) return;

      if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault();
        onChangeIndex(activeIndex - 1);
      } else if (e.key === 'ArrowRight' && activeIndex < photos.length - 1) {
        e.preventDefault();
        onChangeIndex(activeIndex + 1);
      } else if (
        e.key === ' ' &&
        mode === 'proofing' &&
        canSelect &&
        photo &&
        onToggleSelect
      ) {
        e.preventDefault();
        onToggleSelect(photo);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeIndex,
    photos.length,
    mode,
    canSelect,
    photo,
    draftAnchor,
    draftStrokes.length,
    onClose,
    onChangeIndex,
    onToggleSelect,
  ]);

  if (!photo) return null;

  const displaySrc =
    mode === 'proofing' ? photo.proofUrl : activeVersion?.reviewUrl || photo.proofUrl;

  const toPercentCoords = (clientX: number, clientY: number): AnnotationPoint | null => {
    const wrap = imageWrapRef.current;
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Number(
      Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)).toFixed(2),
    );
    const y = Number(
      Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)).toFixed(2),
    );
    return { x, y };
  };

  const isOverlayUiTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('[data-markup-ui="true"]'));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canMarkup || isOverlayUiTarget(e.target)) return;
    const pt = toPercentCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'pin') {
      setDraftStrokes([]);
      setDraftAnchor(pt);
      setDraftComment('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    setDraftStrokes((prev) => [...prev, [pt]]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawing || tool !== 'pen') return;
    const pt = toPercentCoords(e.clientX, e.clientY);
    if (!pt) return;

    setDraftStrokes((prev) => {
      if (prev.length === 0) return [[pt]];
      const copy = [...prev];
      const lastStroke = copy[copy.length - 1]!;
      const prevPt = lastStroke[lastStroke.length - 1];
      if (prevPt) {
        const dist = Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y);
        if (dist < 0.35) return prev;
      }
      copy[copy.length - 1] = [...lastStroke, pt];
      return copy;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const lastStroke = draftStrokes[draftStrokes.length - 1];
    if (lastStroke && lastStroke.length > 0) {
      let maxX = 0;
      let minY = 100;
      for (const stroke of draftStrokes) {
        for (const p of stroke) {
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
        }
      }
      setDraftAnchor({
        x: Number(Math.min(96, maxX).toFixed(2)),
        y: Number(Math.max(4, minY).toFixed(2)),
      });
    }
  };

  const handleDiscardDraft = () => {
    setDraftAnchor(null);
    setDraftStrokes([]);
    setDraftComment('');
  };

  const handleSaveMarkup = async () => {
    if (!draftAnchor || !draftComment.trim()) return;
    setSubmittingMarkup(true);
    try {
      const strokesToSave = draftStrokes.length > 0 ? draftStrokes : undefined;
      if (mode === 'proofing' && onAddPhotoAnnotation) {
        await onAddPhotoAnnotation(
          photo.id,
          draftAnchor.x,
          draftAnchor.y,
          draftComment.trim(),
          strokesToSave,
        );
      } else if (mode === 'review' && activeVersion && onAddVersionAnnotation) {
        await onAddVersionAnnotation(
          activeVersion.id,
          draftAnchor.x,
          draftAnchor.y,
          draftComment.trim(),
          strokesToSave,
        );
      }
      handleDiscardDraft();
    } finally {
      setSubmittingMarkup(false);
    }
  };

  const handleSaveNote = async () => {
    if (!onSaveSelectionNote) return;
    setSavingNote(true);
    try {
      await onSaveSelectionNote(photo, noteDraft);
    } finally {
      setSavingNote(false);
    }
  };

  const canDeleteAnn = (ann: AnnotationDTO): boolean => {
    if (ann.resolved || !onDeleteAnnotation) return false;
    if (mode === 'proofing') return canSelect && ann.photoVersionId === null;
    if (mode === 'review') return canAnnotate && ann.photoVersionId !== null;
    return false;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 text-zinc-50 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${photo.originalFilename}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Badge variant="outline" className="shrink-0 border-zinc-700 font-mono text-xs text-zinc-300">
            {activeIndex + 1} / {photos.length}
          </Badge>
          <span className="max-w-[160px] truncate font-mono text-xs text-zinc-100 sm:max-w-xs sm:text-sm">
            {photo.originalFilename}
          </span>
          {mode !== 'proofing' ? <PhotoApprovalBadge status={photo.approvalStatus} /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canMarkup ? (
            <div
              className="inline-flex overflow-hidden rounded-md border border-zinc-700"
              role="group"
              aria-label="Markup tool"
            >
              <button
                type="button"
                onClick={() => setTool('pen')}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 border-r border-zinc-700 px-3 text-xs font-medium transition-colors',
                  tool === 'pen'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-200 hover:bg-zinc-800',
                )}
              >
                <PenTool className="size-3.5" /> Pen Tool
              </button>
              <button
                type="button"
                onClick={() => setTool('pin')}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-colors',
                  tool === 'pin'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-200 hover:bg-zinc-800',
                )}
              >
                <MapPin className="size-3.5" /> Pin
              </button>
            </div>
          ) : null}

          {displayedAnnotations.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              className="border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white"
              onClick={() => setShowFloatingBoxes((prev) => !prev)}
            >
              {showFloatingBoxes ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              {showFloatingBoxes
                ? 'Hide Boxes'
                : `Show Boxes (${displayedAnnotations.length})`}
            </Button>
          ) : null}

          {mode === 'proofing' && canSelect && onToggleSelect ? (
            <Button
              size="sm"
              variant={photo.isSelected ? 'secondary' : 'outline'}
              className={cn(
                !photo.isSelected &&
                  'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white',
              )}
              onClick={() => onToggleSelect(photo)}
            >
              <Check className="size-3.5" />
              {photo.isSelected ? 'Selected' : 'Select'} ({selectedCount}/{maxSelections})
            </Button>
          ) : null}

          {mode !== 'proofing' && versions.length >= 2 && compareBaseVersion ? (
            <Button
              size="sm"
              variant={compareEnabled ? 'secondary' : 'outline'}
              className={cn(
                !compareEnabled &&
                  'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white',
              )}
              onClick={() => setCompareEnabled((prev) => !prev)}
            >
              <Columns2 className="size-3.5" />
              {compareEnabled
                ? 'Exit Compare'
                : `Compare v${compareBaseVersion.versionNumber} / v${activeVersion?.versionNumber}`}
            </Button>
          ) : null}

          <Button
            size="sm"
            variant="outline"
            className="border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white"
            onClick={onClose}
          >
            <X className="size-4" /> Close
          </Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[1fr_auto] lg:grid-cols-[1fr_340px] lg:grid-rows-1">
        <div className="relative flex min-h-0 select-none items-center justify-center overflow-hidden px-3 py-2 sm:px-12 sm:py-4">
          <Button
            size="icon"
            variant="outline"
            className="absolute left-1.5 top-1/2 z-20 size-8 -translate-y-1/2 rounded-full border-zinc-700 bg-zinc-900/90 text-zinc-100 hover:bg-zinc-800 sm:left-3 sm:size-10"
            disabled={activeIndex <= 0}
            onClick={() => onChangeIndex(activeIndex - 1)}
            aria-label="Previous photo"
          >
            <ChevronLeft className="size-4 sm:size-5" />
          </Button>

          <div
            ref={imageWrapRef}
            className={cn(
              'relative inline-block max-h-full max-w-full leading-none',
              canMarkup && 'cursor-crosshair touch-none',
            )}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <img
              key={photo.id}
              src={displaySrc}
              alt={photo.originalFilename}
              className="sf-lightbox-img pointer-events-none max-h-[50vh] w-auto max-w-full select-none object-contain lg:max-h-[calc(100vh-140px)]"
              draggable={false}
            />

            {compareEnabled && compareBaseVersion?.reviewUrl ? (
              <>
                <img
                  src={compareBaseVersion.reviewUrl}
                  alt={`Version ${compareBaseVersion.versionNumber}`}
                  className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
                  style={{ clipPath: `inset(0 ${100 - comparePercent}% 0 0)` }}
                  draggable={false}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow"
                  style={{ left: `${comparePercent}%` }}
                >
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-white/50 bg-zinc-950 px-2.5 py-0.5 font-mono text-[11px] text-white">
                    v{compareBaseVersion.versionNumber} | v{activeVersion?.versionNumber}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={comparePercent}
                  onChange={(e) => setComparePercent(Number(e.target.value))}
                  className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0"
                  aria-label="Before and after version comparison slider"
                />
              </>
            ) : (
              <>
                <svg
                  className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  {displayedAnnotations.map((ann) =>
                    ann.strokes?.map((stroke, sIdx) => {
                      const d = strokesToPathD(stroke);
                      const isActive = activeAnnotationId === ann.id;
                      return (
                        <g key={`${ann.id}-${sIdx}`}>
                          <path
                            d={d}
                            fill="none"
                            stroke="rgba(20,20,19,0.75)"
                            strokeWidth="5.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path
                            d={d}
                            fill="none"
                            stroke={
                              ann.resolved
                                ? '#34d399'
                                : isActive
                                  ? '#fbbf24'
                                  : '#f59e0b'
                            }
                            strokeWidth={isActive ? '4' : '3'}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={ann.resolved ? 0.65 : 1}
                            vectorEffect="non-scaling-stroke"
                          />
                        </g>
                      );
                    }),
                  )}

                  {draftStrokes.map((stroke, idx) => {
                    const d = strokesToPathD(stroke);
                    return (
                      <g key={`draft-${idx}`}>
                        <path
                          d={d}
                          fill="none"
                          stroke="rgba(20,20,19,0.75)"
                          strokeWidth="5.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="#fbbf24"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  })}
                </svg>

                {displayedAnnotations.map((ann, idx) => {
                  const isActive = activeAnnotationId === ann.id;
                  return (
                    <div key={ann.id}>
                      <button
                        type="button"
                        data-markup-ui="true"
                        style={{ left: `${ann.xPercent}%`, top: `${ann.yPercent}%` }}
                        className={cn(
                          'absolute z-20 inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white font-mono text-xs font-bold text-white shadow-md transition-transform hover:scale-110',
                          ann.resolved ? 'bg-emerald-600' : 'bg-amber-600',
                          isActive && 'scale-125 ring-2 ring-white',
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveAnnotationId(isActive ? null : ann.id);
                          setShowFloatingBoxes(true);
                        }}
                        title={ann.comment}
                      >
                        {idx + 1}
                      </button>

                      {showFloatingBoxes ? (
                        <div
                          data-markup-ui="true"
                          style={computeFloatingBoxStyle(ann.xPercent, ann.yPercent)}
                          className={cn(
                            'sf-pop-in absolute z-20 flex w-48 select-text flex-col gap-1.5 rounded-md border bg-zinc-900/95 p-2.5 text-zinc-50 shadow-xl backdrop-blur-md sm:w-60',
                            isActive ? 'z-30 border-amber-400' : 'border-zinc-700',
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveAnnotationId(ann.id);
                          }}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                            <span>
                              #{idx + 1} ·{' '}
                              {ann.revisionRound === 0
                                ? 'Selection'
                                : `Round ${ann.revisionRound}`}
                              {ann.resolved ? ' · Resolved' : ''}
                            </span>
                            <div className="flex items-center gap-2">
                              {mode === 'admin-review' && onToggleResolveAnnotation ? (
                                <button
                                  type="button"
                                  className="underline hover:text-white"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onToggleResolveAnnotation(ann.id, !ann.resolved);
                                  }}
                                >
                                  {ann.resolved ? 'Reopen' : 'Resolve'}
                                </button>
                              ) : null}
                              {canDeleteAnn(ann) ? (
                                <button
                                  type="button"
                                  className="hover:text-red-400"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onDeleteAnnotation!(ann.id);
                                  }}
                                  aria-label="Delete comment"
                                >
                                  <Trash2 className="size-3" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <p className="text-xs leading-relaxed text-zinc-100 break-words">
                            {ann.comment}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                {draftAnchor ? (
                  <>
                    <span
                      data-markup-ui="true"
                      className="absolute z-20 inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-zinc-900 bg-white font-mono text-xs font-bold text-zinc-950 shadow-md"
                      style={{ left: `${draftAnchor.x}%`, top: `${draftAnchor.y}%` }}
                    >
                      +
                    </span>
                    <div
                      data-markup-ui="true"
                      style={computeFloatingBoxStyle(draftAnchor.x, draftAnchor.y)}
                      className="sf-pop-in absolute z-30 flex w-52 select-text flex-col gap-2 rounded-md border border-amber-400 bg-zinc-900/95 p-3 text-zinc-50 shadow-2xl backdrop-blur-md sm:w-64"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400">
                        <span>
                          {draftStrokes.length > 0 ? 'Marked Area Note' : 'New Pin Note'}
                        </span>
                        <button
                          type="button"
                          className="underline hover:text-white"
                          onClick={handleDiscardDraft}
                        >
                          Discard
                        </button>
                      </div>
                      <Textarea
                        className="min-h-16 border-zinc-700 bg-zinc-950 text-xs text-zinc-100 placeholder:text-zinc-500"
                        placeholder="Add comment for this marked area…"
                        value={draftComment}
                        onChange={(e) => setDraftComment(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveMarkup();
                          }
                        }}
                        autoFocus
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
                          onClick={handleDiscardDraft}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          disabled={!draftComment.trim() || submittingMarkup}
                          onClick={handleSaveMarkup}
                        >
                          {submittingMarkup ? 'Saving…' : 'Save'}
                        </Button>
                      </div>
                    </div>
                  </>
                ) : null}
              </>
            )}
          </div>

          <Button
            size="icon"
            variant="outline"
            className="absolute right-1.5 top-1/2 z-20 size-8 -translate-y-1/2 rounded-full border-zinc-700 bg-zinc-900/90 text-zinc-100 hover:bg-zinc-800 sm:right-3 sm:size-10"
            disabled={activeIndex >= photos.length - 1}
            onClick={() => onChangeIndex(activeIndex + 1)}
            aria-label="Next photo"
          >
            <ChevronRight className="size-4 sm:size-5" />
          </Button>
        </div>

        <aside className="flex max-h-[38vh] flex-col gap-4 overflow-y-auto border-t border-zinc-800 bg-zinc-900 p-4 sm:p-5 lg:max-h-none lg:border-l lg:border-t-0">
          {mode === 'proofing' ? (
            <>
              <div className="space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                  Selection & Area Markup
                </span>
                {photo.isSelected ? (
                  <p className="text-xs leading-relaxed text-zinc-300">
                    {canSelect
                      ? 'Selected! Draw directly on the photo with the Pen Tool or switch to Pin to attach floating comment boxes.'
                      : 'Included in your final selection.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Select this photo first to draw with the Pen Tool and leave area comments.
                    </p>
                    {canSelect && onToggleSelect ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={selectedCount >= maxSelections}
                        onClick={() => onToggleSelect(photo)}
                      >
                        <Check className="size-3.5" /> Select Photo to Comment
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="lightbox-note"
                  className="font-mono text-[11px] uppercase tracking-wider text-zinc-400"
                >
                  General Photo Note
                </label>
                <Textarea
                  id="lightbox-note"
                  className="min-h-20 border-zinc-700 bg-zinc-950 text-sm text-zinc-100 placeholder:text-zinc-500"
                  placeholder="Optional overall note (e.g., crop 4x5, black & white)…"
                  value={noteDraft}
                  disabled={!canSelect || !photo.isSelected}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
                {canSelect && photo.isSelected && onSaveSelectionNote ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={savingNote}
                    onClick={handleSaveNote}
                  >
                    {savingNote ? 'Saving…' : 'Save General Note'}
                  </Button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              {versions.length > 0 ? (
                <div className="space-y-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                    Edited Versions
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {versions.map((ver) => (
                      <Button
                        key={ver.id}
                        size="sm"
                        variant={activeVersion?.id === ver.id ? 'secondary' : 'outline'}
                        className={cn(
                          'h-7 font-mono text-xs',
                          activeVersion?.id !== ver.id &&
                            'border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800',
                        )}
                        onClick={() => {
                          setSelectedVersionId(ver.id);
                          setCompareEnabled(false);
                        }}
                      >
                        v{ver.versionNumber}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              {canApprove && onSetApproval ? (
                <div className="space-y-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                    Photo Decision
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant={
                        photo.approvalStatus === 'APPROVED' ? 'secondary' : 'outline'
                      }
                      className={cn(
                        photo.approvalStatus !== 'APPROVED' &&
                          'border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800',
                      )}
                      onClick={() => onSetApproval(photo.id, 'APPROVED')}
                    >
                      <Check className="size-3.5" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant={
                        photo.approvalStatus === 'CHANGES_REQUESTED'
                          ? 'destructive'
                          : 'outline'
                      }
                      className={cn(
                        photo.approvalStatus !== 'CHANGES_REQUESTED' &&
                          'border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800',
                      )}
                      disabled={!canAnnotate}
                      onClick={() => onSetApproval(photo.id, 'CHANGES_REQUESTED')}
                    >
                      Request Edit
                    </Button>
                  </div>
                </div>
              ) : null}

              {canMarkup ? (
                <div className="space-y-1">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                    Area Markup
                  </span>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    Draw directly on the photo with the{' '}
                    <strong className="text-zinc-200">Pen Tool</strong> or click with{' '}
                    <strong className="text-zinc-200">Pin</strong> to open a floating comment box.
                  </p>
                </div>
              ) : null}
            </>
          )}

          <div className="space-y-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              Area Comments ({displayedAnnotations.length})
            </span>
            {displayedAnnotations.length > 0 ? (
              <div className="flex flex-col gap-2">
                {displayedAnnotations.map((ann, idx) => (
                  <div
                    key={ann.id}
                    className={cn(
                      'cursor-pointer rounded-md border p-2.5 transition-colors',
                      activeAnnotationId === ann.id
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-600',
                    )}
                    onClick={() => {
                      setActiveAnnotationId(ann.id);
                      setShowFloatingBoxes(true);
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                      <span>
                        #{idx + 1} ·{' '}
                        {ann.revisionRound === 0
                          ? 'Selection'
                          : `Round ${ann.revisionRound}`}
                        {ann.strokes && ann.strokes.length > 0 ? ' · Pen Mark' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {mode === 'admin-review' && onToggleResolveAnnotation ? (
                          <button
                            type="button"
                            className="underline hover:text-white"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onToggleResolveAnnotation(ann.id, !ann.resolved);
                            }}
                          >
                            {ann.resolved ? 'Reopen' : 'Mark Resolved'}
                          </button>
                        ) : (
                          <span>{ann.resolved ? 'Resolved' : 'Open'}</span>
                        )}
                        {canDeleteAnn(ann) ? (
                          <button
                            type="button"
                            className="hover:text-red-400"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteAnnotation!(ann.id);
                            }}
                            aria-label="Delete annotation"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-100">
                      {ann.comment}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">No marked areas yet.</p>
            )}
          </div>

          <div className="mt-auto border-t border-zinc-800 pt-3 font-mono text-[11px] text-zinc-500">
            ← / → Navigate · {mode === 'proofing' ? 'Space Select · ' : ''}Esc Cancel/Close
          </div>
        </aside>
      </div>
    </div>
  );
}
