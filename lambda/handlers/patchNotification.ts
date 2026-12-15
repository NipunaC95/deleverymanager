import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import { markNotificationRead } from '../shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  await markNotificationRead(req.param('id'));

  return json({ ok: true });
});
