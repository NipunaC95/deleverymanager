import { createHandler, json } from '../shared/http';

export const handler = createHandler(async () =>
  json({ ok: true, service: 'delivery-manager', timestamp: new Date().toISOString() }),
);
