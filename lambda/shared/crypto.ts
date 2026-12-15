import { createHmac, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);
const ITER = 100_000;
const b64u = (input: Buffer | string) => Buffer.from(input).toString('base64url');

export function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || 'dev-only-insecure-secret-change-me';
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await pbkdf2Async(password, salt, ITER, 32, 'sha256');

  return `pbkdf2_sha256$${ITER}$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');

  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;

  const iterations = Number(parts[1]);

  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000) return false;

  const salt = Buffer.from(parts[2]!, 'hex');
  const expected = Buffer.from(parts[3]!, 'hex');
  const derived = Buffer.from(
    await pbkdf2Async(password, salt, iterations, expected.length, 'sha256'),
  );

  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export interface JwtPayloadBase {
  exp: number;
  iat: number;
  [k: string]: unknown;
}

export function signJwt<T extends object>(
  payload: T,
  ttlSeconds: number,
  secret = getJwtSecret(),
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const data = `${header}.${body}`;
  const sig = createHmac('sha256', secret).update(data).digest('base64url');

  return `${data}.${sig}`;
}

export function verifyJwt<T extends object>(
  token: string,
  secret = getJwtSecret(),
): (T & JwtPayloadBase) | null {
  try {
    const parts = token.split('.');

    if (parts.length !== 3) return null;

    const [header, body, sig] = parts as [string, string, string];
    const data = `${header}.${body}`;
    const expected = createHmac('sha256', secret).update(data).digest();
    const actual = Buffer.from(sig, 'base64url');

    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T &
      JwtPayloadBase;

    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;

    return parsed;
  } catch {
    return null;
  }
}
