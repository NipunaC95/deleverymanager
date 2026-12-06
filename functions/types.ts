import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type * as schema from '../db/schema';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  JWT_SECRET?: string;
  ADMIN_SETUP_EMAIL?: string;
  ADMIN_SETUP_PASSWORD?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  NOTIFICATION_WEBHOOK_URL?: string;
}

export interface AppVariables {
  db: DrizzleD1Database<typeof schema>;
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
