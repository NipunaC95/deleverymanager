import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { executeRetentionCleanup } from 'delivery-manager-shared/retention';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const result = await executeRetentionCleanup({ force: true, logger: req.logger });

  req.logger.info('settings.manual_cleanup_triggered', result);

  return json({ ok: true, ...result });
});
