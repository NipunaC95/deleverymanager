import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { eq, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { getJwtSecret, signJwt, verifyJwt } from '../lib/crypto';
import {
  clearAdminCookie,
  issueAdminCookie,
  requireAdmin,
} from '../middleware/auth';

export const adminAuthRoutes = new Hono<AppEnv>();

const OAUTH_STATE_COOKIE = 'atelier_oauth_state';

interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomBase64Url(byteLength = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function sha256Base64Url(input: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return toBase64Url(new Uint8Array(hash));
}

function getCanonicalOrigin(reqUrl: string): string {
  const url = new URL(reqUrl);
  // Normalize per-deployment Cloudflare Pages hash URLs (<hash>.atelier-proof.pages.dev)
  // to the stable production origin so Google OAuth redirect_uri always matches.
  if (
    url.hostname !== 'atelier-proof.pages.dev' &&
    url.hostname.endsWith('.atelier-proof.pages.dev')
  ) {
    return 'https://atelier-proof.pages.dev';
  }
  return url.origin;
}

function getGoogleCallbackUrl(reqUrl: string): string {
  return `${getCanonicalOrigin(reqUrl)}/api/admin/auth/google/callback`;
}

function parseAllowedEmails(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

adminAuthRoutes.get('/auth/config', (c) => {
  const googleConfigured = Boolean(
    c.env.GOOGLE_CLIENT_ID?.trim() && c.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
  return c.json({
    googleConfigured,
    redirectUri: getGoogleCallbackUrl(c.req.url),
  });
});

adminAuthRoutes.get('/auth/google', async (c) => {
  const canonicalOrigin = getCanonicalOrigin(c.req.url);
  const currentUrl = new URL(c.req.url);
  if (currentUrl.origin !== canonicalOrigin) {
    return c.redirect(`${canonicalOrigin}/api/admin/auth/google`);
  }

  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return c.redirect('/admin/login?error=sso_not_configured');
  }

  const state = randomBase64Url(24);
  const codeVerifier = randomBase64Url(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const redirectUri = getGoogleCallbackUrl(c.req.url);

  const stateToken = await signJwt<OAuthStatePayload>(
    { state, codeVerifier },
    getJwtSecret(c.env.JWT_SECRET),
    600,
  );

  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, OAUTH_STATE_COOKIE, stateToken, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 600,
    secure: isHttps,
  });

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  return c.redirect(authUrl.toString());
});

adminAuthRoutes.get('/auth/google/callback', async (c) => {
  const logger = c.get('logger');
  const errorParam = c.req.query('error');
  if (errorParam) {
    logger.warn('auth.google_callback_error', { oauthError: errorParam });
    return c.redirect(`/admin/login?error=${encodeURIComponent(errorParam)}`);
  }

  const code = c.req.query('code');
  const state = c.req.query('state');
  const stateCookie = getCookie(c, OAUTH_STATE_COOKIE);
  deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/' });

  if (!code || !state || !stateCookie) {
    logger.warn('auth.google_invalid_state', {
      hasCode: Boolean(code),
      hasState: Boolean(state),
      hasStateCookie: Boolean(stateCookie),
    });
    return c.redirect('/admin/login?error=invalid_state');
  }

  const parsedState = await verifyJwt<OAuthStatePayload>(
    stateCookie,
    getJwtSecret(c.env.JWT_SECRET),
  );
  if (!parsedState || parsedState.state !== state) {
    logger.warn('auth.google_state_mismatch');
    return c.redirect('/admin/login?error=invalid_state');
  }

  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    logger.error('auth.google_sso_not_configured');
    return c.redirect('/admin/login?error=sso_not_configured');
  }

  const redirectUri = getGoogleCallbackUrl(c.req.url);
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: parsedState.codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    logger.error('auth.google_token_exchange_failed', undefined, { status: tokenRes.status });
    return c.redirect('/admin/login?error=token_exchange_failed');
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    logger.error('auth.google_token_missing');
    return c.redirect('/admin/login?error=token_exchange_failed');
  }

  const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  if (!userRes.ok) {
    logger.error('auth.google_userinfo_failed', undefined, { status: userRes.status });
    return c.redirect('/admin/login?error=userinfo_failed');
  }

  const profile = (await userRes.json()) as {
    email?: string;
    email_verified?: boolean;
  };
  const email = profile.email?.trim().toLowerCase() ?? '';
  if (!email || !profile.email_verified) {
    logger.warn('auth.google_unverified_email', { hasEmail: Boolean(email) });
    return c.redirect('/admin/login?error=unverified_email');
  }

  const db = c.get('db');
  const allowedList = parseAllowedEmails(c.env.ADMIN_ALLOWED_EMAILS);

  const existingRows = await db
    .select()
    .from(schema.admins)
    .where(eq(schema.admins.email, email))
    .limit(1);
  let admin = existingRows[0];

  if (allowedList.length > 0) {
    if (!allowedList.includes(email)) {
      logger.warn('auth.google_unauthorized_email', { emailDomain: email.split('@')[1] });
      return c.redirect('/admin/login?error=unauthorized_email');
    }
    if (!admin) {
      const id = crypto.randomUUID();
      await db.insert(schema.admins).values({
        id,
        email,
        passwordHash: 'google-sso',
      });
      admin = { id, email, passwordHash: 'google-sso', createdAt: new Date().toISOString() };
      logger.info('auth.admin_provisioned', { adminId: id });
    }
  } else {
    if (!admin) {
      const countRows = await db
        .select({ count: sql<number>`count(*)` })
        .from(schema.admins);
      const adminCount = Number(countRows[0]?.count ?? 0);
      if (adminCount > 0) {
        logger.warn('auth.google_unauthorized_email', { emailDomain: email.split('@')[1] });
        return c.redirect('/admin/login?error=unauthorized_email');
      }
      const id = crypto.randomUUID();
      await db.insert(schema.admins).values({
        id,
        email,
        passwordHash: 'google-sso',
      });
      admin = { id, email, passwordHash: 'google-sso', createdAt: new Date().toISOString() };
      logger.info('auth.admin_provisioned', { adminId: id });
    }
  }

  await issueAdminCookie(c, { id: admin.id, email: admin.email });
  logger.info('auth.google_login_success', { adminId: admin.id });
  return c.redirect('/admin');
});

adminAuthRoutes.post('/logout', (c) => {
  clearAdminCookie(c);
  c.get('logger').info('auth.logout');
  return c.json({ ok: true });
});

adminAuthRoutes.get('/me', requireAdmin, (c) => {
  const admin = c.get('admin');
  return c.json({ admin });
});
