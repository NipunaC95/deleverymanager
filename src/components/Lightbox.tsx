import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  MessageSquarePlus,
  Trash2,
  X,
} from 'lucide-react';
import type { PhotoApprovalStatus, PhotoDTO } from '@shared/types';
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
  // Review controls
  canAnnotate?: boolean;
  canApprove?: boolean;
  onAddAnnotation?: (
    versionId: string,
    xPercent: number,
    yPercent: number,
    comment: string,
  ) => Promise<void>;
  onDeleteAnnotation?: (annotationId: string) => Promise<void>;
  onToggleResolveAnnotation?: (annotationId: string, resolved: boolean) => Promise<void>;
  onSetApproval?: (photoId: string, status: PhotoApprovalStatus) => Promise<void>;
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
  canAnnotate = false,
  canApprove = false,
  onAddAnnotation,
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

  const [draftPin, setDraftPin] = useState<{ x: number; y: number } | null>(null);
  const [pinComment, setPinComment] = useState('');
  const [submittingPin, setSubmittingPin] = useState(false);
  const [activePinId, setActivePinId] = useState<string | null>(null);

  useEffect(() => {
    setNoteDraft(photo?.selectionNote ?? '');
    const latest = photo?.versions[photo.versions.length - 1];
    setSelectedVersionId(latest?.id ?? null);
    setCompareEnabled(false);
    setDraftPin(null);
    setPinComment('');
    setActivePinId(null);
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (draftPin) {
          setDraftPin(null);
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
    draftPin,
    onClose,
    onChangeIndex,
    onToggleSelect,
  ]);

  if (!photo) return null;

  const displaySrc =
    mode === 'proofing'
      ? photo.proofUrl
      : activeVersion?.reviewUrl || photo.proofUrl;

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode === 'proofing' || !canAnnotate || !activeVersion || compareEnabled) {
      return;
    }
    const wrap = imageWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setDraftPin({ x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) });
    setPinComment('');
  };

  const handleSavePin = async () => {
    if (!draftPin || !activeVersion || !pinComment.trim() || !onAddAnnotation) return;
    setSubmittingPin(true);
    try {
      await onAddAnnotation(
        activeVersion.id,
        draftPin.x,
        draftPin.y,
        pinComment.trim(),
      );
      setDraftPin(null);
      setPinComment('');
    } finally {
      setSubmittingPin(false);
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
              {compareEnabled ? 'Exit Compare' : `Compare v${compareBaseVersion.versionNumber} / v${activeVersion?.versionNumber}`}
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
            className={`${styles.imageWrap} ${
              canAnnotate && !compareEnabled && activeVersion ? styles.annotatable : ''
            }`}
            onClick={handleStageClick}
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
            ) : null}

            {!compareEnabled &&
              activeVersion?.annotations.map((ann, idx) => (
                <button
                  key={ann.id}
                  type="button"
                  style={{ left: `${ann.xPercent}%`, top: `${ann.yPercent}%` }}
                  className={`${styles.pin} ${ann.resolved ? styles.pinResolved : ''} ${
                    activePinId === ann.id ? styles.pinActive : ''
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActivePinId(ann.id);
                  }}
                  title={ann.comment}
                >
                  {idx + 1}
                </button>
              ))}

            {!compareEnabled && draftPin ? (
              <span
                className={`${styles.pin} ${styles.pinDraft}`}
                style={{ left: `${draftPin.x}%`, top: `${draftPin.y}%` }}
              >
                +
              </span>
            ) : null}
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
                <span className={styles.sideLabel}>Selection Status</span>
                <p style={{ fontSize: '0.875rem', color: 'rgba(250,249,247,0.86)' }}>
                  {photo.isSelected
                    ? 'Included in your final selection.'
                    : 'Not yet selected.'}
                </p>
              </div>

              <div className={styles.sideSection}>
                <label htmlFor="lightbox-note" className={styles.sideLabel}>
                  Retouching / Editing Note
                </label>
                <textarea
                  id="lightbox-note"
                  className={styles.noteInput}
                  placeholder="Optional note for the photographer (e.g., soften stray hairs, crop 4x5)…"
                  value={noteDraft}
                  disabled={!canSelect}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
                {canSelect && onSaveSelectionNote ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={savingNote}
                    onClick={handleSaveNote}
                  >
                    Save Note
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

              {canAnnotate && activeVersion ? (
                <div className={styles.sideSection}>
                  <span className={styles.sideLabel}>Pin Annotations</span>
                  <p style={{ fontSize: '0.8rem', color: 'rgba(250,249,247,0.68)' }}>
                    <MessageSquarePlus
                      size={13}
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }}
                    />
                    Click anywhere on the photo to drop a retouching pin.
                  </p>
                </div>
              ) : null}

              {draftPin ? (
                <div className={styles.pinComposer}>
                  <span className={styles.sideLabel}>
                    New Pin ({draftPin.x.toFixed(0)}%, {draftPin.y.toFixed(0)}%)
                  </span>
                  <textarea
                    className={styles.noteInput}
                    placeholder="Describe the adjustment needed at this spot…"
                    value={pinComment}
                    onChange={(e) => setPinComment(e.target.value)}
                    autoFocus
                  />
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={submittingPin}
                      disabled={!pinComment.trim()}
                      onClick={handleSavePin}
                    >
                      Add Pin
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDraftPin(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className={styles.sideSection}>
                <span className={styles.sideLabel}>
                  Comments ({activeVersion?.annotations.length ?? 0})
                </span>
                {activeVersion && activeVersion.annotations.length > 0 ? (
                  <div className={styles.pinList}>
                    {activeVersion.annotations.map((ann, idx) => (
                      <div
                        key={ann.id}
                        className={`${styles.pinItem} ${
                          activePinId === ann.id ? styles.pinItemActive : ''
                        }`}
                        onClick={() => setActivePinId(ann.id)}
                      >
                        <div className={styles.pinItemHeader}>
                          <span>
                            Pin #{idx + 1} · Round {ann.revisionRound}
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
                            {mode === 'review' &&
                            canAnnotate &&
                            !ann.resolved &&
                            onDeleteAnnotation ? (
                              <button
                                type="button"
                                className={styles.pinActionLink}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onDeleteAnnotation(ann.id);
                                }}
                                aria-label="Delete pin"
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
                    No annotations on this version yet.
                  </p>
                )}
              </div>
            </>
          )}

          <div className={styles.shortcuts}>
            ← / → Navigate · {mode === 'proofing' ? 'Space Toggle Select · ' : ''}Esc Close
          </div>
        </aside>
      </div>
    </div>
  );
}
