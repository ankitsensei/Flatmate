import { router } from 'expo-router';
import {
  Bell,
  Check,
  ChevronRight,
  LogOut,
  Settings,
  UserPlus,
  Users,
  X,
} from '@/components/ui/icons';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, Switch, View } from 'react-native';

import { Avatar, Badge } from '@/components/ui/Badge';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FlatSwitcher } from '@/components/household/FlatSwitcher';
import { Input } from '@/components/ui/Input';
import { Confirm } from '@/components/ui/Sheet';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import {
  registerForPush,
  syncDailyReminder,
  type PushRegistration,
} from '@/lib/notifications';
import { useMembers } from '@/lib/queries/household';
import {
  useNotificationPrefs,
  useUpdateNotificationPrefs,
  type PrefPatch,
} from '@/lib/queries/notifications';
import { formatTime24 } from '@/lib/scheduling';

/**
 * Profile — the personal screen.
 *
 * Three jobs: identity (name/email), the notification preferences for the
 * *current* flat (they are per-household, so they live here rather than in
 * flat settings), and the doors into flat management.
 */
export default function ProfileScreen() {
  const { user, profile, signOut, updateProfile } = useAuth();
  const { active, activeId, households, select } = useActiveHousehold();

  const prefsQuery = useNotificationPrefs(user?.id, activeId);
  const updatePrefs = useUpdateNotificationPrefs();
  const membersQuery = useMembers(activeId);

  const [prefError, setPrefError] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [push, setPush] = useState<PushRegistration | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const prefs = prefsQuery.data;
  const isAdmin = active?.role === 'admin';

  const refreshPush = useCallback(async () => {
    if (!user) return;
    setPush(await registerForPush(user.id, { prompt: false }));
  }, [user]);

  useEffect(() => {
    const handle = requestIdleCallback(() => void refreshPush(), { timeout: 1_000 });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPush();
    });
    return () => {
      cancelIdleCallback(handle);
      subscription.remove();
    };
  }, [refreshPush]);

  const enablePush = async () => {
    if (!user?.id || pushBusy) return;
    if (push?.status === 'denied') {
      await Linking.openSettings().catch(() => undefined);
      return;
    }
    setPushBusy(true);
    try {
      setPush(await registerForPush(user.id, { prompt: true }));
    } finally {
      setPushBusy(false);
    }
  };

  const savePatch = async (patch: PrefPatch) => {
    if (!user || !activeId) return;
    try {
      await updatePrefs.mutateAsync({ userId: user.id, householdId: activeId, patch });
      setPrefError(null);
      // The local reminder lives on the phone, so keep it in step with the
      // preference that was just saved.
      if ('daily_reminder' in patch || 'daily_reminder_time' in patch) {
        await syncDailyReminder({
          enabled: patch.daily_reminder ?? prefs?.daily_reminder ?? false,
          time: patch.daily_reminder_time ?? prefs?.daily_reminder_time ?? '09:00',
          householdName: active?.name,
        });
      }
    } catch (error) {
      setPrefError((error as Error).message);
    }
  };

  return (
    <Screen eyebrow="Account" title="Profile">
      {/* Identity */}
      <Card className="flex-row items-center gap-3.5 p-3.5">
        <Avatar
          name={profile?.full_name ?? user?.email ?? 'You'}
          uri={profile?.avatar_url}
          size={56}
        />
        <View className="flex-1 gap-1">
          <AppText variant="heading" numberOfLines={1}>
            {profile?.full_name || 'Your name'}
          </AppText>
          <Muted className="text-2xs" numberOfLines={1}>
            {user?.email}
          </Muted>
          {active ? (
            <View className="mt-1 flex-row items-center gap-2">
              <Badge tone="primary">{isAdmin ? 'Admin' : 'Member'}</Badge>
              <Muted className="flex-1 text-2xs" numberOfLines={1}>
                {active.name}
              </Muted>
            </View>
          ) : null}
        </View>
      </Card>

      {/* Name */}
      <SectionTitle>Your name</SectionTitle>
      {profile ? (
        <NameEditor
          key={profile.full_name}
          initial={profile.full_name}
          onSave={(fullName) => updateProfile({ full_name: fullName })}
        />
      ) : (
        <ListSkeleton count={1} />
      )}

      {/* Notifications — per flat */}
      <SectionTitle>Notifications · {active?.name ?? 'your flat'}</SectionTitle>
      <Card className="overflow-hidden p-0">
        <PushStatusRow
          push={push}
          busy={pushBusy}
          onPress={() => void enablePush()}
        />

        <View className="flex-row items-center gap-3 px-3.5 py-3">
          <Bell size={17} color="#F7A5A5" />
          <View className="flex-1">
            <AppText variant="subheading">Daily reminder</AppText>
            <Muted className="text-2xs">A morning nudge with what&apos;s due.</Muted>
          </View>
          <Switch
            value={prefs?.daily_reminder ?? false}
            disabled={!prefs || updatePrefs.isPending}
            onValueChange={(value) => void savePatch({ daily_reminder: value })}
            trackColor={{ true: '#F7A5A5', false: '#27272A' }}
            thumbColor="#FAFAFA"
          />
        </View>

        {prefs?.daily_reminder ? (
          <ReminderTimeRow
            key={prefs.daily_reminder_time}
            time={prefs.daily_reminder_time.slice(0, 5)}
            saving={updatePrefs.isPending}
            onSave={(time) => void savePatch({ daily_reminder_time: time })}
          />
        ) : null}

        <PrefRow
          label="Task completed"
          hint="When a flatmate records a chore as done."
          value={prefs?.completion_notifications ?? true}
          disabled={!prefs || updatePrefs.isPending}
          onChange={(value) => void savePatch({ completion_notifications: value })}
        />
        <PrefRow
          label="My turn in a rotation"
          hint="When a rotating chore becomes yours."
          value={prefs?.rotation_turn_notifications ?? true}
          disabled={!prefs || updatePrefs.isPending}
          onChange={(value) => void savePatch({ rotation_turn_notifications: value })}
        />
        <PrefRow
          label="Overdue nudge"
          hint="When something scheduled has slipped past."
          value={prefs?.overdue_reminders ?? true}
          disabled={!prefs || updatePrefs.isPending}
          onChange={(value) => void savePatch({ overdue_reminders: value })}
        />
        <PrefRow
          label="Invitations"
          hint="When someone invites you to a flat."
          value={prefs?.invitation_notifications ?? true}
          disabled={!prefs || updatePrefs.isPending}
          onChange={(value) => void savePatch({ invitation_notifications: value })}
        />

        {prefError ? (
          <View className="mx-4 mb-3 rounded-md border border-error/25 bg-error/10 px-3 py-2">
            <AppText variant="caption" className="text-error">
              {prefError}
            </AppText>
          </View>
        ) : null}
      </Card>

      {/* Every flat, plus ways to add another */}
      <SectionTitle>Your flats</SectionTitle>
      <FlatSwitcher
        households={households}
        activeId={activeId}
        onSelect={(householdId) => void select(householdId)}
        onJoin={() => router.push('/(app)/onboarding/join?from=profile')}
        onCreate={() => router.push('/(app)/onboarding/create?from=profile')}
      />

      {/* Flat management */}
      <SectionTitle>Current flat</SectionTitle>
      <Card className="overflow-hidden p-0">
        <NavRow
          icon={<Settings size={17} color="#A1A1AA" />}
          label="Flat settings"
          value={active?.name}
          onPress={() => router.push('/(app)/household/settings')}
        />
        <NavRow
          icon={<Users size={17} color="#A1A1AA" />}
          label="Members"
          value={membersQuery.data ? `${membersQuery.data.length}` : undefined}
          onPress={() => router.push('/(app)/household/members')}
          last={!isAdmin}
        />
        {isAdmin ? (
          <NavRow
            icon={<UserPlus size={17} color="#A1A1AA" />}
            label="Invite people"
            onPress={() => router.push('/(app)/household/invite')}
            last
          />
        ) : null}
      </Card>

      {/* Sign out */}
      <Button
        variant="secondary"
        fullWidth
        className="mt-1"
        icon={<LogOut size={15} color="#FAFAFA" />}
        onPress={() => setConfirmSignOut(true)}
      >
        Sign out
      </Button>

      <Confirm
        visible={confirmSignOut}
        title="Sign out?"
        message="You can sign back in anytime with your email and password."
        confirmLabel="Sign out"
        onConfirm={() => {
          setConfirmSignOut(false);
          void signOut();
        }}
        onCancel={() => setConfirmSignOut(false)}
      />
    </Screen>
  );
}

