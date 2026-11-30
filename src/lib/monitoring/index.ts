import * as Sentry from '@sentry/react-native';

import { env } from '@/config/env';

/**
 * Error monitoring.
 *
 * Sentry is completely optional: without a DSN every call here is a no-op, so
 * the app behaves identically for a developer who has not created an account.
 * No PII (emails, names, household data) is ever attached on purpose.
 */

let enabled = false;
let initialised = false;

export function initMonitoring(): void {
  if (initialised) return;
  initialised = true;

  if (!env.isSentryConfigured) return;

  try {
    Sentry.init({
      dsn: env.sentryDsn,
      environment: env.isDev ? 'development' : 'production',
      enableAutoSessionTracking: true,
      sendDefaultPii: false,
      // Never capture console noise or harmless network retries.
      ignoreErrors: ['Network request failed', 'Aborted', 'Loading context failed'],
      tracesSampleRate: env.isDev ? 1 : 0.2,
    });
    enabled = true;
  } catch {
    // Monitoring must never break the app.
    enabled = false;
  }
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (!enabled) return;
  try {
    Sentry.withScope((scope) => {
      if (context) scope.setContext('extra', context);
      Sentry.captureException(error);
    });
  } catch {
    /* ignore */
  }
}

