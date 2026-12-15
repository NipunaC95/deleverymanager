import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import { listGalleries } from '../shared/db/repository';
import { getLiveStorageUsage, isStorageConfigured } from '../shared/storage';
import { computeGalleryRetention, getOrCreateStudioSettings } from '../shared/retention';
import { env } from '../shared/env';
import type { GalleryStatus, RetentionGalleryItem } from '@shared/types';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const settings = await getOrCreateStudioSettings();
  const [galleryRows, liveStorage] = await Promise.all([
    listGalleries(),
    getLiveStorageUsage(undefined, req.logger).catch(() => null),
  ]);
  const items: RetentionGalleryItem[] = galleryRows.map((g) => {
    const retention = computeGalleryRetention(g, settings);

    return {
      id: g.id,
      slug: g.slug,
      title: g.title,
      clientName: g.clientName,
      status: g.status as GalleryStatus,
      storageBytes: liveStorage ? (liveStorage.bytesByGallery[g.id] ?? 0) : (g.storageBytes ?? 0),
      deliveredAt: g.deliveredAt,
      archivedAt: g.archivedAt,
      deleteAfterAt: retention.deleteAfterAt,
      daysRemaining: retention.daysRemaining,
      isDue: retention.isDue,
    };
  });
  const fallbackBytes = items.reduce((s, g) => s + g.storageBytes, 0);

  return json({
    settings,
    storageSummary: {
      totalBytes: liveStorage?.totalBytes ?? fallbackBytes,
      totalObjects: liveStorage?.totalObjects ?? 0,
      source: liveStorage?.source ?? 'dynamodb-estimate',
    },
    galleries: items,
    capabilities: {
      storageConfigured: isStorageConfigured(),
      googleSsoConfigured: Boolean(process.env.COGNITO_DOMAIN?.trim()),
      cognitoConfigured: Boolean(process.env.COGNITO_DOMAIN?.trim()),
      resendConfigured: Boolean(env.resendApiKey()),
      webhookConfigured: Boolean(env.webhookUrl()),
    },
  });
});
