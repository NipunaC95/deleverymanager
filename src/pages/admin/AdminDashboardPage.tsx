import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  Copy,
  ExternalLink,
  HardDrive,
  LogOut,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { GalleryStatusBadge } from '@/components/StatusBadge';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { WatermarkPreview } from '@/components/WatermarkPreview';

const FREE_STORAGE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB Backblaze B2 / R2 Free Tier

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

interface StorageSummary {
  totalBytes: number;
  totalObjects: number;
  source: string;
}

export function AdminDashboardPage() {
  const navigate = useNavigate();

  const [admin, setAdmin] = useState<AdminRecord | null>(null);
  const [galleries, setGalleries] = useState<GalleryDTO[]>([]);
  const [storageSummary, setStorageSummary] = useState<StorageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<GalleryStatus | 'ALL'>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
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
      const res = await apiFetch<{
        galleries: GalleryDTO[];
        storageSummary?: StorageSummary;
      }>('/api/admin/galleries');
      setGalleries(res.galleries);
      if (res.storageSummary) {
        setStorageSummary(res.storageSummary);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to load galleries');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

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

  const totalStorageBytes = useMemo(
    () =>
      storageSummary?.totalBytes ??
      galleries.reduce((sum, g) => sum + (g.storageBytes ?? 0), 0),
    [storageSummary, galleries],
  );
  const storagePercent = Math.min(100, (totalStorageBytes / FREE_STORAGE_BYTES) * 100);
  const upcomingDeadlines = useMemo(() => {
    const now = Date.now();
    const sevenDays = now + 7 * 24 * 60 * 60 * 1000;
    return galleries.filter((g) => {
      const dl = g.selectionDeadline ? Date.parse(g.selectionDeadline) : NaN;
      const ex = g.expiresAt ? Date.parse(g.expiresAt) : NaN;
      return (
        (Number.isFinite(dl) && dl >= now && dl <= sevenDays) ||
        (Number.isFinite(ex) && ex >= now && ex <= sevenDays)
      );
    }).length;
  }, [galleries]);

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login', { replace: true });
  };

  const handleCopyShareLink = async (gallerySlug: string) => {
    const url = `${window.location.origin}/g/${gallerySlug}`;
    await navigator.clipboard.writeText(url);
    toast.success(`Copied client link: /g/${gallerySlug}`);
  };

  const handleDeleteGallery = async (gallery: GalleryDTO) => {
    const confirmed = window.confirm(
      `Delete "${gallery.title}" for ${gallery.clientName}? All proofs, edits, and stored files will be permanently removed.`,
    );
    if (!confirmed) return;
    try {
      await apiFetch(`/api/admin/galleries/${gallery.id}`, { method: 'DELETE' });
      setGalleries((prev) => prev.filter((g) => g.id !== gallery.id));
      toast.success('Gallery deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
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
          clientEmail: clientEmail.trim() || null,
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
      toast.success('Gallery created');
      navigate(`/admin/galleries/${res.gallery.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create gallery');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 h-[72px] border-b bg-card/95 backdrop-blur">
        <div className="sf-container flex h-full items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-7 items-center justify-center rounded-[6px] sf-graphite-surface font-mono text-xs font-semibold shadow-sm">
              DM
            </span>
            <span className="text-lg font-semibold tracking-tight">Delivery Manager</span>
            <Badge
              variant="secondary"
              className="hidden h-6 rounded-[6px] px-2 font-mono text-[11px] sm:inline-flex"
            >
              Studio Admin
            </Badge>
          </div>
          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <NotificationBell />
            {admin ? (
              <span className="hidden font-mono text-xs text-muted-foreground md:inline">
                {admin.email}
              </span>
            ) : null}
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut className="size-4" /> Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="sf-container flex w-full flex-1 flex-col gap-8 py-10 pb-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
              Client Galleries
            </span>
            <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]">
              Production & Proofing
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                className="h-10 w-64 rounded-full bg-secondary border-0 pl-9 pr-4 text-sm"
                placeholder="Search shoot or client…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as GalleryStatus | 'ALL')}
            >
              <SelectTrigger className="h-10 w-48 rounded-full bg-card">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {GALLERY_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {GALLERY_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button className="h-10 rounded-full px-4" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New Gallery
            </Button>
          </div>
        </div>

        <div className="sf-fade-up grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card className="rounded-[14px] sf-card-shadow md:col-span-2">
            <CardContent className="flex flex-col gap-3 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <HardDrive className="size-4 text-muted-foreground" />
                  <span>Cloud Object Storage Quota (10 GB Free Tier)</span>
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {formatBytes(totalStorageBytes)} / 10 GB ({storagePercent.toFixed(2)}%)
                  {storageSummary?.totalObjects
                    ? ` · ${storageSummary.totalObjects} object(s)`
                    : ''}
                </span>
              </div>
              <Progress value={storagePercent} className="h-2" />
            </CardContent>
          </Card>

          <Card className="rounded-[14px] sf-card-shadow">
            <CardContent className="flex items-center justify-between gap-3 pt-5">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <CalendarClock className="size-4 text-muted-foreground" />
                  <span>Upcoming Deadlines</span>
                </div>
                <p className="text-xs text-muted-foreground">Within the next 7 days</p>
              </div>
              <span className="font-mono text-2xl font-semibold tabular-nums">
                {upcomingDeadlines}
              </span>
            </CardContent>
          </Card>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 animate-pulse rounded-[14px] border bg-secondary" />
            ))}
          </div>
        ) : filteredGalleries.length === 0 ? (
          <Card className="rounded-[24px] py-14 text-center sf-card-shadow">
            <CardHeader>
              <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                No client galleries yet
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Create your first gallery to configure watermark stamps, selection caps, and upload proofs directly to object storage.
              </p>
              <Button className="rounded-full" onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" /> Create First Gallery
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-x-[22px] gap-y-8 md:grid-cols-2 xl:grid-cols-3">
            {filteredGalleries.map((gallery, idx) => (
              <Card
                key={gallery.id}
                style={{ animationDelay: `${Math.min(idx, 8) * 50}ms` }}
                className="sf-fade-up flex flex-col overflow-hidden rounded-[14px] p-0 gap-0 sf-card-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-1"
              >
                <Link
                  to={`/admin/galleries/${gallery.id}`}
                  className="relative aspect-[16/10] border-b bg-secondary block overflow-hidden"
                >
                  {gallery.coverThumbUrl ? (
                    <img
                      src={gallery.coverThumbUrl}
                      alt={gallery.title}
                      className="h-full w-full object-cover object-top transition-transform duration-300 hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="sf-bento-dot-bg flex h-full w-full items-center justify-center font-mono text-xs text-muted-foreground">
                      NO PROOFS UPLOADED
                    </div>
                  )}
                  {(gallery.flaggedCount ?? 0) > 0 ? (
                    <Badge
                      variant="destructive"
                      className="absolute left-2.5 top-2.5 rounded-[6px] font-mono text-[11px] shadow"
                    >
                      ! {gallery.flaggedCount} photo{gallery.flaggedCount === 1 ? '' : 's'} with requests
                    </Badge>
                  ) : null}
                </Link>

                <CardHeader className="flex-row items-start justify-between gap-3 pt-5 pb-3">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      {gallery.clientName}
                    </div>
                    <Link to={`/admin/galleries/${gallery.id}`}>
                      <CardTitle className="truncate text-lg font-semibold hover:underline">
                        {gallery.title}
                      </CardTitle>
                    </Link>
                  </div>
                  <GalleryStatusBadge status={gallery.status} />
                </CardHeader>

                <CardContent className="pb-4">
                  <div className="grid grid-cols-3 gap-2 border-y py-3">
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Photos
                      </div>
                      <div className="font-mono text-sm font-medium tabular-nums">
                        {gallery.photoCount ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Selected
                      </div>
                      <div className="font-mono text-sm font-medium tabular-nums">
                        {gallery.selectedCount ?? 0} / {gallery.maxSelections}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Revisions
                      </div>
                      <div className="font-mono text-sm font-medium tabular-nums">
                        {gallery.currentRevisionRound} / {gallery.maxRevisionRounds}
                      </div>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="mt-auto justify-between gap-2 pb-5">
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopyShareLink(gallery.slug)}
                    >
                      <Copy className="size-3.5" /> Share Link
                    </Button>
                    <Button asChild size="icon-sm" variant="ghost" title="Open client view">
                      <a href={`/g/${gallery.slug}`} target="_blank" rel="noreferrer">
                        <ExternalLink className="size-4" />
                      </a>
                    </Button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => handleDeleteGallery(gallery)}
                      aria-label={`Delete ${gallery.title}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                    <Button asChild size="sm" className="rounded-full px-4">
                      <Link to={`/admin/galleries/${gallery.id}`}>Manage</Link>
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto rounded-[14px] sf-float-shadow">
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-[-0.02em]">
              New Client Gallery
            </DialogTitle>
          </DialogHeader>

          <form id="create-gallery-form" className="space-y-4" onSubmit={handleCreateGallery}>
            {formError ? (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cg-client">Client Name</Label>
                <Input
                  id="cg-client"
                  required
                  placeholder="Clara & Julian"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cg-email">Client Email (optional, for reminders)</Label>
                <Input
                  id="cg-email"
                  type="email"
                  placeholder="clara@example.com"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cg-title">Shoot Title</Label>
              <Input
                id="cg-title"
                required
                placeholder="Autumn Editorial Lookbook"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cg-slug">Share Slug (optional)</Label>
                <Input
                  id="cg-slug"
                  placeholder="clara-autumn-editorial"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cg-password">Gallery Password</Label>
                <Input
                  id="cg-password"
                  required
                  minLength={4}
                  placeholder="Min 4 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cg-max-sel">Selection Cap</Label>
                <Input
                  id="cg-max-sel"
                  type="number"
                  min={1}
                  max={5000}
                  value={maxSelections}
                  onChange={(e) => setMaxSelections(Number(e.target.value))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cg-rev">Included Revision Rounds</Label>
                <Input
                  id="cg-rev"
                  type="number"
                  min={0}
                  max={20}
                  value={maxRevisionRounds}
                  onChange={(e) => setMaxRevisionRounds(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cg-pin">4-Digit Download PIN (optional)</Label>
                <Input
                  id="cg-pin"
                  pattern="\d{4}"
                  maxLength={4}
                  placeholder="e.g. 4829"
                  value={downloadPin}
                  onChange={(e) => setDownloadPin(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cg-deadline">Selection Deadline (optional)</Label>
                <Input
                  id="cg-deadline"
                  type="date"
                  value={selectionDeadline}
                  onChange={(e) => setSelectionDeadline(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cg-expires">Gallery Link Expiration (optional)</Label>
              <Input
                id="cg-expires"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>

            <Separator />

            <div className="space-y-3">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Default Watermark Stamp
              </span>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="cg-wm-text">Watermark Text</Label>
                    <Input
                      id="cg-wm-text"
                      value={watermarkConfig.text}
                      onChange={(e) =>
                        setWatermarkConfig((prev) => ({ ...prev, text: e.target.value }))
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="cg-wm-pos">Placement</Label>
                    <Select
                      value={watermarkConfig.position}
                      onValueChange={(v) =>
                        setWatermarkConfig((prev) => ({
                          ...prev,
                          position: v as WatermarkPosition,
                        }))
                      }
                    >
                      <SelectTrigger id="cg-wm-pos" className="w-full">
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
                      Opacity ({Math.round(watermarkConfig.opacity * 100)}%)
                    </Label>
                    <Slider
                      min={0.1}
                      max={0.9}
                      step={0.05}
                      value={[watermarkConfig.opacity]}
                      onValueChange={(vals) =>
                        setWatermarkConfig((prev) => ({
                          ...prev,
                          opacity: vals[0] ?? 0.35,
                        }))
                      }
                    />
                  </div>
                </div>

                <WatermarkPreview config={watermarkConfig} />
              </div>
            </div>
          </form>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-gallery-form" disabled={creating}>
              {creating ? 'Creating…' : 'Create Gallery'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
