import { createHandler, json } from 'delivery-manager-shared/http';
import { clearClientCookie } from 'delivery-manager-shared/auth';

export const handler = createHandler(async () => json({ ok: true }, 200, [clearClientCookie()]));
