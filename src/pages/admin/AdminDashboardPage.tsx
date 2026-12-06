import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, ExternalLink, LogOut, Plus, Trash2 } from 'lucide-react';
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
import { GalleryStatusBadge } from '@/components/StatusBadge';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { WatermarkPreview } from '@/components/WatermarkPreview';

export function AdminDashboardPage() {
  const navigate = useNavigate();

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
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-2xl tracking-tight">Delivery Manager</span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Studio Admin
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <NotificationBell />
            {admin ? (
              <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
                {admin.email}
              </span>
            ) : null}
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut className="size-4" /> Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-5 py-8 pb-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Client Galleries
            </span>
            <h1 className="font-serif text-4xl tracking-tight">Production & Proofing</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Input
              type="search"
              className="w-60"
              placeholder="Search shoot or client…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as GalleryStatus | 'ALL')}
            >
              <SelectTrigger className="w-48">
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
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New Gallery
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 animate-pulse rounded-lg border bg-muted" />
            ))}
          </div>
        ) : filteredGalleries.length === 0 ? (
          <Card className="py-12 text-center">
            <CardHeader>
              <CardTitle className="font-serif text-2xl font-normal">
                No client galleries yet
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Create your first gallery to configure watermark stamps, selection caps, and upload proofs directly to object storage.
              </p>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" /> Create First Gallery
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredGalleries.map((gallery) => (
              <Card key={gallery.id} className="flex flex-col overflow-hidden py-0 gap-0">
                <Link
                  to={`/admin/galleries/${gallery.id}`}
                  className="relative aspect-[16/10] border-b bg-muted block overflow-hidden"
                >
                  {gallery.coverThumbUrl ? (
                    <img
                      src={gallery.coverThumbUrl}
                      alt={gallery.title}
                      className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center font-mono text-xs text-muted-foreground">
                      NO PROOFS UPLOADED
                    </div>
                  )}
                  {(gallery.flaggedCount ?? 0) > 0 ? (
                    <Badge
                      variant="destructive"
                      className="absolute left-2.5 top-2.5 font-mono text-[11px] shadow"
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
                      <CardTitle className="truncate font-serif text-2xl font-normal hover:underline">
                        {gallery.title}
                      </CardTitle>
                    </Link>
                  </div>
                  <GalleryStatusBadge status={gallery.status} />
                </CardHeader>

                <CardContent className="pb-4">
                  <div className="grid grid-cols-3 gap-2 border-y py-3">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Photos
                      </div>
                      <div className="font-mono text-sm font-medium">
                        {gallery.photoCount ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Selected
                      </div>
                      <div className="font-mono text-sm font-medium">
                        {gallery.selectedCount ?? 0} / {gallery.maxSelections}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Revisions
                      </div>
                      <div className="font-mono text-sm font-medium">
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
                    <Button asChild size="sm">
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
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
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
                <Label htmlFor="cg-title">Shoot Title</Label>
                <Input
                  id="cg-title"
                  required
                  placeholder="Autumn Editorial Lookbook"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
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
