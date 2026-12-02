import { router } from 'expo-router';
import { Lock } from '@/components/ui/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { AuthShell } from '@/components/auth/AuthShell';
import { AppText } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { supabase } from '@/lib/supabase/client';
import { toUserMessage } from '@/lib/supabase/errors';

/**
 * Landing screen for the password-reset link.
 *
 * Supabase opens the app with a *recovery session* already attached, so we
 * only need to ask for the new password and call `updateUser`.
 */
export default function ResetPasswordScreen() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
      router.replace('/(auth)/sign-in');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update the password.');
    } finally {
      setSaving(false);
    }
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