/** Shows whether this phone can actually receive remote push. */
function PushStatusRow({
  push,
  busy,
  onPress,
}: {
  push: PushRegistration | null;
  busy: boolean;
  onPress: () => void;
}) {
  const status = push?.status;
  const description =
    status === 'registered'
      ? 'This phone alerts you when a flatmate finishes a chore.'
      : status === 'denied'
        ? 'Blocked in system settings. Allow notifications to get alerts.'
        : status === 'unsupported'
          ? 'Remote push needs a physical phone.'
          : status === 'error'
            ? (push?.message ?? 'Could not turn on push on this phone.')
            : status === 'undetermined'
              ? 'Allow notifications to hear when a flatmate finishes a chore.'
              : 'Checking this phone…';

  return (
    <View className="flex-row items-center gap-3 border-b border-border px-3.5 py-3">
      <Bell size={17} color="#F7A5A5" />
      <View className="flex-1">
        <AppText variant="subheading">Push alerts</AppText>
        <Muted className="text-2xs">{description}</Muted>
      </View>
      {status === 'registered' ? (
        <Badge tone="success">On</Badge>
      ) : status === 'unsupported' ? (
        <Badge tone="neutral">Unavailable</Badge>
      ) : (
        <Button size="sm" variant="secondary" loading={busy} onPress={onPress}>
          {status === 'denied' ? 'Settings' : status === 'error' ? 'Retry' : 'Enable'}
        </Button>
      )}
    </View>
  );
}

