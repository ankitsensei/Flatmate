import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { Mail, Lock, User } from '@/components/ui/icons';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { AuthLink, AuthShell } from '@/components/auth/AuthShell';
import { AppText } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/lib/auth/AuthProvider';
import { signUpSchema, type SignUpValues } from '@/lib/validation/task';

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
    mode: 'onBlur',
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await signUp(values.email, values.password, values.fullName);
      if (result.needsEmailConfirmation) {
        setNeedsConfirmation(true);
      } else {
        router.replace('/(app)/(tabs)');
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to create the account.');
    }
  });

  if (needsConfirmation) {
    return (
      <AuthShell
        title="Check your email"
        subtitle="We sent you a confirmation link. Open it, then come back and sign in."
        footer={
          <AuthLink to="/(auth)/sign-in" label="Already confirmed?" action="Sign in" />
        }
      >
        <Button size="lg" fullWidth onPress={() => router.replace('/(auth)/sign-in')}>
          Go to sign in
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="One account, every flat you live in."
      footer={<AuthLink to="/(auth)/sign-in" label="Already have an account?" action="Sign in" />}
    >
      <Controller
        control={control}
        name="fullName"
        render={({ field: { onChange, onBlur, value } }) => (
          <Input
            label="Your name"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.fullName?.message}
            placeholder="Ankit"
            autoComplete="name"
            textContentType="name"
            returnKeyType="next"
            icon={<User size={18} color="#A1A1AA" />}
          />
        )}
      />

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
          <Input
            label="Password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.password?.message}
            placeholder="At least 8 characters"
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            hint="Use at least 8 characters."
            icon={<Lock size={18} color="#A1A1AA" />}
          />
        )}
      />

      <Controller
        control={control}
        name="confirmPassword"
        render={({ field: { onChange, onBlur, value } }) => (
          <Input
            label="Confirm password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.confirmPassword?.message}
            placeholder="Type it again"
            secureTextEntry
            returnKeyType="go"
            onSubmitEditing={() => void onSubmit()}
            icon={<Lock size={18} color="#A1A1AA" />}
          />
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
        Create account
      </Button>
    </AuthShell>
  );
}
