import type { Env } from '../types';

export interface NotificationEvent {
  event: 'SELECTION_SUBMITTED' | 'REVISION_REQUESTED' | 'GALLERY_APPROVED' | 'REMINDER';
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

export async function sendResendEmail(
  env: Env,
  options: {
    to: string;
    subject: string;
    html: string;
  },
): Promise<{ sent: boolean; reason?: string }> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.RESEND_FROM_EMAIL?.trim() || 'Delivery Manager <onboarding@resend.dev>';
  if (!apiKey) {
    return { sent: false, reason: 'RESEND_API_KEY is not configured' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [options.to],
        subject: options.subject,
        html: options.html,
      }),
    });
    if (!res.ok) {
      return { sent: false, reason: `Resend API error (${res.status})` };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : 'Email send failed',
    };
  }
}
