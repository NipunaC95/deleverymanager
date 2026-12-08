import * as Sentry from '@sentry/react';

const env = (import.meta as unknown as { env: Record<string, any> }).env;

Sentry.init({
  dsn: env.VITE_SENTRY_DSN,
  environment: env.MODE,
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
    Sentry.feedbackIntegration({
      colorScheme: 'system',
    }),
  ],
  tracesSampleRate: env.DEV ? 1.0 : 0.1,
  tracePropagationTargets: [/^\//],
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});
