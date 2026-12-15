import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { hashPassword } from 'delivery-manager-shared/crypto';
import { createGallery, getGalleryBySlug, getGallery } from 'delivery-manager-shared/db/repository';
import { toGalleryDTO } from 'delivery-manager-shared/galleryMapper';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type GalleryBrandingConfig,
  type WatermarkConfig,
} from '@shared/types';

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/, '')
    .slice(0, 60);

  return base || `gallery-${crypto.randomUUID().slice(0, 6)}`;
}

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const body = req.json<{
    title?: string;
    clientName?: string;
    clientEmail?: string | null;
    slug?: string;
    password?: string;
    maxSelections?: number;
    maxRevisionRounds?: number;
    downloadPin?: string | null;
    selectionDeadline?: string | null;
    expiresAt?: string | null;
    branding?: Partial<GalleryBrandingConfig>;
    watermarkConfig?: Partial<WatermarkConfig>;
  }>();
  const title = body.title?.trim() ?? '';
  const clientName = body.clientName?.trim() ?? '';
  const password = body.password?.trim() ?? '';

  if (!title || !clientName || password.length < 4)
    return fail(400, 'Title, client name, and gallery password (min 4 chars) are required.');

  let slug = slugify(body.slug?.trim() || `${clientName}-${title}`);

  if (await getGalleryBySlug(slug)) slug = `${slug}-${crypto.randomUUID().slice(0, 4)}`;

  const downloadPin = body.downloadPin?.trim() ? body.downloadPin.trim() : null;

  if (downloadPin && !/^\d{4}$/.test(downloadPin))
    return fail(400, 'Download PIN must be a 4-digit code.');

  const watermarkConfig: WatermarkConfig = {
    ...DEFAULT_WATERMARK_CONFIG,
    ...body.watermarkConfig,
    opacity: Math.max(0.05, Math.min(1, Number(body.watermarkConfig?.opacity ?? 0.35))),
  };
  const branding: GalleryBrandingConfig = { ...DEFAULT_BRANDING_CONFIG, ...body.branding };
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  let created;

  try {
    created = await createGallery({
      id,
      slug,
      title,
      clientName,
      clientEmail: body.clientEmail?.trim() || null,
      passwordHash: await hashPassword(password),
      status: 'DRAFT',
      maxSelections: Math.max(1, Math.min(5000, Number(body.maxSelections ?? 25))),
      maxRevisionRounds: Math.max(0, Math.min(20, Number(body.maxRevisionRounds ?? 2))),
      currentRevisionRound: 0,
      downloadPin,
      coverPhotoId: null,
      selectionDeadline: body.selectionDeadline || null,
      expiresAt: body.expiresAt || null,
      storageBytes: 0,
      branding,
      watermarkConfig,
      deliveredAt: null,
      archivedAt: null,
      createdAt,
      photoCount: 0,
      selectedCount: 0,
      flaggedCount: 0,
    });
  } catch (err) {
    req.logger.error('gallery.create_failed', err, { slug });

    if (err instanceof Error && /TransactionCanceled|ConditionalCheckFailed/i.test(err.message)) {
      return fail(409, 'A gallery with this slug already exists.');
    }

    throw err;
  }

  req.logger.info('gallery.created', { galleryId: id, slug });

  const fresh = (await getGallery(id)) ?? created;

  return json(
    {
      gallery: await toGalleryDTO(fresh, {
        includeDownloadPin: true,
        photoCount: 0,
        selectedCount: 0,
      }),
    },
    201,
  );
});
