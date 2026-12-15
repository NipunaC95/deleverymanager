import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import { executeRetentionCleanup } from '../shared/retention';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const result = await executeRetentionCleanup({ force: true, logger: req.logger });

  req.logger.info('settings.manual_cleanup_triggered', result);

  return json({ ok: true, ...result });
});
