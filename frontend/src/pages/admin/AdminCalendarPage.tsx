import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AdminRecord, GalleryDTO } from '@shared/types';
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
import { cn } from '@/lib/utils';

type CalendarEventKind = 'deadline' | 'expires' | 'delivered' | 'created';

interface CalendarEvent {
  id: string;
  dateKey: string; // YYYY-MM-DD
  kind: CalendarEventKind;
  label: string;
  gallery: GalleryDTO;
}

const EVENT_META: Record<
  CalendarEventKind,
  { label: string; pillClass: string; dotClass: string }
> = {
  deadline: {
    label: 'Selection Deadline',
    pillClass:
      'border-[#edd7c4] bg-[#f8ece2] text-[#a84e0b] dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    dotClass: 'bg-[#a84e0b] dark:bg-amber-400',
  },
  expires: {
    label: 'Link Expires',
    pillClass:
      'border-[#f2c8d6] bg-[#ffe9f1] text-[#b4321b] dark:border-red-800 dark:bg-red-950/60 dark:text-red-300',
    dotClass: 'bg-[#b4321b] dark:bg-red-400',
  },
  delivered: {
    label: 'Delivered',
    pillClass:
      'border-[#c4dfd1] bg-[#e4f1ea] text-[#147046] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    dotClass: 'bg-[#147046] dark:bg-emerald-400',
  },
  created: {
    label: 'Project Created',
    pillClass:
      'border-[#cfd9f5] bg-[#e9edf8] text-[#1f4fd6] dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
    dotClass: 'bg-[#1f4fd6] dark:bg-blue-400',
  },
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toDateKey(input: string | Date): string | null {
  if (input instanceof Date) {
    const y = input.getFullYear();
    const m = String(input.getMonth() + 1).padStart(2, '0');
    const d = String(input.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const isoMatch = input.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch?.[1]) return isoMatch[1];
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  return toDateKey(parsed);
}

function buildMonthGrid(year: number, monthIndex: number): Array<{ date: Date; inMonth: boolean }> {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - startOffset);

  const cells: Array<{ date: Date; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push({
      date: d,
      inMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function AdminCalendarPage() {
  const navigate = useNavigate();

  const [admin, setAdmin] = useState<AdminRecord | null>(null);
  const [galleries, setGalleries] = useState<GalleryDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const todayKey = useMemo(() => toDateKey(new Date())!, []);
  const [cursorMonth, setCursorMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [kindFilter, setKindFilter] = useState<CalendarEventKind | 'ALL'>('ALL');

  const loadData = useCallback(async () => {
    try {
      const [me, res] = await Promise.all([
        apiFetch<{ admin: AdminRecord }>('/api/admin/me'),
        apiFetch<{ galleries: GalleryDTO[] }>('/api/admin/galleries'),
      ]);
      setAdmin(me.admin);
      setGalleries(res.galleries);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login', { replace: true });
  };

  const allEvents = useMemo<CalendarEvent[]>(() => {
    const events: CalendarEvent[] = [];
    for (const g of galleries) {
      if (g.selectionDeadline) {
        const key = toDateKey(g.selectionDeadline);
        if (key) {
          events.push({
            id: `${g.id}-deadline`,
            dateKey: key,
            kind: 'deadline',
            label: `Deadline · ${g.title}`,
            gallery: g,
          });
        }
      }
      if (g.expiresAt) {
        const key = toDateKey(g.expiresAt);
        if (key) {
          events.push({
            id: `${g.id}-expires`,
            dateKey: key,
            kind: 'expires',
            label: `Expires · ${g.title}`,
            gallery: g,
          });
        }
      }
      if (g.deliveredAt) {
        const key = toDateKey(g.deliveredAt);
        if (key) {
          events.push({
            id: `${g.id}-delivered`,
            dateKey: key,
            kind: 'delivered',
            label: `Delivered · ${g.title}`,
            gallery: g,
          });
        }
      }
      const createdKey = toDateKey(g.createdAt);
      if (createdKey) {
        events.push({
          id: `${g.id}-created`,
          dateKey: createdKey,
          kind: 'created',
          label: `Created · ${g.title}`,
          gallery: g,
        });
      }
    }
    return events;
  }, [galleries]);

  const filteredEvents = useMemo(
    () =>
      kindFilter === 'ALL'
        ? allEvents
        : allEvents.filter((e) => e.kind === kindFilter),
    [allEvents, kindFilter],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const list = map.get(ev.dateKey) ?? [];
      list.push(ev);
      map.set(ev.dateKey, list);
    }
    return map;
  }, [filteredEvents]);

  const monthCells = useMemo(
    () => buildMonthGrid(cursorMonth.getFullYear(), cursorMonth.getMonth()),
    [cursorMonth],
  );

  const monthLabel = cursorMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDateKey) ?? [],
    [eventsByDate, selectedDateKey],
  );

  const upcomingDeadlines = useMemo(() => {
    return allEvents
      .filter(
        (ev) =>
          (ev.kind === 'deadline' || ev.kind === 'expires') && ev.dateKey >= todayKey,
      )
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [allEvents, todayKey]);

  const shiftMonth = (delta: number) => {
    setCursorMonth(
      (prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1),
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <AdminHeader adminEmail={admin?.email} onLogout={handleLogout} />

      <main className="sf-container flex w-full flex-1 flex-col gap-6 py-8 pb-20 sm:py-10">
        <div className="sf-fade-up flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">
              Schedule & Milestones
            </span>
            <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]">
              Studio Calendar
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['ALL', 'All Events'],
                ['deadline', 'Deadlines'],
                ['expires', 'Expirations'],
                ['delivered', 'Delivered'],
                ['created', 'Created'],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={kindFilter === key ? 'default' : 'outline'}
                className="rounded-full"
                onClick={() => setKindFilter(key)}
              >
                {key !== 'ALL' ? (
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      EVENT_META[key].dotClass,
                    )}
                  />
                ) : null}
                {label}
              </Button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="h-[520px] animate-pulse rounded-[14px] border bg-secondary" />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
            <Card className="sf-fade-up overflow-hidden rounded-[14px] sf-card-shadow">
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b pb-4">
                <div className="flex items-center gap-2.5">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  <CardTitle className="text-xl font-semibold tracking-[-0.02em]">
                    {monthLabel}
                  </CardTitle>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="icon-sm"
                    variant="outline"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const now = new Date();
                      setCursorMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                      setSelectedDateKey(todayKey);
                    }}
                  >
                    Today
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                <div className="grid grid-cols-7 border-b bg-secondary/50 text-center font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  {WEEKDAYS.map((day) => (
                    <div key={day} className="py-2.5">
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 divide-x divide-y">
                  {monthCells.map(({ date, inMonth }) => {
                    const key = toDateKey(date)!;
                    const dayEvents = eventsByDate.get(key) ?? [];
                    const isToday = key === todayKey;
                    const isSelected = key === selectedDateKey;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedDateKey(key)}
                        className={cn(
                          'flex min-h-[72px] flex-col items-stretch gap-1 p-1.5 text-left transition-colors hover:bg-secondary/50 sm:min-h-[108px] sm:p-2',
                          !inMonth && 'bg-muted/35 text-muted-foreground/60',
                          isSelected && 'bg-secondary/80 ring-2 ring-inset ring-primary/60',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={cn(
                              'inline-flex size-6 items-center justify-center rounded-full font-mono text-xs tabular-nums',
                              isToday && 'bg-primary font-semibold text-primary-foreground',
                            )}
                          >
                            {date.getDate()}
                          </span>
                          {dayEvents.length > 0 ? (
                            <span className="font-mono text-[10px] text-muted-foreground sm:hidden">
                              {dayEvents.length}
                            </span>
                          ) : null}
                        </div>

                        <div className="hidden flex-col gap-1 sm:flex">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <span
                              key={ev.id}
                              className={cn(
                                'truncate rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium leading-tight',
                                EVENT_META[ev.kind].pillClass,
                              )}
                              title={ev.label}
                            >
                              {ev.label}
                            </span>
                          ))}
                          {dayEvents.length > 3 ? (
                            <span className="px-1 font-mono text-[10px] text-muted-foreground">
                              +{dayEvents.length - 3} more
                            </span>
                          ) : null}
                        </div>

                        {dayEvents.length > 0 ? (
                          <div className="mt-auto flex flex-wrap gap-1 sm:hidden">
                            {dayEvents.slice(0, 4).map((ev) => (
                              <span
                                key={ev.id}
                                className={cn(
                                  'size-1.5 rounded-full',
                                  EVENT_META[ev.kind].dotClass,
                                )}
                              />
                            ))}
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <div className="flex flex-col gap-6">
              <Card className="sf-fade-up-delay-1 rounded-[14px] sf-card-shadow">
                <CardHeader>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    Selected Date
                  </span>
                  <CardTitle className="text-xl font-semibold tracking-[-0.02em]">
                    {new Date(`${selectedDateKey}T00:00:00`).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </CardTitle>
                  <CardDescription>
                    {selectedDayEvents.length} event
                    {selectedDayEvents.length === 1 ? '' : 's'} scheduled
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {selectedDayEvents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No project milestones on this date. Select another day or inspect upcoming deadlines below.
                    </p>
                  ) : (
                    selectedDayEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="sf-pop-in space-y-2 rounded-[10px] border bg-secondary/40 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant="outline"
                            className={cn(
                              'rounded-[6px] text-[11px]',
                              EVENT_META[ev.kind].pillClass,
                            )}
                          >
                            {EVENT_META[ev.kind].label}
                          </Badge>
                          <GalleryStatusBadge status={ev.gallery.status} />
                        </div>
                        <div>
                          <div className="font-medium">{ev.gallery.title}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {ev.gallery.clientName} · {ev.gallery.selectedCount ?? 0}/
                            {ev.gallery.maxSelections} selected
                          </div>
                        </div>
                        <Button asChild size="sm" variant="outline" className="w-full">
                          <Link to={`/admin/galleries/${ev.gallery.id}`}>
                            Open Project <ArrowRight className="size-3.5" />
                          </Link>
                        </Button>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="sf-fade-up-delay-2 rounded-[14px] sf-card-shadow">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Clock className="size-4 text-muted-foreground" />
                    <CardTitle className="text-lg font-semibold tracking-[-0.02em]">
                      Upcoming Deadlines & Expirations
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {upcomingDeadlines.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No upcoming selection deadlines or link expirations set.
                    </p>
                  ) : (
                    upcomingDeadlines.slice(0, 8).map((ev) => (
                      <Link
                        key={ev.id}
                        to={`/admin/galleries/${ev.gallery.id}`}
                        className="flex items-center justify-between gap-3 rounded-[10px] border p-2.5 transition-colors hover:bg-secondary/60"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">
                            {ev.gallery.title}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {EVENT_META[ev.kind].label} · {ev.gallery.clientName}
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            'shrink-0 font-mono text-[11px]',
                            EVENT_META[ev.kind].pillClass,
                          )}
                        >
                          {ev.dateKey}
                        </Badge>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
