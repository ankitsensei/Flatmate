import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { Mail, Lock } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Text, View } from 'react-native';

import { AuthLink, AuthShell } from '@/components/auth/AuthShell';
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
            icon={<Mail size={18} className="text-surface-muted" />}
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
              icon={<Lock size={18} className="text-surface-muted" />}
            />
            <View className="items-end">
              <Text
                onPress={() => router.push('/(auth)/forgot-password')}
                className="text-xs font-semibold text-primary-600 dark:text-primary-400"
                accessibilityRole="link"
              >
                Forgot password?
              </Text>
            </View>
          </View>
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
        Sign in
      </Button>
    </AuthShell>
  );
}