/** One toggle row inside the notifications card. */
function PrefRow({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View className="flex-row items-center gap-3 border-t border-border px-3.5 py-3">
      <View className="flex-1">
        <AppText variant="subheading">{label}</AppText>
        <Muted className="text-2xs">{hint}</Muted>
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: '#F7A5A5', false: '#27272A' }}
        thumbColor="#FAFAFA"
      />
    </View>
  );
}

/** "09:00" style field that only appears while the daily reminder is on. */
function ReminderTimeRow({
  time,
  saving,
  onSave,
}: {
  time: string;
  saving: boolean;
  onSave: (time: string) => void;
}) {
  const [draft, setDraft] = useState(time);
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(draft);
  const dirty = draft !== time;

  return (
    <View className="flex-row items-end gap-2 border-t border-border px-3.5 py-3">
      <View className="flex-1">
        <Input
          label="Remind me at"
          value={draft}
          onChangeText={setDraft}
          placeholder="09:00"
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          hint={`24-hour clock — currently ${formatTime24(time)}`}
          error={dirty && !valid ? 'Use HH:MM, e.g. 21:30' : null}
          containerClassName="gap-1"
        />
      </View>
      <Button
        size="sm"
        variant={dirty && valid ? 'primary' : 'secondary'}
        disabled={!dirty || !valid || saving}
        loading={saving}
        icon={dirty && valid ? <Check size={14} color="#1A1A1C" /> : undefined}
        onPress={() => onSave(draft)}
        className="mb-1"
      >
        {dirty && valid ? 'Save' : 'Saved'}
      </Button>
    </View>
  );
}

/** Name field with an explicit save (deliberate, not save-on-every-keystroke). */
function NameEditor({
  initial,
  onSave,
}: {
  initial: string;
  onSave: (name: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = draft.trim();
  const dirty = trimmed !== initial;
  const valid = trimmed.length >= 1 && trimmed.length <= 60;

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(trimmed);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="gap-2.5 p-3.5">
      <Input
        value={draft}
        onChangeText={setDraft}
        placeholder="Your name"
        autoCapitalize="words"
        textContentType="name"
        maxLength={60}
        error={error ?? (dirty && !valid ? 'Enter 1–60 characters.' : null)}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      {dirty ? (
        <View className="flex-row gap-2">
          <Button
            size="sm"
            disabled={!valid || saving}
            loading={saving}
            onPress={() => void save()}
            className="flex-1"
          >
            Save name
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={saving}
            onPress={() => setDraft(initial)}
            className="flex-1"
            icon={<X size={14} color="#FAFAFA" />}
          >
            Cancel
          </Button>
        </View>
      ) : null}
    </Card>
  );
}

/** Navigation row used inside the "Flat" card. */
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
          ? 'flex-row items-center gap-3 px-3.5 py-3 active:opacity-70'
          : 'flex-row items-center gap-3 border-b border-border px-3.5 py-3 active:opacity-70'
      }
    >
      {icon}
      <AppText variant="subheading" className="flex-1">
        {label}
      </AppText>
      {value ? (
        <Muted className="max-w-[45%] text-2xs" numberOfLines={1}>
          {value}
        </Muted>
      ) : null}
      <ChevronRight size={15} color="#52525B" />
    </Pressable>
  );
}
