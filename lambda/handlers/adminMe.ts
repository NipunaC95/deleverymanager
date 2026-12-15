import { createHandler, json, fail } from '../shared/http';
import { requireAdmin } from '../shared/auth';

export const handler = createHandler(async (req) => {
  const admin = requireAdmin(req);

  if (!admin) return fail(401, 'Authentication required');

  return json({ admin: { id: admin.id, email: admin.email } });
});
