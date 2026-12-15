import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { getGallery } from 'delivery-manager-shared/db/repository';
import {
  dispatchNotificationWebhook,
  sendResendEmail,
  runBackground,
} from 'delivery-manager-shared/notify';
import { env } from 'delivery-manager-shared/env';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const gallery = await getGallery(id);

  if (!gallery) return fail(404, 'Gallery not found.');

  const origin =
    process.env.FRONTEND_ORIGIN?.replace(/\/$/, '') ||
    `https://${req.header('host') ?? 'localhost'}`;
  const shareUrl = `${origin}/g/${gallery.slug}`;
  let emailResult: { sent: boolean; reason?: string } = {
    sent: false,
    reason: 'No client email set on this gallery',
  };

  if (gallery.clientEmail) {
    emailResult = await sendResendEmail(
      {
        to: gallery.clientEmail,
        subject: `Gallery Update: ${gallery.title}`,
        html:
          `<p>Hi ${gallery.clientName},</p>` +
          `<p>Your gallery <strong>${gallery.title}</strong> (${gallery.status}) is ready for you at <a href="${shareUrl}">${shareUrl}</a>.</p>` +
          (gallery.selectionDeadline
            ? `<p>Selection deadline: <strong>${gallery.selectionDeadline}</strong></p>`
            : ''),
      },
      req.logger,
    );
  }

  runBackground(
    dispatchNotificationWebhook(
      {
        event: 'REMINDER',
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        details: { shareUrl, emailSent: emailResult.sent },
        timestamp: new Date().toISOString(),
      },
      req.logger,
    ),
    req.logger,
    'send_reminder_webhook',
  );
  req.logger.info('gallery.reminder_sent', {
    galleryId: id,
    emailSent: emailResult.sent,
    webhookConfigured: Boolean(env.webhookUrl()),
  });

  return json({
    ok: true,
    emailSent: emailResult.sent,
    emailNote: emailResult.reason ?? null,
    webhookDispatched: Boolean(env.webhookUrl()),
  });
});
