import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { updateSettings } from 'delivery-manager-shared/db/repository';
import { getOrCreateStudioSettings } from 'delivery-manager-shared/retention';
import type { AutoDeleteMode } from '@shared/types';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  await getOrCreateStudioSettings();

  const body = req.json<{
    autoDeleteEnabled?: boolean;
    autoDeleteDays?: number;
    autoDeleteMode?: AutoDeleteMode;
    storageQuotaGb?: number;
  }>();
  const updates: Record<string, unknown> = {};

  if (body.autoDeleteEnabled !== undefined)
    updates.autoDeleteEnabled = Boolean(body.autoDeleteEnabled);

  if (body.autoDeleteDays !== undefined) {
    const days = Math.round(Number(body.autoDeleteDays));

    if (!Number.isFinite(days) || days < 1 || days > 3650)
      return fail(400, 'Retention days must be between 1 and 3650.');

    updates.autoDeleteDays = days;
  }

  if (body.autoDeleteMode !== undefined) {
    if (body.autoDeleteMode !== 'files_only' && body.autoDeleteMode !== 'full_gallery')
      return fail(400, 'Invalid auto-delete mode.');

    updates.autoDeleteMode = body.autoDeleteMode;
  }

  if (body.storageQuotaGb !== undefined) {
    const gb = Math.round(Number(body.storageQuotaGb));

    if (!Number.isFinite(gb) || gb < 1 || gb > 1000)
      return fail(400, 'Storage quota must be between 1 and 1000 GB.');

    updates.storageQuotaGb = gb;
  }

  await updateSettings(updates);

  const settings = await getOrCreateStudioSettings();

  req.logger.info('settings.updated', {
    autoDeleteEnabled: settings.autoDeleteEnabled,
    autoDeleteDays: settings.autoDeleteDays,
    autoDeleteMode: settings.autoDeleteMode,
    storageQuotaGb: settings.storageQuotaGb,
  });

  return json({ settings });
});
