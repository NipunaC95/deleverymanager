import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { hashPassword } from 'delivery-manager-shared/crypto';
import { getGallery, updateGallery } from 'delivery-manager-shared/db/repository';
import {
  parseBrandingConfig,
  parseWatermarkConfig,
  toGalleryDTO,
} from 'delivery-manager-shared/galleryMapper';
import {
  GALLERY_STATUSES,
  VALID_ADMIN_TRANSITIONS,
  type GalleryStatus,
  type WatermarkConfig,
} from '@shared/types';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const existing = await getGallery(id);

  if (!existing) return fail(404, 'Gallery not found.');

  const body = req.json<{
    title?: string;
    clientName?: string;
    clientEmail?: string | null;
    password?: string;
    status?: GalleryStatus;
    forceStatus?: boolean;
    maxSelections?: number;
    maxRevisionRounds?: number;
    downloadPin?: string | null;
    coverPhotoId?: string | null;
    selectionDeadline?: string | null;
    expiresAt?: string | null;
    branding?: Record<string, unknown>;
    watermarkConfig?: Partial<WatermarkConfig>;
  }>();
  const updates: Record<string, unknown> = {};

  if (body.title !== undefined) {
    const t = body.title.trim();

    if (!t) return fail(400, 'Title cannot be empty.');

    updates.title = t;
  }

  if (body.clientName !== undefined) {
    const cn = body.clientName.trim();

    if (!cn) return fail(400, 'Client name cannot be empty.');

    updates.clientName = cn;
  }

  if (body.clientEmail !== undefined) updates.clientEmail = body.clientEmail?.trim() || null;

  if (body.password !== undefined && body.password.trim().length > 0) {
    if (body.password.trim().length < 4)
      return fail(400, 'Gallery password must be at least 4 characters.');

    updates.passwordHash = await hashPassword(body.password.trim());
  }

  if (body.status !== undefined) {
    if (!GALLERY_STATUSES.includes(body.status)) return fail(400, 'Invalid gallery status.');

    const cur = existing.status as GalleryStatus;

    if (
      body.status !== cur &&
      !body.forceStatus &&
      !VALID_ADMIN_TRANSITIONS[cur].includes(body.status)
    ) {
      return fail(400, `Cannot transition directly from ${cur} to ${body.status}.`);
    }

    updates.status = body.status;

    if (body.status === 'DELIVERED' && cur !== 'DELIVERED')
      updates.deliveredAt = new Date().toISOString();
  }

  if (body.maxSelections !== undefined)
    updates.maxSelections = Math.max(1, Math.min(5000, Number(body.maxSelections)));

  if (body.maxRevisionRounds !== undefined)
    updates.maxRevisionRounds = Math.max(0, Math.min(20, Number(body.maxRevisionRounds)));

  if (body.downloadPin !== undefined) {
    const pin = body.downloadPin ? body.downloadPin.trim() : null;

    if (pin && !/^\d{4}$/.test(pin)) return fail(400, 'Download PIN must be 4 digits or empty.');

    updates.downloadPin = pin;
  }

  if (body.coverPhotoId !== undefined) updates.coverPhotoId = body.coverPhotoId;

  if (body.selectionDeadline !== undefined)
    updates.selectionDeadline = body.selectionDeadline || null;

  if (body.expiresAt !== undefined) updates.expiresAt = body.expiresAt || null;

  if (body.branding !== undefined)
    updates.branding = { ...parseBrandingConfig(existing.branding), ...body.branding };

  if (body.watermarkConfig !== undefined) {
    const currentWm = parseWatermarkConfig(existing.watermarkConfig);

    updates.watermarkConfig = {
      ...currentWm,
      ...body.watermarkConfig,
      opacity: Math.max(
        0.05,
        Math.min(1, Number(body.watermarkConfig.opacity ?? currentWm.opacity)),
      ),
    };
  }

  if (Object.keys(updates).length) await updateGallery(id, updates);

  const updated = await getGallery(id);

  req.logger.info('gallery.updated', { galleryId: id, updatedFields: Object.keys(updates) });

  return json({ gallery: await toGalleryDTO(updated!, { includeDownloadPin: true }) });
});
