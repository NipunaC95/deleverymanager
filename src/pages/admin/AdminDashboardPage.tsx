import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, ExternalLink, LogOut, Plus, Trash2 } from 'lucide-react';
import {
  DEFAULT_WATERMARK_CONFIG,
  GALLERY_STATUSES,
  GALLERY_STATUS_LABELS,
  type AdminRecord,
  type GalleryDTO,
  type GalleryStatus,
  type WatermarkConfig,
  type WatermarkPosition,
} from '@shared/types';
import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/Button';
import { GalleryStatusBadge } from '@/components/StatusBadge';
import { Modal } from '@/components/Modal';
import { NotificationBell } from '@/components/NotificationBell';
import { WatermarkPreview } from '@/components/WatermarkPreview';
import { useToast } from '@/components/Toast';
import formStyles from '@/components/FormField.module.scss';
import styles from './AdminDashboardPage.module.scss';

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [admin, setAdmin] = useState<AdminRecord | null>(null);
  const [galleries, setGalleries] = useState<GalleryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<GalleryStatus | 'ALL'>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [slug, setSlug] = useState('');
  const [password, setPassword] = useState('');
  const [maxSelections, setMaxSelections] = useState(25);
  const [maxRevisionRounds, setMaxRevisionRounds] = useState(2);
  const [downloadPin, setDownloadPin] = useState('');
  const [selectionDeadline, setSelectionDeadline] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>({
    ...DEFAULT_WATERMARK_CONFIG,
  });

  const loadData = useCallback(async () => {
    try {
      const me = await apiFetch<{ admin: AdminRecord }>('/api/admin/me');
      setAdmin(me.admin);
      const res = await apiFetch<{ galleries: GalleryDTO[] }>('/api/admin/galleries');
      setGalleries(res.galleries);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      showToast(err instanceof Error ? err.message : 'Failed to load galleries', 'error');
    } finally {
      setLoading(false);
    }
  }, [navigate, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredGalleries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return galleries.filter((g) => {
      if (statusFilter !== 'ALL' && g.status !== statusFilter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.clientName.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q)
      );
    });
  }, [galleries, search, statusFilter]);

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login', { replace: true });
  };

  const handleCopyShareLink = async (gallerySlug: string) => {
    const url = `${window.location.origin}/g/${gallerySlug}`;
    await navigator.clipboard.writeText(url);
    showToast(`Copied client link: /g/${gallerySlug}`, 'success');
  };

  const handleDeleteGallery = async (gallery: GalleryDTO) => {
    const confirmed = window.confirm(
      `Delete "${gallery.title}" for ${gallery.clientName}? All proofs, edits, and R2 files will be permanently removed.`,
    );
    if (!confirmed) return;
    try {
      await apiFetch(`/api/admin/galleries/${gallery.id}`, { method: 'DELETE' });
      setGalleries((prev) => prev.filter((g) => g.id !== gallery.id));
      showToast('Gallery deleted', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleCreateGallery = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    try {
      const res = await apiFetch<{ gallery: GalleryDTO }>('/api/admin/galleries', {
        method: 'POST',
        body: JSON.stringify({
          title,
          clientName,
          slug: slug.trim() || undefined,
          password,
          maxSelections,
          maxRevisionRounds,
          downloadPin: downloadPin.trim() || null,
          selectionDeadline: selectionDeadline || null,
          expiresAt: expiresAt || null,
          watermarkConfig,
        }),
      });
      setCreateOpen(false);
      showToast('Gallery created', 'success');
      navigate(`/admin/galleries/${res.gallery.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create gallery');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brandGroup}>
            <span className={styles.brandName}>Delivery Manager</span>
            <span className="eyebrow">Studio Admin</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <NotificationBell />
            {admin ? <span className="mono muted">{admin.email}</span> : null}
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut size={15} /> Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.toolbar}>
          <div>
            <span className="eyebrow">Client Galleries</span>
            <h1 className="display-title">Production & Proofing</h1>
          </div>

          <div className={styles.filterBar}>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search shoot or client…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className={styles.searchInput}
              style={{ minWidth: '170px' }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as GalleryStatus | 'ALL')}
            >
              <option value="ALL">All Statuses</option>
              {GALLERY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {GALLERY_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> New Gallery
            </Button>
          </div>
        </div>

        {loading ? (
          <div className={styles.grid}>
            {[1, 2, 3].map((n) => (
              <div key={n} className={styles.skeletonCard} />
            ))}
          </div>
        ) : filteredGalleries.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className="section-title">No client galleries yet</h2>
            <p className="muted">
              Create your first gallery to configure watermark stamps, selection caps, and upload proofs directly to Cloudflare R2.
            </p>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> Create First Gallery
            </Button>
          </div>
        ) : (
          <div className={styles.grid}>
            {filteredGalleries.map((gallery) => (
              <article key={gallery.id} className={styles.card}>
                <Link to={`/admin/galleries/${gallery.id}`} className={styles.cover}>
                  {gallery.coverThumbUrl ? (
                    <img
                      src={gallery.coverThumbUrl}
                      alt={gallery.title}
                      className={styles.coverImg}
                    />
                  ) : (
                    <div className={styles.coverEmpty}>NO PROOFS UPLOADED</div>
                  )}
                  {(gallery.flaggedCount ?? 0) > 0 ? (
                    <span className={styles.flaggedBanner}>
                      ! {gallery.flaggedCount} photo{gallery.flaggedCount === 1 ? '' : 's'} with requests
                    </span>
                  ) : null}
                </Link>

                <div className={styles.cardBody}>
                  <div className={styles.cardTop}>
                    <div>
                      <div className={styles.clientName}>{gallery.clientName}</div>
                      <Link to={`/admin/galleries/${gallery.id}`}>
                        <h2 className={styles.cardTitle}>{gallery.title}</h2>
                      </Link>
                    </div>
                    <GalleryStatusBadge status={gallery.status} />
                  </div>

                  <div className={styles.metaGrid}>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Photos</span>
                      <span className={styles.metaValue}>{gallery.photoCount ?? 0}</span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Selected</span>
                      <span className={styles.metaValue}>
                        {gallery.selectedCount ?? 0} / {gallery.maxSelections}
                      </span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Revisions</span>
                      <span className={styles.metaValue}>
                        {gallery.currentRevisionRound} / {gallery.maxRevisionRounds}
                      </span>
                    </div>
                  </div>

                  <div className={styles.cardActions}>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleCopyShareLink(gallery.slug)}
                        title="Copy client portal URL"
                      >
                        <Copy size={13} /> Share Link
                      </Button>
                      <a
                        href={`/g/${gallery.slug}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button size="sm" variant="ghost" title="Open client view">
                          <ExternalLink size={14} />
                        </Button>
                      </a>
                    </div>

                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteGallery(gallery)}
                        aria-label={`Delete ${gallery.title}`}
                      >
                        <Trash2 size={14} />
                      </Button>
                      <Link to={`/admin/galleries/${gallery.id}`}>
                        <Button size="sm">Manage</Button>
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Client Gallery"
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-gallery-form" loading={creating}>
              Create Gallery
            </Button>
          </>
        }
      >
        <form id="create-gallery-form" className={formStyles.form} onSubmit={handleCreateGallery}>
          {formError ? <div className={formStyles.errorBox}>{formError}</div> : null}

          <div className={formStyles.row}>
            <div className={formStyles.field}>
              <label htmlFor="cg-client" className={formStyles.label}>
                Client Name
              </label>
              <input
                id="cg-client"
                required
                className={formStyles.input}
                placeholder="Clara & Julian"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
              />
            </div>

            <div className={formStyles.field}>
              <label htmlFor="cg-title" className={formStyles.label}>
                Shoot Title
              </label>
              <input
                id="cg-title"
                required
                className={formStyles.input}
                placeholder="Autumn Editorial Lookbook"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div className={formStyles.row}>
            <div className={formStyles.field}>
              <label htmlFor="cg-slug" className={formStyles.label}>
                Share Slug (optional)
              </label>
              <input
                id="cg-slug"
                className={formStyles.input}
                placeholder="clara-autumn-editorial"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
            </div>

            <div className={formStyles.field}>
              <label htmlFor="cg-password" className={formStyles.label}>
                Gallery Password
              </label>
              <input
                id="cg-password"
                required
                minLength={4}
                className={formStyles.input}
                placeholder="Min 4 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          <div className={formStyles.row}>
            <div className={formStyles.field}>
              <label htmlFor="cg-max-sel" className={formStyles.label}>
                Selection Cap
              </label>
              <input
                id="cg-max-sel"
                type="number"
                min={1}
                max={5000}
                className={formStyles.input}
                value={maxSelections}
                onChange={(e) => setMaxSelections(Number(e.target.value))}
              />
            </div>

            <div className={formStyles.field}>
              <label htmlFor="cg-rev" className={formStyles.label}>
                Included Revision Rounds
              </label>
              <input
                id="cg-rev"
                type="number"
                min={0}
                max={20}
                className={formStyles.input}
                value={maxRevisionRounds}
                onChange={(e) => setMaxRevisionRounds(Number(e.target.value))}
              />
            </div>
          </div>

          <div className={formStyles.row}>
            <div className={formStyles.field}>
              <label htmlFor="cg-pin" className={formStyles.label}>
                4-Digit Download PIN (optional)
              </label>
              <input
                id="cg-pin"
                pattern="\d{4}"
                maxLength={4}
                className={formStyles.input}
                placeholder="e.g. 4829"
                value={downloadPin}
                onChange={(e) => setDownloadPin(e.target.value)}
              />
            </div>

            <div className={formStyles.field}>
              <label htmlFor="cg-deadline" className={formStyles.label}>
                Selection Deadline (optional)
              </label>
              <input
                id="cg-deadline"
                type="date"
                className={formStyles.input}
                value={selectionDeadline}
                onChange={(e) => setSelectionDeadline(e.target.value)}
              />
            </div>
          </div>

          <div className={formStyles.field}>
            <label htmlFor="cg-expires" className={formStyles.label}>
              Gallery Link Expiration (optional)
            </label>
            <input
              id="cg-expires"
              type="date"
              className={formStyles.input}
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-hairline)',
              paddingTop: '1rem',
              display: 'grid',
              gap: '1rem',
            }}
          >
            <span className="eyebrow">Default Watermark Stamp</span>
            <div className={formStyles.row}>
              <div className={formStyles.form}>
                <div className={formStyles.field}>
                  <label htmlFor="cg-wm-text" className={formStyles.label}>
                    Watermark Text
                  </label>
                  <input
                    id="cg-wm-text"
                    className={formStyles.input}
                    value={watermarkConfig.text}
                    onChange={(e) =>
                      setWatermarkConfig((prev) => ({ ...prev, text: e.target.value }))
                    }
                  />
                </div>

                <div className={formStyles.field}>
                  <label htmlFor="cg-wm-pos" className={formStyles.label}>
                    Placement
                  </label>
                  <select
                    id="cg-wm-pos"
                    className={formStyles.select}
                    value={watermarkConfig.position}
                    onChange={(e) =>
                      setWatermarkConfig((prev) => ({
                        ...prev,
                        position: e.target.value as WatermarkPosition,
                      }))
                    }
                  >
                    <option value="diagonal-tile">Diagonal Tile</option>
                    <option value="center">Center</option>
                    <option value="bottom-right">Bottom Right</option>
                  </select>
                </div>

                <div className={formStyles.field}>
                  <label htmlFor="cg-wm-op" className={formStyles.label}>
                    Opacity ({Math.round(watermarkConfig.opacity * 100)}%)
                  </label>
                  <input
                    id="cg-wm-op"
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.05}
                    value={watermarkConfig.opacity}
                    onChange={(e) =>
                      setWatermarkConfig((prev) => ({
                        ...prev,
                        opacity: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>

              <WatermarkPreview config={watermarkConfig} />
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
