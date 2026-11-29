import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { KeyRound } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/Button';
import { AppText, Muted } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useJoinHousehold } from '@/lib/queries/household';
import { inviteCodeSchema } from '@/lib/validation/task';

/**
 * Join an existing flat with the 10-character code a flatmate sent.
 *
 * The server does the real validation (RLS + `join_household`), the schema
 * just catches typos before the round trip.
 */

const joinFlatSchema = z.object({ code: inviteCodeSchema });
type JoinFlatValues = z.infer<typeof joinFlatSchema>;

export default function JoinHouseholdScreen() {
  const { reload } = useActiveHousehold();
  const joinHousehold = useJoinHousehold();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<JoinFlatValues>({
    resolver: zodResolver(joinFlatSchema),
    defaultValues: { code: '' },
    mode: 'onBlur',
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await joinHousehold.mutateAsync(values.code);
      await reload();
      router.replace('/(app)/(tabs)');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'That invitation code is not valid.');
    }
  });

  return (
    <AuthShell title="Join a flat" subtitle="Enter the 10-character code a flatmate sent you.">
      <Controller
        control={control}
        name="code"
        render={({ field: { onChange, onBlur, value } }) => (
          <Input
            label="Invite code"
            value={value}
            onChangeText={(text) => onChange(text.toUpperCase())}
            onBlur={onBlur}
            error={errors.code?.message}
            placeholder="e.g. 7KQ2M4PX9A"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={10}
            autoComplete="off"
            returnKeyType="go"
            onSubmitEditing={() => void onSubmit()}
            icon={<KeyRound size={18} className="text-surface-muted dark:text-dsurface-muted" />}
          />
        )}
      />

      <Muted className="text-xs">Ask an admin in your flat for the code.</Muted>

      {formError ? (
        <AppText
          variant="body"
          className="rounded-xl bg-danger/10 px-3.5 py-3 text-sm font-medium text-danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {formError}
        </AppText>
      ) : null}

      <Button size="lg" fullWidth loading={isSubmitting} onPress={() => void onSubmit()}>
        Join flat
      </Button>

      <Button
        variant="secondary"
        fullWidth
        accessibilityLabel="Create a new flat instead"
        onPress={() => router.replace('/(app)/onboarding/create')}
      >
        Create a new flat instead
      </Button>
    </AuthShell>
  );
}
