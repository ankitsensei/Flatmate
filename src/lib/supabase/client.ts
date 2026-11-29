import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { env, NOT_CONFIGURED_MESSAGE } from '@/config/env';

/**
 * The single Supabase client used by the whole app.
 *
 * Notes
 * - Only the PUBLIC anon key is used. It is safe in the bundle because every
 *   table is protected by Row Level Security — the key alone grants nothing.
 * - Sessions are persisted in AsyncStorage (SecureStore has a ~2 KB value
 *   limit and a Supabase session is larger than that).
 * - If `.env` is not filled in yet, `createClient` would throw, so we build a
 *   placeholder client and expose `isConfigured` for the UI to explain.
 */

const PLACEHOLDER_URL = 'https://placeholder.supabase.co';
const PLACEHOLDER_KEY = 'placeholder-anon-key';

export const supabase: SupabaseClient = createClient(
  env.isSupabaseConfigured ? env.supabaseUrl : PLACEHOLDER_URL,
  env.isSupabaseConfigured ? env.supabaseAnonKey : PLACEHOLDER_KEY,
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: { eventsPerSecond: 5 },
    },
  },
);

export const isConfigured = env.isSupabaseConfigured;
export { NOT_CONFIGURED_MESSAGE };

/**
 * Throws a friendly error when the backend has not been set up yet.
 * Call at the top of any function that must talk to Supabase.
 */
export function assertConfigured(): void {
  if (!env.isSupabaseConfigured) {
    throw new Error(NOT_CONFIGURED_MESSAGE);
  }
}
