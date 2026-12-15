import { apiFetch } from './client';
import type { NotificationDTO } from '@shared/types';

export interface ListNotificationsResponse {
  notifications: NotificationDTO[];
  unreadCount: number;
}

export async function listNotifications(): Promise<ListNotificationsResponse> {
  return apiFetch<ListNotificationsResponse>('/api/admin/notifications');
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await apiFetch(`/api/admin/notifications/${notificationId}/read`, { method: 'PATCH' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiFetch('/api/admin/notifications/read-all', { method: 'POST' });
}
