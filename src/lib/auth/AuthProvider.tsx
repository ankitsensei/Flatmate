import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  parseRecoveryLink,
  recoveryErrorMessage,
} from '@/lib/auth/recovery';
import { unregisterForPush } from '@/lib/notifications';
import { assertConfigured, supabase } from '@/lib/supabase/client';
import { toUserMessage } from '@/lib/supabase/errors';
import type { Profile } from '@/types/domain';

/**
 * Authentication + profile context.
 *
 * Responsibilities:
 *  - keep the Supabase session in sync (including app restarts and refreshes)
 *  - load the signed-in user's profile row
 *  - expose sign in / sign up / sign out / password reset with friendly errors
 *
 * Everything else in the app reads `useAuth()`; no screen talks to
 * `supabase.auth` directly.
 */

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  /** True until the first session lookup finishes. */
  isLoading: boolean;
  /** True while a profile row is being (re)loaded. */
  isProfileLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  /**
   * True while the reset screen must stay reachable even though Supabase has
   * already attached a recovery session (which would normally redirect the
   * auth group to the app).
   */
  isPasswordRecovery: boolean;
  /** True while a recovery link is being exchanged for a session. */
  isRecoveryProcessing: boolean;
  /** Friendly error from an expired/invalid recovery link. */
  recoveryError: string | null;
  clearRecoveryError: () => void;
  updateProfile: (patch: Partial<Pick<Profile, 'full_name' | 'avatar_url' | 'timezone'>>) => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  // When .env is missing there is no session to await — start settled.
  const [isLoading, setIsLoading] = useState(() => assertSafe());
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [isRecoveryProcessing, setIsRecoveryProcessing] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const mounted = useRef(true);

  const loadProfile = useCallback(async (userId: string) => {
    setIsProfileLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, avatar_url, timezone, created_at')
        .eq('id', userId)
        .maybeSingle();

      if (!mounted.current) return;
      if (error) {
        setProfile(null);
        return;
      }
      setProfile((data as Profile | null) ?? null);
    } finally {
      if (mounted.current) setIsProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;

    if (!assertSafe()) return;

    let cancelled = false;

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      setIsLoading(false);
      if (data.session?.user) await loadProfile(data.session.user.id);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setIsLoading(false);
      if (next?.user) {
        void loadProfile(next.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      cancelled = true;
      mounted.current = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  // Password-reset links arrive as custom-scheme deep links. Supabase's
  // `detectSessionInUrl` is off (React Native has no browser URL), so exchange
  // the credentials here and keep the reset screen reachable afterwards.
  useEffect(() => {
    if (!assertSafe()) return;

    let active = true;
    const seen = new Set<string>();

    const handleUrl = async (url: string | null) => {
      if (!url || seen.has(url)) return;
      seen.add(url);

      const parsed = parseRecoveryLink(url);
      if (!parsed) return;

      // Set this BEFORE setSession: the recovery session makes `session`
      // truthy, and the auth layout must not redirect away from the reset
      // form while the user is choosing a new password.
      setIsPasswordRecovery(true);
      setRecoveryError(null);

      if (parsed.kind === 'error') {
        setRecoveryError(recoveryErrorMessage(parsed));
        router.replace('/(auth)/reset-password');
        return;
      }

      setIsRecoveryProcessing(true);
      try {
        if (parsed.kind === 'tokens') {
          const { error } = await supabase.auth.setSession({
            access_token: parsed.accessToken,
            refresh_token: parsed.refreshToken,
          });
          if (error) throw error;
        } else if (parsed.kind === 'code') {
          const { error } = await supabase.auth.exchangeCodeForSession(parsed.code);
          if (error) throw error;
        } else {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: parsed.tokenHash,
            type: 'recovery',
          });
          if (error) throw error;
        }

        if (!active) return;
        router.replace('/(auth)/reset-password');
      } catch (error) {
        if (!active) return;
        setRecoveryError(toUserMessage(error));
        router.replace('/(auth)/reset-password');
      } finally {
        if (active) setIsRecoveryProcessing(false);
      }
    };

    void Linking.getInitialURL().then((url) => {
      if (active) void handleUrl(url);
    });
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    assertConfigured();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(toUserMessage(error));
    // Publish the session before the caller navigates. The auth event does
    // this too, but a screen that calls `router.replace` right after sign-in
    // must not race the listener and hit the "no session" guard.
    if (data.session) setSession(data.session);
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    assertConfigured();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) throw new Error(toUserMessage(error));

    // Supabase returns no session when email confirmation is required.
    const needsEmailConfirmation = !data.session;
    if (data.session) setSession(data.session);
    if (data.user && !needsEmailConfirmation) {
      // The profile row is created by a database trigger; nudge the name in.
      await supabase.from('profiles').update({ full_name: fullName }).eq('id', data.user.id);
    }
    return { needsEmailConfirmation };
  }, []);

  const signOut = useCallback(async () => {
    if (!assertSafe()) return;
    // Stop this phone receiving the departing member's completion alerts.
    await unregisterForPush(session?.user.id ?? null);
    try {
      await supabase.auth.signOut();
    } catch {
      // Signing out locally is enough — the server session dies on its own.
    }
    setSession(null);
    setProfile(null);
    setIsPasswordRecovery(false);
    setIsRecoveryProcessing(false);
    setRecoveryError(null);
  }, [session?.user.id]);

  const clearRecoveryError = useCallback(() => setRecoveryError(null), []);

  const sendPasswordReset = useCallback(async (email: string) => {
    assertConfigured();
    // Works on native (`flatmate://reset-password`) and web
    // (`http://localhost:3000/reset-password`). The URL must be present in
    // Supabase → Authentication → URL Configuration → Redirect URLs.
    const redirectTo = Linking.createURL('reset-password');
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw new Error(toUserMessage(error));
  }, []);

  const updateProfile = useCallback(
    async (patch: Partial<Pick<Profile, 'full_name' | 'avatar_url' | 'timezone'>>) => {
      assertConfigured();
      const user = session?.user;
      if (!user) throw new Error('Please sign in again.');

      const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
      if (error) throw new Error(toUserMessage(error));
      await loadProfile(user.id);
    },
    [session, loadProfile],
  );

  const refreshProfile = useCallback(async () => {
    if (session?.user) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      isLoading,
      isProfileLoading,
      signIn,
      signUp,
      signOut,
      sendPasswordReset,
      isPasswordRecovery,
      isRecoveryProcessing,
      recoveryError,
      clearRecoveryError,
      updateProfile,
      refreshProfile,
    }),
    [
      session,
      profile,
      isLoading,
      isProfileLoading,
      signIn,
      signUp,
      signOut,
      sendPasswordReset,
      isPasswordRecovery,
      isRecoveryProcessing,
      recoveryError,
      clearRecoveryError,
      updateProfile,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Never crash the app because `.env` is missing — return false instead. */
function assertSafe(): boolean {
  try {
    assertConfigured();
    return true;
  } catch {
    return false;
  }
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
