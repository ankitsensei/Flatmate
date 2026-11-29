import { router } from 'expo-router';
import { Lock } from 'lucide-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { AuthShell } from '@/components/auth/AuthShell';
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
        icon={<Lock size={18} className="text-surface-muted" />}
      />

      <Input
        label="Confirm new password"
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Type it again"
        secureTextEntry
        icon={<Lock size={18} className="text-surface-muted" />}
      />

      {formError ? (
        <View className="rounded-xl bg-danger/10 px-3.5 py-3">
          <Text className="text-sm font-medium text-danger" accessibilityRole="alert">
            {formError}
          </Text>
        </View>
      ) : null}

      <Button size="lg" fullWidth loading={saving} onPress={submit}>
        Save password
      </Button>
    </AuthShell>
  );
}
