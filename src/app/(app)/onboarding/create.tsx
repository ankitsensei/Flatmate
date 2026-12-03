import { zodResolver } from '@hookform/resolvers/zod';
import { router, useLocalSearchParams } from 'expo-router';
import { Globe } from '@/components/ui/icons';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';

import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/Button';
import { AppText, Muted } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useCreateHousehold } from '@/lib/queries/household';
import { householdNameSchema } from '@/lib/validation/task';

/**
 * First screen after sign-up when the user belongs to no household.
 *
 * Two things decide here: what the flat is called, and which timezone
 * "today" should be computed in. Both can be changed later in settings.
 */

const createFlatSchema = z.object({ name: householdNameSchema });
type CreateFlatValues = z.infer<typeof createFlatSchema>;

/** The device's zone — "today" in the flat should match what people see. */
const DEVICE_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function CreateHouseholdScreen() {
  const { reload, select } = useActiveHousehold();
  const createHousehold = useCreateHousehold();
  const [formError, setFormError] = useState<string | null>(null);
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromProfile = from === 'profile';

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateFlatValues>({
    resolver: zodResolver(createFlatSchema),
    defaultValues: { name: '' },
    mode: 'onBlur',
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const created = await createHousehold.mutateAsync({
        name: values.name,
        timezone: DEVICE_TIMEZONE,
      });
      // Point the app at the brand-new flat (when the RPC returns its id),
      // refresh the list, then land on the tabs.
      if (created?.id) await select(created.id);
      await reload();
      router.replace('/(app)/(tabs)');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to create your flat.');
    }
  });

  return (
    <AuthShell
      title="Name your flat"
      subtitle="You can invite people right after."
      showBack={fromProfile}
    >
      <Controller
        control={control}
        name="name"
        render={({ field: { onChange, onBlur, value } }) => (
          <Input
            label="Flat name"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.name?.message}
            placeholder="e.g. 402 Sunset Apartments"
            autoCapitalize="words"
            autoComplete="off"
            returnKeyType="done"
            onSubmitEditing={() => void onSubmit()}
          />
        )}
      />

      <View className="gap-1.5">
        <Input
          label="Timezone"
          value={DEVICE_TIMEZONE}
          editable={false}
          selectTextOnFocus={false}
          accessibilityLabel="Timezone, set from your device"
          icon={<Globe size={18} color="#A1A1AA" />}
        />
        <Muted className="text-xs">
          Used so “today” matches your flat, not the server.
        </Muted>
      </View>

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
        Create flat
      </Button>

      <Button
        variant="secondary"
        fullWidth
        accessibilityLabel="I have an invite code"
        onPress={() =>
          router.replace(
            fromProfile ? '/(app)/onboarding/join?from=profile' : '/(app)/onboarding/join',
          )
        }
      >
        I have an invite code
      </Button>
    </AuthShell>
  );
}
