import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import type { NotificationDTO } from '@shared/types';
import { apiFetch } from '@/lib/api';
import styles from './NotificationBell.module.scss';

export function NotificationBell() {
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement | null>(null);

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
    } catch {
      // Ignore transient errors while polling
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

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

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
    <div ref={wrapRef} className={styles.wrap}>
      <button
        type="button"
        className={styles.bellBtn}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
      >
        <Bell size={15} />
        <span>Alerts</span>
        {unreadCount > 0 ? <span className={styles.countBadge}>{unreadCount}</span> : null}
      </button>

      {open ? (
        <section className={styles.panel} aria-label="Client submission notifications">
          <div className={styles.panelHeader}>
            <span className={styles.panelTitle}>Client Requests & Alerts</span>
            <button
              type="button"
              className={styles.markAllBtn}
              disabled={unreadCount === 0}
              onClick={handleMarkAllRead}
            >
              Mark all read
            </button>
          </div>

          <div className={styles.list}>
            {notifications.length === 0 ? (
              <p className={styles.empty}>
                No client submissions yet. Selections and revision requests will appear here.
              </p>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`${styles.item} ${!item.isRead ? styles.itemUnread : ''}`}
                  onClick={() => handleOpenItem(item)}
                >
                  <div className={styles.itemTop}>
                    <span className={styles.itemTitle}>{item.title}</span>
                    {item.flaggedPhotoCount > 0 ? (
                      <span className={styles.flagPill}>
                        ! {item.flaggedPhotoCount} photo{item.flaggedPhotoCount === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </div>
                  <p className={styles.itemMessage}>{item.message}</p>
                  <div className={styles.itemMeta}>
                    <span>{item.galleryTitle}</span>
                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
