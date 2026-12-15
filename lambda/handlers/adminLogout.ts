import { createHandler, json } from '../shared/http';

export const handler = createHandler(async (req) => {
  req.logger.info('auth.logout');

  return json({ ok: true });
});
