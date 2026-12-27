import { router } from 'expo-router';
import {
  ChevronRight,
  LogOut,
  Settings,
  UserPlus,
  Users,
  X,
} from '@/components/ui/icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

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
import { useMembers } from '@/lib/queries/household';

/**
 * Profile — the personal screen.
 *
 * Identity (name/email), the doors into flat management, and signing out.
 */
export default function ProfileScreen() {
  const { user, profile, signOut, updateProfile } = useAuth();
  const { active, activeId, households, select } = useActiveHousehold();
  const membersQuery = useMembers(activeId);

  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const isAdmin = active?.role === 'admin';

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
