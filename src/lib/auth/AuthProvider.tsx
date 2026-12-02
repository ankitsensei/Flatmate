import type { Session, User } from '@supabase/supabase-js';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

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
    try {
      await supabase.auth.signOut();
    } catch {
      // Signing out locally is enough — the server session dies on its own.
    }
    setProfile(null);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    assertConfigured();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'flatmate://reset-password',
    });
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
