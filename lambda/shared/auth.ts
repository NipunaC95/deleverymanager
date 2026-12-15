import type { LambdaRequest } from './http';
import { signJwt, verifyJwt } from './crypto';
import { env } from './env';

export const CLIENT_COOKIE_NAME = 'atelier_client_session';

const CLIENT_TTL = 60 * 60 * 24 * 3;

export interface ClientSession {
  galleryId: string;
  slug: string;
  pinVerified: boolean;
}

interface ClientJwtPayload {
  role: 'client';
  galleryId: string;
  slug: string;
  pinVerified: boolean;
}

export function issueClientCookie(session: ClientSession): string {
  const token = signJwt<ClientJwtPayload>({ role: 'client', ...session }, CLIENT_TTL);
  const secure = process.env.FRONTEND_ORIGIN?.startsWith('https://') ? '; Secure' : '';

  return [
    `${CLIENT_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${CLIENT_TTL}${secure}`,
  ].join('; ');
}

export function clearClientCookie(): string {
  return `${CLIENT_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function readClientSession(req: LambdaRequest, slug: string): ClientSession | null {
  const token = req.cookie(CLIENT_COOKIE_NAME);

  if (!token) return null;

  const payload = verifyJwt<ClientJwtPayload>(token);

  if (!payload || payload.role !== 'client' || payload.slug !== slug) return null;

  return {
    galleryId: payload.galleryId,
    slug: payload.slug,
    pinVerified: Boolean(payload.pinVerified),
  };
}

export interface AdminIdentity {
  id: string;
  email: string;
  groups: string[];
}

export function resolveAdmin(req: LambdaRequest): AdminIdentity | null {
  if (env.allowDevAuth() && req.header('x-dev-admin')) {
    return {
      id: 'dev-admin',
      email: req.header('x-dev-admin') || 'admin@localhost',
      groups: ['admin'],
    };
  }

  const claims = req.claims;

  if (!claims?.sub && !claims?.email) return null;

  const email = (claims.email ?? '').toLowerCase();
  const groups = claims.groups ?? [];
  const allow = env.adminAllowedEmails();

  if (groups.includes('admin')) return { id: claims.sub ?? email, email, groups };

  if (allow.length && email && allow.includes(email))
    return { id: claims.sub ?? email, email, groups };

  // When no allowlist/groups are configured (local single-admin deployment),
  // any verified Cognito token admitted by the API Gateway authorizer is accepted.
  if (!allow.length && !groups.length) return { id: claims.sub ?? email, email, groups };

  if (!allow.length && groups.length && !groups.includes('admin')) return null;

  return null;
}

export function requireAdmin(req: LambdaRequest): AdminIdentity | null {
  return resolveAdmin(req);
}
