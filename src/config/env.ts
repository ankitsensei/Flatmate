/**
 * Environment configuration.
 *
 * Every value comes from an EXPO_PUBLIC_* variable defined in `.env`
 * (see `.env.example`). Values starting with EXPO_PUBLIC_ are baked into the
 * app bundle at build time — that is why ONLY the *anon* key may live here.
 * The service_role key must NEVER appear in this app.
 *
 * The app must stay runnable even when the variables are missing (that is the
 * state of this workspace until a Supabase project exists), so instead of
 * crashing we expose `isConfigured` and let the UI explain what to do.
 */

type Env = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  sentryDsn: string;
  /** True when Supabase URL + anon key look like real values. */
  isSupabaseConfigured: boolean;
  /** True when a Sentry DSN was supplied. */
  isSentryConfigured: boolean;
  isDev: boolean;
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';

function looksReal(value: string): boolean {
  if (!value) return false;
  if (value.startsWith('YOUR-')) return false;
  if (value.includes('YOUR-PROJECT')) return false;
  return true;
}

export const env: Env = {
  supabaseUrl,
  supabaseAnonKey,
  sentryDsn,
  isSupabaseConfigured:
    looksReal(supabaseUrl) &&
    looksReal(supabaseAnonKey) &&
    /^https?:\/\//.test(supabaseUrl),
  isSentryConfigured: looksReal(sentryDsn),
  isDev: process.env.NODE_ENV !== 'production',
};

/**
 * The message shown when the backend has not been connected yet.
 * Kept in one place so every screen says exactly the same thing.
 */
export const NOT_CONFIGURED_MESSAGE =
  'Backend not connected yet. Add your Supabase URL and anon key to .env, then restart with: npx expo start -c';
