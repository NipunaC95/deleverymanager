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
import { Button } from './Button';
import { PhotoApprovalBadge } from './StatusBadge';
import styles from './Lightbox.module.scss';

export interface LightboxProps {
  photos: PhotoDTO[];
  activeIndex: number;
  mode: 'proofing' | 'review' | 'admin-review';
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  // Proofing controls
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
  // Review controls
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
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
    .join(' ');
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

  // Pen & Floating Box State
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
  }, [photo?.id]);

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

  // Determine whether the user can actively mark up the currently displayed image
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

  // Annotations to display on canvas:
  // In proofing mode (or admin viewing proofing): show selection-phase photo.annotations
  // In review / admin-review mode: show activeVersion.annotations AND any selection-phase photo.annotations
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
    mode === 'proofing'
      ? photo.proofUrl
      : activeVersion?.reviewUrl || photo.proofUrl;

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

    // Anchor floating comment box near the top-right or end of the drawn area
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
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${photo.originalFilename}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className={styles.topbar}>
        <div className={styles.topLeft}>
          <span className={styles.counter}>
            {activeIndex + 1} / {photos.length}
          </span>
          <span className={styles.filename}>{photo.originalFilename}</span>
          {mode !== 'proofing' ? <PhotoApprovalBadge status={photo.approvalStatus} /> : null}
        </div>

        <div className={styles.topActions}>
          {canMarkup ? (
            <div className={styles.toolGroup} role="group" aria-label="Markup tool">
              <button
                type="button"
                className={`${styles.toolBtn} ${tool === 'pen' ? styles.toolBtnActive : ''}`}
                onClick={() => setTool('pen')}
                title="Draw freehand area on photo"
              >
                <PenTool size={14} /> Pen Tool
              </button>
              <button
                type="button"
                className={`${styles.toolBtn} ${tool === 'pin' ? styles.toolBtnActive : ''}`}
                onClick={() => setTool('pin')}
                title="Click anywhere to drop a pin"
              >
                <MapPin size={14} /> Pin
              </button>
            </div>
          ) : null}

          {displayedAnnotations.length > 0 ? (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => setShowFloatingBoxes((prev) => !prev)}
            >
              {showFloatingBoxes ? <EyeOff size={14} /> : <Eye size={14} />}
              {showFloatingBoxes ? 'Hide Boxes' : `Show Boxes (${displayedAnnotations.length})`}
            </button>
          ) : null}

          {mode === 'proofing' && canSelect && onToggleSelect ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${photo.isSelected ? styles.iconBtnActive : ''}`}
              onClick={() => onToggleSelect(photo)}
            >
              <Check size={15} />
              {photo.isSelected ? 'Selected' : 'Select'} ({selectedCount}/{maxSelections})
            </button>
          ) : null}

          {mode !== 'proofing' && versions.length >= 2 && compareBaseVersion ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${compareEnabled ? styles.iconBtnActive : ''}`}
              onClick={() => setCompareEnabled((prev) => !prev)}
            >
              <Columns2 size={15} />
              {compareEnabled
                ? 'Exit Compare'
                : `Compare v${compareBaseVersion.versionNumber} / v${activeVersion?.versionNumber}`}
            </button>
          ) : null}

          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            aria-label="Close lightbox"
          >
            <X size={16} />
            Close
          </button>
        </div>
      </header>

      <div className={styles.workspace}>
        <div className={styles.stage}>
          <button
            type="button"
            className={`${styles.navArrow} ${styles.prevArrow}`}
            disabled={activeIndex <= 0}
            onClick={() => onChangeIndex(activeIndex - 1)}
            aria-label="Previous photo"
          >
            <ChevronLeft size={20} />
          </button>

          <div
            ref={imageWrapRef}
            className={`${styles.imageWrap} ${canMarkup ? styles.annotatable : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <img
              src={displaySrc}
              alt={photo.originalFilename}
              className={styles.image}
              draggable={false}
            />

            {compareEnabled && compareBaseVersion?.reviewUrl ? (
              <>
                <img
                  src={compareBaseVersion.reviewUrl}
                  alt={`Version ${compareBaseVersion.versionNumber}`}
                  className={styles.compareBase}
                  style={{ clipPath: `inset(0 ${100 - comparePercent}% 0 0)` }}
                  draggable={false}
                />
                <div
                  className={styles.compareDivider}
                  style={{ left: `${comparePercent}%` }}
                >
                  <span className={styles.compareHandle}>
                    v{compareBaseVersion.versionNumber} | v{activeVersion?.versionNumber}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={comparePercent}
                  onChange={(e) => setComparePercent(Number(e.target.value))}
                  className={styles.compareSliderInput}
                  aria-label="Before and after version comparison slider"
                />
              </>
            ) : (
              <>
                <svg
                  className={styles.svgOverlay}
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
                            className={styles.strokeHalo}
                            vectorEffect="non-scaling-stroke"
                          />
                          <path
                            d={d}
                            className={`${styles.strokeLine} ${
                              isActive ? styles.strokeLineActive : ''
                            } ${ann.resolved ? styles.strokeLineResolved : ''}`}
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
                          className={styles.strokeHalo}
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d={d}
                          className={`${styles.strokeLine} ${styles.strokeLineActive}`}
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
                        className={`${styles.pin} ${ann.resolved ? styles.pinResolved : ''} ${
                          isActive ? styles.pinActive : ''
                        }`}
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
                          className={`${styles.floatingBox} ${
                            isActive ? styles.floatingBoxActive : ''
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveAnnotationId(ann.id);
                          }}
                        >
                          <div className={styles.floatingBoxHeader}>
                            <span>
                              #{idx + 1} ·{' '}
                              {ann.revisionRound === 0
                                ? 'Selection'
                                : `Round ${ann.revisionRound}`}
                              {ann.resolved ? ' · Resolved' : ''}
                            </span>
                            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                              {mode === 'admin-review' && onToggleResolveAnnotation ? (
                                <button
                                  type="button"
                                  className={styles.pinActionLink}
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
                                  className={styles.pinActionLink}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onDeleteAnnotation!(ann.id);
                                  }}
                                  aria-label="Delete comment"
                                >
                                  <Trash2 size={12} />
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <p className={styles.floatingBoxText}>{ann.comment}</p>
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                {draftAnchor ? (
                  <>
                    <span
                      data-markup-ui="true"
                      className={`${styles.pin} ${styles.pinDraft}`}
                      style={{ left: `${draftAnchor.x}%`, top: `${draftAnchor.y}%` }}
                    >
                      +
                    </span>
                    <div
                      data-markup-ui="true"
                      style={computeFloatingBoxStyle(draftAnchor.x, draftAnchor.y)}
                      className={`${styles.floatingBox} ${styles.floatingBoxActive}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className={styles.floatingBoxHeader}>
                        <span>
                          {draftStrokes.length > 0 ? 'Marked Area Note' : 'New Pin Note'}
                        </span>
                        <button
                          type="button"
                          className={styles.pinActionLink}
                          onClick={handleDiscardDraft}
                        >
                          Discard
                        </button>
                      </div>
                      <textarea
                        className={styles.floatingInput}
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
                      <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                        <Button size="sm" variant="ghost" onClick={handleDiscardDraft}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={submittingMarkup}
                          disabled={!draftComment.trim()}
                          onClick={handleSaveMarkup}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  </>
                ) : null}
              </>
            )}
          </div>

          <button
            type="button"
            className={`${styles.navArrow} ${styles.nextArrow}`}
            disabled={activeIndex >= photos.length - 1}
            onClick={() => onChangeIndex(activeIndex + 1)}
            aria-label="Next photo"
          >
            <ChevronRight size={20} />
          </button>
        </div>

        <aside className={styles.sidebar}>
          {mode === 'proofing' ? (
            <>
              <div className={styles.sideSection}>
                <span className={styles.sideLabel}>Selection & Area Markup</span>
                {photo.isSelected ? (
                  <p style={{ fontSize: '0.84rem', color: 'rgba(250,249,247,0.86)' }}>
                    {canSelect
                      ? 'Selected! Draw directly on the photo with the Pen Tool or switch to Pin to attach floating comment boxes.'
                      : 'Included in your final selection.'}
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <p style={{ fontSize: '0.84rem', color: 'rgba(250,249,247,0.68)' }}>
                      Select this photo first to draw with the Pen Tool and leave area comments.
                    </p>
                    {canSelect && onToggleSelect ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={selectedCount >= maxSelections}
                        onClick={() => onToggleSelect(photo)}
                      >
                        <Check size={14} /> Select Photo to Comment
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>

              <div className={styles.sideSection}>
                <label htmlFor="lightbox-note" className={styles.sideLabel}>
                  General Photo Note
                </label>
                <textarea
                  id="lightbox-note"
                  className={styles.noteInput}
                  placeholder="Optional overall note (e.g., crop 4x5, black & white)…"
                  value={noteDraft}
                  disabled={!canSelect || !photo.isSelected}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
                {canSelect && photo.isSelected && onSaveSelectionNote ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={savingNote}
                    onClick={handleSaveNote}
                  >
                    Save General Note
                  </Button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              {versions.length > 0 ? (
                <div className={styles.sideSection}>
                  <span className={styles.sideLabel}>Edited Versions</span>
                  <div className={styles.versionTabs}>
                    {versions.map((ver) => (
                      <button
                        key={ver.id}
                        type="button"
                        className={`${styles.versionTab} ${
                          activeVersion?.id === ver.id ? styles.versionTabActive : ''
                        }`}
                        onClick={() => {
                          setSelectedVersionId(ver.id);
                          setCompareEnabled(false);
                        }}
                      >
                        v{ver.versionNumber}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {canApprove && onSetApproval ? (
                <div className={styles.sideSection}>
                  <span className={styles.sideLabel}>Photo Decision</span>
                  <div className={styles.approvalRow}>
                    <Button
                      size="sm"
                      variant={
                        photo.approvalStatus === 'APPROVED' ? 'primary' : 'secondary'
                      }
                      onClick={() => onSetApproval(photo.id, 'APPROVED')}
                    >
                      <Check size={14} /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant={
                        photo.approvalStatus === 'CHANGES_REQUESTED'
                          ? 'danger'
                          : 'secondary'
                      }
                      disabled={!canAnnotate}
                      onClick={() => onSetApproval(photo.id, 'CHANGES_REQUESTED')}
                    >
                      Request Edit
                    </Button>
                  </div>
                </div>
              ) : null}

              {canMarkup ? (
                <div className={styles.sideSection}>
                  <span className={styles.sideLabel}>Area Markup</span>
                  <p style={{ fontSize: '0.8rem', color: 'rgba(250,249,247,0.72)' }}>
                    Draw directly on the photo with the <strong>Pen Tool</strong> or click with <strong>Pin</strong> to open a floating comment box.
                  </p>
                </div>
              ) : null}
            </>
          )}

          <div className={styles.sideSection}>
            <span className={styles.sideLabel}>
              Area Comments ({displayedAnnotations.length})
            </span>
            {displayedAnnotations.length > 0 ? (
              <div className={styles.pinList}>
                {displayedAnnotations.map((ann, idx) => (
                  <div
                    key={ann.id}
                    className={`${styles.pinItem} ${
                      activeAnnotationId === ann.id ? styles.pinItemActive : ''
                    }`}
                    onClick={() => {
                      setActiveAnnotationId(ann.id);
                      setShowFloatingBoxes(true);
                    }}
                  >
                    <div className={styles.pinItemHeader}>
                      <span>
                        #{idx + 1} ·{' '}
                        {ann.revisionRound === 0
                          ? 'Selection'
                          : `Round ${ann.revisionRound}`}
                        {ann.strokes && ann.strokes.length > 0 ? ' · Pen Mark' : ''}
                      </span>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        {mode === 'admin-review' && onToggleResolveAnnotation ? (
                          <button
                            type="button"
                            className={styles.pinActionLink}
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
                            className={styles.pinActionLink}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteAnnotation!(ann.id);
                            }}
                            aria-label="Delete annotation"
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <p className={styles.pinComment}>{ann.comment}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: '0.8125rem', color: 'rgba(250,249,247,0.5)' }}>
                No marked areas yet.
              </p>
            )}
          </div>

          <div className={styles.shortcuts}>
            ← / → Navigate · {mode === 'proofing' ? 'Space Select · ' : ''}Esc Cancel/Close
          </div>
        </aside>
      </div>
    </div>
  );
}
