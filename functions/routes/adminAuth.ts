import { Hono } from 'hono';
import { eq, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { hashPassword, verifyPassword } from '../lib/crypto';
import {
  clearAdminCookie,
  issueAdminCookie,
  requireAdmin,
} from '../middleware/auth';

export const adminAuthRoutes = new Hono<AppEnv>();

async function ensureBootstrapAdminIfConfigured(c: {
  env: AppEnv['Bindings'];
  get: (key: 'db') => AppEnv['Variables']['db'];
}): Promise<number> {
  const db = c.get('db');
  const countRows = await db
    .select({ count: sql<number>`count(*)` })
    .from(schema.admins);
  const count = Number(countRows[0]?.count ?? 0);

  if (
    count === 0 &&
    c.env.ADMIN_SETUP_EMAIL?.trim() &&
    c.env.ADMIN_SETUP_PASSWORD?.trim()
  ) {
    const email = c.env.ADMIN_SETUP_EMAIL.trim().toLowerCase();
    const passwordHash = await hashPassword(c.env.ADMIN_SETUP_PASSWORD.trim());
    await db.insert(schema.admins).values({
      id: crypto.randomUUID(),
      email,
      passwordHash,
    });
    return 1;
  }
  return count;
}

adminAuthRoutes.get('/setup-status', async (c) => {
  const count = await ensureBootstrapAdminIfConfigured(c);
  return c.json({ needsSetup: count === 0 });
});

adminAuthRoutes.post('/setup', async (c) => {
  const count = await ensureBootstrapAdminIfConfigured(c);
  if (count > 0) {
    return c.json({ error: 'Admin account already exists. Please sign in.' }, 409);
  }

  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = body.email?.trim().toLowerCase() ?? '';
  const password = body.password ?? '';

  if (!email.includes('@') || password.length < 8) {
    return c.json(
      { error: 'Valid email and password (minimum 8 characters) are required.' },
      400,
    );
  }

  const db = c.get('db');
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  await db.insert(schema.admins).values({ id, email, passwordHash });

  await issueAdminCookie(c, { id, email });
  return c.json({ admin: { id, email } }, 201);
});

adminAuthRoutes.post('/login', async (c) => {
  await ensureBootstrapAdminIfConfigured(c);
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = body.email?.trim().toLowerCase() ?? '';
  const password = body.password ?? '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const db = c.get('db');
  const rows = await db
    .select()
    .from(schema.admins)
    .where(eq(schema.admins.email, email))
    .limit(1);

  const admin = rows[0];
  if (!admin) {
    return c.json({ error: 'Invalid credentials.' }, 401);
  }

  const ok = await verifyPassword(password, admin.passwordHash);
  if (!ok) {
    return c.json({ error: 'Invalid credentials.' }, 401);
  }

  await issueAdminCookie(c, { id: admin.id, email: admin.email });
  return c.json({
    admin: {
      id: admin.id,
      email: admin.email,
      createdAt: admin.createdAt,
    },
  });
});

adminAuthRoutes.post('/logout', (c) => {
  clearAdminCookie(c);
  return c.json({ ok: true });
});

adminAuthRoutes.get('/me', requireAdmin, (c) => {
  const admin = c.get('admin');
  return c.json({ admin });
});
