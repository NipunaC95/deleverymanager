import { createHandler, json } from '../shared/http';
import { clearClientCookie } from '../shared/auth';

export const handler = createHandler(async () => json({ ok: true }, 200, [clearClientCookie()]));
