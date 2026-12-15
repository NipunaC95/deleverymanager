import { createHandler, json } from 'delivery-manager-shared/http';

export const handler = createHandler(async () =>
  json({ ok: true, service: 'delivery-manager', timestamp: new Date().toISOString() }),
);
