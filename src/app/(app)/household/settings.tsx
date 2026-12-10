import { router } from 'expo-router';
import { Check, ChevronRight, History, LogOut, Users, UserPlus } from '@/components/ui/icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Confirm, Sheet } from '@/components/ui/Sheet';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers, useRemoveMember, useUpdateHousehold } from '@/lib/queries/household';

const TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
] as const;

/**
 * Flat settings — the household's own page.
 *
 * Name and timezone are admin-only (the database enforces that too). The
 * timezone matters: it decides what "today" means for schedules and
 * reminders, so it is a first-class setting, not a hidden default.
 */
export default function SettingsScreen() {
  const { user } = useAuth();
  const { active, activeId, households, select } = useActiveHousehold();

  const membersQuery = useMembers(activeId);
  const updateMutation = useUpdateHousehold();
  const leaveMutation = useRemoveMember();

  const [tzPickerOpen, setTzPickerOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = active?.role === 'admin';
  const members = membersQuery.data ?? [];
  // The database trigger refuses to remove the only admin. Detect it here so
  // the button explains why instead of failing after the confirmation.
  const isLastAdmin =
    isAdmin &&
    membersQuery.data !== undefined &&
    members.filter((member) => member.role === 'admin').length <= 1;

  const saveTimezone = (zone: string) => {
    if (!activeId) return;
    updateMutation
      .mutateAsync({ householdId: activeId, timezone: zone })
      .then(() => setError(null))
      .catch((e: Error) => setError(e.message));
  };

  const leave = async () => {
    setConfirmLeave(false);
    if (!activeId || !user) return;

    // Pick the next flat before the mutation refreshes the list, so we can
    // switch deliberately instead of racing the household gate.
    const nextFlat = households.find((household) => household.id !== activeId) ?? null;

    try {
      await leaveMutation.mutateAsync({ householdId: activeId, userId: user.id });
      if (nextFlat) {
        await select(nextFlat.id);
        if (router.canGoBack()) router.back();
        else router.replace('/(app)/(tabs)');
      } else {
        router.replace('/(app)/onboarding/create');
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!active) return <ListSkeleton count={3} />;

  return (
    <Screen eyebrow="Household" title="Flat settings" subtitle={active.name} showBack>
      {error ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-2.5">
          <AppText variant="caption" className="text-error">
            {error}
          </AppText>
        </View>
      ) : null}

      {!isAdmin ? (
        <View className="rounded-md border border-accent/25 bg-accent/10 px-3.5 py-2.5">
          <AppText variant="caption" className="text-accent">
            Only admins can edit the flat details. You can still leave below.
          </AppText>
        </View>
      ) : null}

      <SectionTitle>Details</SectionTitle>
      <SettingsForm
        key={active.id}
        initialName={active.name}
        initialTimezone={active.timezone}
        saving={updateMutation.isPending}
        editable={isAdmin}
        onSave={async (patch) => {
          try {
            await updateMutation.mutateAsync({ householdId: activeId!, ...patch });
            setError(null);
          } catch (e) {
            setError((e as Error).message);
            throw e;
          }
        }}
        onPickTimezone={() => setTzPickerOpen(true)}
      />

      {/* Manage */}
      <SectionTitle>Manage</SectionTitle>
      <Card className="overflow-hidden p-0">
        <NavRow
          icon={<Users size={17} color="#A1A1AA" />}
          label="Members"
          value={membersQuery.data ? `${membersQuery.data.length}` : undefined}
          onPress={() => router.push('/(app)/household/members')}
        />
        <NavRow
          icon={<History size={17} color="#A1A1AA" />}
          label="Household activity"
          onPress={() => router.push('/(app)/household/activity')}
        />
        <NavRow
          icon={<UserPlus size={17} color="#A1A1AA" />}
          label="Invitations"
          onPress={() => router.push('/(app)/household/invite')}
          last
        />
      </Card>

      {/* Danger zone */}
      <SectionTitle>Leaving</SectionTitle>
      <Card className="gap-3 p-4">
        <View className="flex-row gap-3">
          <LogOut size={18} color="#EF4444" />
          <View className="flex-1 gap-1">
            <AppText variant="subheading">Leave this flat</AppText>
            <Muted className="text-2xs leading-5">
              You’ll stop seeing its tasks and history. An admin can invite you back with a new
              code anytime.
            </Muted>
          </View>
        </View>
        <Button
          variant="danger"
          fullWidth
          disabled={isLastAdmin}
          onPress={() => setConfirmLeave(true)}
        >
          {`Leave ${active.name}`}
        </Button>
        {isLastAdmin ? (
          <Muted className="text-2xs">
            {members.length <= 1
              ? "You're the only member and admin here. Invite someone and make them an admin before you can leave."
              : "You're the only admin here. Make another flatmate an admin in Members before you can leave."}
          </Muted>
        ) : null}
      </Card>

      {/* Timezone picker */}
      <Sheet visible={tzPickerOpen} onClose={() => setTzPickerOpen(false)} title="Household timezone">
        <View className="gap-1">
          <Muted className="mb-1 text-2xs">
            Used for “today” schedules and reminder times.
          </Muted>
          {TIMEZONES.map((zone) => {
            const selected = zone === active.timezone;
            return (
              <Pressable
                key={zone}
                onPress={() => {
                  setTzPickerOpen(false);
                  // The form owns the draft; mirror the pick through its save.
                  void saveTimezone(zone);
                }}
                accessibilityRole="button"
                className="flex-row items-center gap-2 rounded-md border border-border bg-surface-alt px-3 py-3 active:opacity-75"
              >
                <AppText variant="body" className={`flex-1 ${selected ? 'font-label text-primary' : ''}`}>
                  {zone}
                </AppText>
                {selected ? <Check size={16} color="#F7A5A5" /> : null}
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      <Confirm
        visible={confirmLeave}
        title={`Leave ${active.name}?`}
        message="Your account stays active — you just won't have access to this flat's tasks and history anymore."
        confirmLabel="Leave"
        destructive
        loading={leaveMutation.isPending}
        onConfirm={() => void leave()}
        onCancel={() => setConfirmLeave(false)}
      />
    </Screen>
  );
}

/** Name + timezone form; remounts when the flat's name changes upstream. */
function SettingsForm({
  initialName,
  initialTimezone,
  saving,
  editable,
  onSave,
  onPickTimezone,
}: {
  initialName: string;
  initialTimezone: string;
  saving: boolean;
  editable: boolean;
  onSave: (patch: { name?: string; timezone?: string }) => Promise<void>;
  onPickTimezone: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [savedFlash, setSavedFlash] = useState(false);

  const trimmed = name.trim();
  const dirty = trimmed !== initialName;
  const valid = trimmed.length >= 1 && trimmed.length <= 60;

  const save = async () => {
    if (!valid || saving) return;
    try {
      await onSave({ name: trimmed });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch {
      /* the parent screen surfaces the error message */
    }
  };

  return (
    <Card className="gap-3 p-3.5">
      <Input
        label="Flat name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Sunrise Apartments 3B"
        editable={editable}
        maxLength={60}
        autoCapitalize="words"
        error={dirty && !valid ? 'Enter 1–60 characters.' : null}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />

      <View>
        <AppText variant="label" className="text-on-surface-variant">
          Timezone
        </AppText>
        <Pressable
          disabled={!editable}
          onPress={onPickTimezone}
          accessibilityRole="button"
          accessibilityLabel={`Timezone: ${initialTimezone}`}
          className="mt-1.5 min-h-14 flex-row items-center gap-2 rounded-lg border border-border bg-surface px-4 active:opacity-75"
        >
          <AppText variant="body" className="flex-1">
            {initialTimezone}
          </AppText>
          {editable ? <ChevronRight size={16} color="#52525B" /> : null}
        </Pressable>
        <Muted className="mt-1 text-2xs">
          Decides what &quot;today&quot; means for schedules and reminders.
        </Muted>
      </View>

      {dirty ? (
        <Button
          size="sm"
          disabled={!editable || !valid || saving}
          loading={saving}
          onPress={() => void save()}
        >
          {savedFlash ? 'Saved' : 'Save changes'}
        </Button>
      ) : savedFlash ? (
        <View className="flex-row items-center gap-1.5">
          <Check size={14} color="#4ADE80" />
          <Muted className="text-2xs">Saved</Muted>
        </View>
      ) : null}
    </Card>
  );
}

function NavRow({
  icon,
  label,
  value,
  onPress,
  last = false,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className={
        last
          ? 'flex-row items-center gap-3 px-4 py-3.5 active:opacity-70'
          : 'flex-row items-center gap-3 border-b border-border px-4 py-3.5 active:opacity-70'
      }
    >
      {icon}
      <AppText variant="subheading" className="flex-1">
        {label}
      </AppText>
      {value ? <Muted className="text-2xs">{value}</Muted> : null}
      <ChevronRight size={16} color="#52525B" />
    </Pressable>
  );
}
