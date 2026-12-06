import type { Env } from '../types';

export interface NotificationEvent {
  event: 'SELECTION_SUBMITTED' | 'REVISION_REQUESTED' | 'GALLERY_APPROVED';
  galleryId: string;
  slug: string;
  title: string;
  clientName: string;
  details?: Record<string, unknown>;
  timestamp: string;
}

export async function dispatchNotificationWebhook(
  env: Env,
  payload: NotificationEvent,
): Promise<void> {
  const webhookUrl = env.NOTIFICATION_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Best-effort non-blocking notification
  }
}
