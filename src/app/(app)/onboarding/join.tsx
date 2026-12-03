import { zodResolver } from '@hookform/resolvers/zod';
import { router, useLocalSearchParams } from 'expo-router';
import { KeyRound } from '@/components/ui/icons';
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
  const { reload, select } = useActiveHousehold();
  const joinHousehold = useJoinHousehold();
  const [formError, setFormError] = useState<string | null>(null);
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromProfile = from === 'profile';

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
      const joined = await joinHousehold.mutateAsync(values.code);
      // Refresh first so the newly joined flat is in the list, then point the
      // whole app at it. This is what makes "join another flat" actually
      // switch flats instead of staying on the old one.
      await reload();
      await select(joined.household_id);
      router.replace('/(app)/(tabs)');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'That invitation code is not valid.');
    }
  });

  return (
    <AuthShell
      title="Join a flat"
      subtitle="Enter the 10-character code a flatmate sent you."
      showBack={fromProfile}
    >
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
            icon={<KeyRound size={18} color="#A1A1AA" />}
          />
        )}
      />

      <Muted className="text-xs">Ask an admin in your flat for the code.</Muted>

      {formError ? (
        <AppText
          variant="body"
          className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3 text-sm text-error"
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
        onPress={() =>
          router.replace(
            fromProfile
              ? '/(app)/onboarding/create?from=profile'
              : '/(app)/onboarding/create',
          )
        }
      >
        Create a new flat instead
      </Button>
    </AuthShell>
  );
}
