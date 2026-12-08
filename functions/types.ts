import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type * as schema from './db/schema';
import type { Logger } from './lib/logger';

export interface Env {
  DB: D1Database;
  BUCKET?: R2Bucket;
  JWT_SECRET?: string;
  LOG_LEVEL?: string;
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;

  // Google SSO (OAuth 2.0 + PKCE)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_ALLOWED_EMAILS?: string;

  // Generic S3-compatible storage (Backblaze B2, Supabase Storage, Tigris, MinIO, etc.)
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET_NAME?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;

  // Cloudflare R2 aliases (supported for backward compatibility)
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;

  NOTIFICATION_WEBHOOK_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
}

export interface AppVariables {
  db: DrizzleD1Database<typeof schema>;
  requestId: string;
  logger: Logger;
  admin?: {
    id: string;
    email: string;
  };
  clientSession?: {
    galleryId: string;
    slug: string;
    pinVerified: boolean;
  };
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
