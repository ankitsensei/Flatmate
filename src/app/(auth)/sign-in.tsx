import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { Mail, Lock } from '@/components/ui/icons';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { AuthLink, AuthShell } from '@/components/auth/AuthShell';
import { AppText } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/lib/auth/AuthProvider';
import { signInSchema, type SignInValues } from '@/lib/validation/task';

export default function SignInScreen() {
  const { signIn } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onBlur',
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signIn(values.email, values.password);
      router.replace('/(app)/(tabs)');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to sign in.');
    }
  });

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to see what your flat is up to."
      footer={<AuthLink to="/(auth)/sign-up" label="New to FlatMate?" action="Create an account" />}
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
            textContentType="emailAddress"
            returnKeyType="next"
            icon={<Mail size={18} color="#A1A1AA" />}
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field: { onChange, onBlur, value } }) => (
          <View className="gap-1.5">
            <Input
              label="Password"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.password?.message}
              placeholder="Your password"
              secureTextEntry
              autoComplete="password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void onSubmit()}
              icon={<Lock size={18} color="#A1A1AA" />}
            />
            <View className="items-end">
              <AppText
                variant="label"
                onPress={() => router.push('/(auth)/forgot-password')}
                className="text-primary"
                accessibilityRole="link"
              >
                Forgot password?
              </AppText>
            </View>
          </View>
        )}
      />

      {formError ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
          <AppText variant="body" className="text-error" accessibilityRole="alert">
            {formError}
          </AppText>
        </View>
      ) : null}

      <Button size="lg" fullWidth loading={isSubmitting} onPress={() => void onSubmit()}>
        Sign in
      </Button>
    </AuthShell>
  );
}
