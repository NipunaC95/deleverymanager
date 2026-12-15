import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';
import { markAllNotificationsRead } from '../shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  await markAllNotificationsRead();

  return json({ ok: true });
});
