import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { Mail, CheckCircle2 } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Text, View } from 'react-native';

import { AuthLink, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/lib/auth/AuthProvider';
import { forgotPasswordSchema, type ForgotPasswordValues } from '@/lib/validation/task';

export default function ForgotPasswordScreen() {
  const { sendPasswordReset } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
    mode: 'onBlur',
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await sendPasswordReset(values.email);
      setSent(true);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to send the email.');
    }
  });

  if (sent) {
    return (
      <AuthShell
        title="Email sent"
        subtitle="Open the link in your inbox to choose a new password."
        footer={<AuthLink to="/(auth)/sign-in" label="Remembered it?" action="Back to sign in" />}
      >
        <View className="items-center gap-3 rounded-2xl bg-primary-50 dark:bg-primary-950 px-5 py-6">
          <CheckCircle2 size={28} className="text-primary-600 dark:text-primary-400" />
          <Text className="text-center text-sm text-neutral-700 dark:text-neutral-200">
            If that email has an account, a reset link is on its way. The link expires in one
            hour.
          </Text>
        </View>
        <Button size="lg" fullWidth variant="secondary" onPress={() => router.back()}>
          Back
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email and we will send you a reset link."
      footer={<AuthLink to="/(auth)/sign-in" label="Remembered it?" action="Back to sign in" />}
    >
      <Controller
        control={control}
        name="email"
        render={({ field: { onChange, onBlur, value } }) => (
          <Input
            label="Email"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.email?.message}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            icon={<Mail size={18} className="text-surface-muted" />}
          />
        )}
      />

      {formError ? (
        <View className="rounded-xl bg-danger/10 px-3.5 py-3">
          <Text className="text-sm font-medium text-danger" accessibilityRole="alert">
            {formError}
          </Text>
        </View>
      ) : null}

      <Button size="lg" fullWidth loading={isSubmitting} onPress={() => void onSubmit()}>
        Send reset link
      </Button>
    </AuthShell>
  );
}
