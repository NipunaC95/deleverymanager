import { env } from './env';
import { rootLogger, type Logger } from './logger';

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
  payload: NotificationEvent,
  logger: Logger = rootLogger,
): Promise<void> {
  const url = env.webhookUrl();

  if (!url) return;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok)
      logger.warn('notify.webhook_non_ok', {
        event: payload.event,
        galleryId: payload.galleryId,
        status: res.status,
      });
    else
      logger.info('notify.webhook_sent', {
        event: payload.event,
        galleryId: payload.galleryId,
        status: res.status,
      });
  } catch (err) {
    logger.error('notify.webhook_failed', err, {
      event: payload.event,
      galleryId: payload.galleryId,
    });
  }
}

export async function sendResendEmail(
  opts: { to: string; subject: string; html: string },
  logger: Logger = rootLogger,
): Promise<{ sent: boolean; reason?: string }> {
  const apiKey = env.resendApiKey();

  if (!apiKey) return { sent: false, reason: 'RESEND_API_KEY is not configured' };

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.resendFrom(),
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
      }),
    });

    if (!res.ok) {
      logger.warn('notify.email_failed', { status: res.status, subject: opts.subject });

      return { sent: false, reason: `Resend API error (${res.status})` };
    }

    logger.info('notify.email_sent', { subject: opts.subject });

    return { sent: true };
  } catch (err) {
    logger.error('notify.email_error', err, { subject: opts.subject });

    return { sent: false, reason: err instanceof Error ? err.message : 'Email send failed' };
  }
}

export function runBackground(
  promise: Promise<unknown>,
  logger: Logger = rootLogger,
  taskName = 'background_task',
): void {
  void promise.catch((err) => logger.error('background.task_failed', err, { taskName }));
}
