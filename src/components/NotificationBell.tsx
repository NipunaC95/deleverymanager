import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import type { NotificationDTO } from '@shared/types';
import { apiFetch } from '@/lib/api';
import { logger } from '@/lib/logger';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export function NotificationBell() {
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{
        notifications: NotificationDTO[];
        unreadCount: number;
      }>('/api/admin/notifications');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      logger.debug('notifications.poll_failed', {
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadNotifications();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  const handleOpenItem = async (item: NotificationDTO) => {
    if (!item.isRead) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      void apiFetch(`/api/admin/notifications/${item.id}/read`, { method: 'PATCH' });
    }
    setOpen(false);
    const targetTab = item.type === 'SELECTION_SUBMITTED' ? 'selections' : 'edits';
    navigate(`/admin/galleries/${item.galleryId}?tab=${targetTab}`);
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    await apiFetch('/api/admin/notifications/read-all', { method: 'POST' });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void loadNotifications();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          aria-label={`Notifications (${unreadCount} unread)`}
        >
          <Bell className={cn('size-4', unreadCount > 0 && 'sf-bell-ring text-amber-600 dark:text-amber-400')} />
          <span>Alerts</span>
          {unreadCount > 0 ? (
            <Badge variant="destructive" className="sf-pop-in h-5 min-w-5 px-1.5 font-mono text-[11px]">
              {unreadCount}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-[380px] max-w-[92vw] p-0 overflow-hidden">
        <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-foreground">
            Client Requests & Alerts
          </span>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 font-mono text-xs"
            disabled={unreadCount === 0}
            onClick={handleMarkAllRead}
          >
            Mark all read
          </Button>
        </div>

        <div className="max-h-[65vh] divide-y overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No client submissions yet. Selections and revision requests will appear here.
            </p>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn(
                  'flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/60',
                  !item.isRead && 'bg-amber-50/70 dark:bg-amber-950/35',
                )}
                onClick={() => handleOpenItem(item)}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold leading-snug text-foreground">
                    {item.title}
                  </span>
                  {item.flaggedPhotoCount > 0 ? (
                    <Badge variant="destructive" className="shrink-0 font-mono text-[11px]">
                      ! {item.flaggedPhotoCount} photo{item.flaggedPhotoCount === 1 ? '' : 's'}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {item.message}
                </p>
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground/80">
                  <span className="truncate">{item.galleryTitle}</span>
                  <span className="shrink-0">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
