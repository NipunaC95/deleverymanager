import * as Sentry from '@sentry/cloudflare';
import type { Env } from './types';

export const onRequest = [
  Sentry.sentryPagesPlugin((context: { env: Env }) => ({
    dsn: context.env.SENTRY_DSN,
    environment: context.env.SENTRY_ENVIRONMENT || 'development',
    tracesSampleRate: context.env.SENTRY_ENVIRONMENT === 'production' ? 0.1 : 1.0,
  })),
];
