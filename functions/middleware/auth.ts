import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { getJwtSecret, signJwt, verifyJwt } from '../lib/crypto';

export const ADMIN_COOKIE_NAME = 'atelier_admin_session';
export const CLIENT_COOKIE_NAME = 'atelier_client_session';

const ADMIN_SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
const CLIENT_SESSION_TTL = 60 * 60 * 24 * 3; // 3 days

interface AdminJwtPayload {
  role: 'admin';
  sub: string;
  email: string;
}

interface ClientJwtPayload {
  role: 'client';
  galleryId: string;
  slug: string;
  pinVerified: boolean;
}

function isSecureRequest(c: Context): boolean {
  const url = new URL(c.req.url);
  return url.protocol === 'https:';
}

export const attachDb: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('db', drizzle(c.env.DB, { schema }));
  await next();
};

export async function issueAdminCookie(
  c: Context<AppEnv>,
  admin: { id: string; email: string },
): Promise<void> {
  const token = await signJwt<AdminJwtPayload>(
    { role: 'admin', sub: admin.id, email: admin.email },
    getJwtSecret(c.env.JWT_SECRET),
    ADMIN_SESSION_TTL,
  );
  setCookie(c, ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: ADMIN_SESSION_TTL,
    secure: isSecureRequest(c),
  });
}

export function clearAdminCookie(c: Context<AppEnv>): void {
  deleteCookie(c, ADMIN_COOKIE_NAME, { path: '/' });
}

export async function issueClientCookie(
  c: Context<AppEnv>,
  session: { galleryId: string; slug: string; pinVerified: boolean },
): Promise<void> {
  const token = await signJwt<ClientJwtPayload>(
    {
      role: 'client',
      galleryId: session.galleryId,
      slug: session.slug,
      pinVerified: session.pinVerified,
    },
    getJwtSecret(c.env.JWT_SECRET),
    CLIENT_SESSION_TTL,
  );
  setCookie(c, CLIENT_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: CLIENT_SESSION_TTL,
    secure: isSecureRequest(c),
  });
}

export function clearClientCookie(c: Context<AppEnv>): void {
  deleteCookie(c, CLIENT_COOKIE_NAME, { path: '/' });
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const logger = c.get('logger');
  const token = getCookie(c, ADMIN_COOKIE_NAME);
  if (!token) {
    logger.warn('auth.admin_missing_token');
    return c.json({ error: 'Authentication required' }, 401);
  }
  const payload = await verifyJwt<AdminJwtPayload>(token, getJwtSecret(c.env.JWT_SECRET));
  if (!payload || payload.role !== 'admin' || !payload.sub || !payload.email) {
    logger.warn('auth.admin_invalid_session');
    return c.json({ error: 'Invalid or expired session' }, 401);
  }
  c.set('admin', { id: payload.sub, email: payload.email });
  c.set('logger', logger.child({ adminId: payload.sub }));
  await next();
};

export async function readClientSession(
  c: Context<AppEnv>,
  slug: string,
): Promise<{ galleryId: string; slug: string; pinVerified: boolean } | null> {
  const token = getCookie(c, CLIENT_COOKIE_NAME);
  if (!token) return null;
  const payload = await verifyJwt<ClientJwtPayload>(token, getJwtSecret(c.env.JWT_SECRET));
  if (!payload || payload.role !== 'client' || payload.slug !== slug) {
    return null;
  }
  const session = {
    galleryId: payload.galleryId,
    slug: payload.slug,
    pinVerified: Boolean(payload.pinVerified),
  };
  c.set('clientSession', session);
  return session;
}
