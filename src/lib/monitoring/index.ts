/**
 * Lightweight error reporting.
 *
 * Sentry was removed because the app had no DSN configured, so every call was
 * a no-op while the native SDK still shipped in the APK. When a real
 * monitoring project is added, this module is the single place to wire it in.
 *
 * Errors stay visible in development, and production stays quiet until a
 * provider is configured.
 */
export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (!__DEV__) return;
  console.warn('[monitoring]', error, context);
}
