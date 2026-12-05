import { router } from 'expo-router';
import { Lock } from '@/components/ui/icons';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { AuthLink, AuthShell } from '@/components/auth/AuthShell';
import { AppText } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/lib/auth/AuthProvider';
import { supabase } from '@/lib/supabase/client';
import { toUserMessage } from '@/lib/supabase/errors';

/**
 * Landing screen for the password-reset link.
 *
 * Supabase opens the app with a *recovery session* already attached (the
 * deep-link handler in AuthProvider exchanges the token), so we only need to
 * ask for the new password and call `updateUser`.
 */
export default function ResetPasswordScreen() {
  const { session, isLoading, isRecoveryProcessing, recoveryError, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const waiting = isLoading || isRecoveryProcessing;
  const invalidLink = !waiting && !session;
  const message = recoveryError ?? (invalidLink ? 'This reset link is invalid or has expired.' : null);

  async function submit() {
    setFormError(null);
    setError(null);

    if (password.length < 8) {
      setError('Use at least 8 characters');
      return;
    }
    if (password !== confirm) {
      setFormError('Passwords do not match');
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw new Error(toUserMessage(updateError));
      // The recovery session must not carry over into the app; sign the user
      // out so they prove the new password works.
      await signOut();
      router.replace('/(auth)/sign-in');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update the password.');
    } finally {
      setSaving(false);
    }
  }

  if (waiting) {
    return (
      <AuthShell title="Checking your link" subtitle="One moment while we verify the reset link.">
        <View className="items-center py-8">
          <ActivityIndicator color="#F7A5A5" />
        </View>
      </AuthShell>
    );
  }

  if (message) {
    return (
      <AuthShell
        title="Reset link expired"
        subtitle="Reset links are single-use and expire after one hour."
        footer={<AuthLink to="/(auth)/sign-in" label="Remembered it?" action="Back to sign in" />}
      >
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
          <AppText variant="body" className="text-error" accessibilityRole="alert">
            {message}
          </AppText>
        </View>
        <Button
          size="lg"
          fullWidth
          onPress={() => router.replace('/(auth)/forgot-password')}
        >
          Send a new link
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Pick something you will remember — at least 8 characters."
    >
      <Input
        label="New password"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        error={error}
        placeholder="At least 8 characters"
        secureTextEntry
        autoComplete="new-password"
        icon={<Lock size={18} color="#A1A1AA" />}
      />

      <Input
        label="Confirm new password"
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Type it again"
        secureTextEntry
        icon={<Lock size={18} color="#A1A1AA" />}
      />

      {formError ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
          <AppText variant="body" className="text-error" accessibilityRole="alert">
            {formError}
          </AppText>
        </View>
      ) : null}

      <Button size="lg" fullWidth loading={saving} onPress={submit}>
        Save password
      </Button>
    </AuthShell>
  );
}
