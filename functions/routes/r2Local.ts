import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { verifyLocalR2Token } from '../lib/r2';

export const r2LocalRoutes = new Hono<AppEnv>();

r2LocalRoutes.put('/', async (c) => {
  const logger = c.get('logger');
  const token = c.req.query('token');
  if (!token) {
    logger.warn('r2_local.missing_token', { op: 'put' });
    return c.json({ error: 'Missing token' }, 400);
  }
  const payload = await verifyLocalR2Token(c.env, token);
  if (!payload || payload.op !== 'put') {
    logger.warn('r2_local.invalid_token', { op: 'put' });
    return c.json({ error: 'Invalid or expired upload token' }, 403);
  }

  if (!c.env.BUCKET) {
    logger.error('r2_local.bucket_unconfigured', undefined, { op: 'put' });
    return c.json({ error: 'Local R2 binding is not configured' }, 500);
  }

  const contentType =
    c.req.header('Content-Type') ?? payload.contentType ?? 'application/octet-stream';
  const body = await c.req.arrayBuffer();

  await c.env.BUCKET.put(payload.key, body, {
    httpMetadata: {
      contentType,
    },
  });

  return c.json({ ok: true, key: payload.key });
});

r2LocalRoutes.get('/', async (c) => {
  const logger = c.get('logger');
  const token = c.req.query('token');
  if (!token) {
    logger.warn('r2_local.missing_token', { op: 'get' });
    return c.json({ error: 'Missing token' }, 400);
  }
  const payload = await verifyLocalR2Token(c.env, token);
  if (!payload || payload.op !== 'get') {
    logger.warn('r2_local.invalid_token', { op: 'get' });
    return c.json({ error: 'Invalid or expired asset token' }, 403);
  }

  if (!c.env.BUCKET) {
    logger.error('r2_local.bucket_unconfigured', undefined, { op: 'get' });
    return c.json({ error: 'Local R2 binding is not configured' }, 500);
  }

  const object = await c.env.BUCKET.get(payload.key);
  if (!object) {
    logger.warn('r2_local.asset_not_found', { key: payload.key });
    return c.json({ error: 'Asset not found' }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('Cache-Control', 'private, max-age=300');
  if (payload.downloadFilename) {
    const safe = payload.downloadFilename.replace(/["\\]/g, '_');
    headers.set('Content-Disposition', `attachment; filename="${safe}"`);
  }

  return new Response(object.body, { headers });
});
