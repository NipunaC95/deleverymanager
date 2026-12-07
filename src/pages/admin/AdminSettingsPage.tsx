import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AdminRecord,
  AdminSettingsResponse,
  AutoDeleteMode,
} from '@shared/types';
import { apiFetch, ApiError } from '@/lib/api';
import { AdminHeader } from '@/components/AdminHeader';
import { GalleryStatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Alert, AlertDescription } from '@/components/ui/alert';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function AdminSettingsPage() {
  const navigate = useNavigate();

  const [admin, setAdmin] = useState<AdminRecord | null>(null);
  const [data, setData] = useState<AdminSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const [autoDeleteEnabled, setAutoDeleteEnabled] = useState(false);
  const [autoDeleteDays, setAutoDeleteDays] = useState(30);
  const [autoDeleteMode, setAutoDeleteMode] = useState<AutoDeleteMode>('files_only');
  const [storageQuotaGb, setStorageQuotaGb] = useState(10);

  const loadSettings = useCallback(async () => {
    try {
      const [me, res] = await Promise.all([
        apiFetch<{ admin: AdminRecord }>('/api/admin/me'),
        apiFetch<AdminSettingsResponse>('/api/admin/settings'),
      ]);
      setAdmin(me.admin);
      setData(res);
      setAutoDeleteEnabled(res.settings.autoDeleteEnabled);
      setAutoDeleteDays(res.settings.autoDeleteDays);
      setAutoDeleteMode(res.settings.autoDeleteMode);
      setStorageQuotaGb(res.settings.storageQuotaGb);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login', { replace: true });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          autoDeleteEnabled,
          autoDeleteDays,
          autoDeleteMode,
          storageQuotaGb,
        }),
      });
      toast.success('Studio settings saved');
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleRunCleanup = async () => {
    const dueCount = data?.galleries.filter((g) => g.isDue).length ?? 0;
    if (dueCount === 0) {
      toast.info('No delivered projects have reached their retention deadline yet.');
      return;
    }
    const confirmed = window.confirm(
      `Run auto-delete cleanup on ${dueCount} eligible delivered project(s) now?`,
    );
    if (!confirmed) return;

    setCleaning(true);
    try {
      const res = await apiFetch<{
        processedGalleries: number;
        deletedObjectsCount: number;
      }>('/api/admin/settings/run-cleanup', { method: 'POST' });
      toast.success(
        `Cleaned ${res.processedGalleries} project(s), deleted ${res.deletedObjectsCount} object(s).`,
      );
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setCleaning(false);
    }
  };

  const totalBytes = data?.storageSummary.totalBytes ?? 0;
  const quotaBytes = Math.max(1, storageQuotaGb) * 1024 * 1024 * 1024;
  const storagePercent = Math.min(100, (totalBytes / quotaBytes) * 100);
  const dueGalleriesCount = data?.galleries.filter((g) => g.isDue).length ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <AdminHeader adminEmail={admin?.email} onLogout={handleLogout} />

      <main className="sf-container flex w-full flex-1 flex-col gap-8 py-10 pb-24">
        <div className="sf-fade-up space-y-1">
          <span className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
            Studio Configuration
          </span>
          <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]">
            Settings & Storage
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor cloud object storage usage and configure automated post-delivery cleanup rules.
          </p>
        </div>

        {loading || !data ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="h-56 animate-pulse rounded-[14px] border bg-secondary" />
            <div className="h-56 animate-pulse rounded-[14px] border bg-secondary" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="sf-fade-up rounded-[14px] sf-card-shadow">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <HardDrive className="size-4 text-muted-foreground" />
                      <CardTitle className="text-xl font-semibold tracking-[-0.02em]">
                        Cloud Object Storage Quota (10 GB Free Tier)
                      </CardTitle>
                    </div>
                    <Badge variant="outline" className="font-mono text-[11px] uppercase">
                      {data.storageSummary.source}
                    </Badge>
                  </div>
                  <CardDescription>
                    Live bucket usage measured across your stored proofs, review versions, and clean finals.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">
                        {formatBytes(totalBytes)} used of {storageQuotaGb} GB
                      </span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {storagePercent.toFixed(2)}% · {data.storageSummary.totalObjects}{' '}
                        object(s)
                      </span>
                    </div>
                    <Progress value={storagePercent} className="h-2.5" />
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-[10px] border bg-secondary/40 p-3">
                      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Object Storage
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        {data.capabilities.storageConfigured ? 'Connected' : 'Not Configured'}
                      </div>
                    </div>
                    <div className="rounded-[10px] border bg-secondary/40 p-3">
                      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                        Email & SSO
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        {data.capabilities.googleSsoConfigured ? 'Google SSO' : 'SSO Pending'} ·{' '}
                        {data.capabilities.resendConfigured ? 'Resend On' : 'No Email'}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="sf-fade-up-delay-1 rounded-[14px] sf-card-shadow">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Clock className="size-4 text-muted-foreground" />
                    <CardTitle className="text-xl font-semibold tracking-[-0.02em]">
                      Auto-Delete After Delivery
                    </CardTitle>
                  </div>
                  <CardDescription>
                    Automatically reclaim free-tier storage after a delivered project passes its retention window (default: 30 days).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={handleSave}>
                    <label className="flex cursor-pointer items-start gap-3 rounded-[10px] border bg-secondary/40 p-3.5">
                      <Checkbox
                        checked={autoDeleteEnabled}
                        onCheckedChange={(c) => setAutoDeleteEnabled(Boolean(c))}
                        className="mt-0.5"
                      />
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium">
                          Enable automatic cleanup after project delivery
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Projects marked as DELIVERED are cleaned up automatically once the retention period expires.
                        </p>
                      </div>
                    </label>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="ret-days">Auto-Delete After (Days)</Label>
                        <Input
                          id="ret-days"
                          type="number"
                          min={1}
                          max={3650}
                          value={autoDeleteDays}
                          onChange={(e) => setAutoDeleteDays(Number(e.target.value))}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="ret-quota">Storage Quota Alert (GB)</Label>
                        <Input
                          id="ret-quota"
                          type="number"
                          min={1}
                          max={1000}
                          value={storageQuotaGb}
                          onChange={(e) => setStorageQuotaGb(Number(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Cleanup Action Mode</Label>
                      <Select
                        value={autoDeleteMode}
                        onValueChange={(v) => setAutoDeleteMode(v as AutoDeleteMode)}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="files_only">
                            Delete S3 image files only (keep gallery record & download logs)
                          </SelectItem>
                          <SelectItem value="full_gallery">
                            Delete entire project & S3 files permanently
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {dueGalleriesCount > 0 ? (
                      <Alert>
                        <ShieldAlert className="size-4" />
                        <AlertDescription>
                          {dueGalleriesCount} delivered project(s) have passed {autoDeleteDays} days and are eligible for cleanup.
                        </AlertDescription>
                      </Alert>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={saving}>
                          {saving ? 'Saving…' : 'Save Settings'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={cleaning}
                          onClick={handleRunCleanup}
                        >
                          {cleaning ? (
                            <RefreshCw className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5" />
                          )}
                          Run Cleanup Now
                        </Button>
                      </div>
                      {data.settings.lastCleanupAt ? (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          Last run: {new Date(data.settings.lastCleanupAt).toLocaleString()}
                        </span>
                      ) : null}
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>

            <Card className="sf-fade-up-delay-2 rounded-[14px] sf-card-shadow">
              <CardHeader>
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Retention & Storage Breakdown
                </span>
                <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                  Projects Storage & Auto-Delete Schedule
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.galleries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No galleries created yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Project</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Storage Used</TableHead>
                        <TableHead>Delivered On</TableHead>
                        <TableHead>Auto-Delete Status</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.galleries.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell>
                            <div className="font-medium">{item.title}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {item.clientName} · /g/{item.slug}
                            </div>
                          </TableCell>
                          <TableCell>
                            <GalleryStatusBadge status={item.status} />
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatBytes(item.storageBytes)}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {item.deliveredAt
                              ? new Date(item.deliveredAt).toLocaleDateString()
                              : '—'}
                          </TableCell>
                          <TableCell>
                            {item.archivedAt ? (
                              <Badge variant="secondary" className="font-mono text-[11px]">
                                Files Cleared
                              </Badge>
                            ) : item.isDue ? (
                              <Badge variant="destructive" className="font-mono text-[11px]">
                                Eligible Now
                              </Badge>
                            ) : item.daysRemaining !== null ? (
                              <Badge variant="outline" className="font-mono text-[11px]">
                                {autoDeleteEnabled
                                  ? `In ${item.daysRemaining} day(s)`
                                  : `Paused (${item.daysRemaining}d)`}
                              </Badge>
                            ) : (
                              <span className="font-mono text-xs text-muted-foreground">
                                Not delivered
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button asChild size="sm" variant="outline">
                              <Link to={`/admin/galleries/${item.id}`}>Manage</Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
