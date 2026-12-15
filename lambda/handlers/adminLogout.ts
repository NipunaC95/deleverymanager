import { createHandler, json } from 'delivery-manager-shared/http';

export const handler = createHandler(async (req) => {
  req.logger.info('auth.logout');

  return json({ ok: true });
});
