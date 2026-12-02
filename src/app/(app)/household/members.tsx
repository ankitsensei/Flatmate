import { router } from 'expo-router';
import { ShieldCheck, UserMinus, UserPlus } from '@/components/ui/icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Avatar, Badge } from '@/components/ui/Badge';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Confirm, Sheet } from '@/components/ui/Sheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers, useRemoveMember, useSetMemberRole } from '@/lib/queries/household';
import type { Member } from '@/types/domain';

/**
 * Members — everyone living in the flat.
 *
 * Admins can change roles and remove people (both go through SECURITY
 * DEFINER functions, so the database is the authority even if this UI is
 * bypassed). Members see the same list read-only.
 */
export default function MembersScreen() {
  const { user } = useAuth();
  const { active, activeId } = useActiveHousehold();

  const membersQuery = useMembers(activeId);
  const setRoleMutation = useSetMemberRole();
  const removeMutation = useRemoveMember();

  const [selected, setSelected] = useState<Member | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);

  const members = membersQuery.data ?? [];
  const isAdmin = active?.role === 'admin';
  const viewerId = user?.id ?? '';

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const changeRole = async (member: Member, role: 'admin' | 'member') => {
    if (!activeId) return;
    setSelected(null);
    await run(() =>
      setRoleMutation.mutateAsync({
        householdId: activeId,
        userId: member.user_id,
        role,
      }),
    );
  };

  const confirmRemove = async () => {
    const member = confirmTarget;
    setConfirmTarget(null);
    if (!member || !activeId) return;
    await run(async () => {
      await removeMutation.mutateAsync({ householdId: activeId, userId: member.user_id });
      // Removing yourself is leaving: the list you were just looking at no
      // longer contains you, so step back instead of showing stale rows.
      if (member.user_id === viewerId) router.back();
    });
  };

  return (
    <Screen
      eyebrow="Household"
      title="Members"
      subtitle={active ? `${active.name} · ${members.length || '…'} ${members.length === 1 ? 'person' : 'people'}` : undefined}
      showBack
      footer={
        isAdmin ? (
          <Button
            fullWidth
            icon={<UserPlus size={18} color="#1A1A1C" />}
            onPress={() => router.push('/(app)/household/invite')}
          >
            Invite people
          </Button>
        ) : (
          <Muted className="text-center text-2xs">Only flat admins can invite people.</Muted>
        )
      }
    >
      {error ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-2.5">
          <AppText variant="caption" className="text-error">
            {error}
          </AppText>
        </View>
      ) : null}

      {membersQuery.isLoading ? (
        <ListSkeleton count={3} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No members found"
          message="This shouldn't happen — pull to refresh, or invite your flatmates to get going."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          {members.map((member, index) => {
            const isSelf = member.user_id === viewerId;
            const tappable = isAdmin && !isSelf;
            const last = index === members.length - 1;
            return (
              <Pressable
                key={member.user_id}
                disabled={!tappable}
                onPress={() => setSelected(member)}
                accessibilityRole={tappable ? 'button' : 'text'}
                accessibilityLabel={tappable ? `Manage ${member.profile.full_name}` : undefined}
                className={cn(
                  'flex-row items-center gap-3 px-4 py-3.5',
                  !last && 'border-b border-border',
                  tappable && 'active:opacity-70',
                )}
              >
                <Avatar
                  name={member.profile.full_name || 'Someone'}
                  uri={member.profile.avatar_url}
                  size={40}
                />
                <View className="flex-1 gap-0.5">
                  <View className="flex-row items-center gap-1.5">
                    <AppText variant="subheading" numberOfLines={1}>
                      {member.profile.full_name || 'Someone'}
                    </AppText>
                    {isSelf ? <Muted className="text-2xs">(you)</Muted> : null}
                  </View>
                  <Muted className="text-2xs" numberOfLines={1}>
                    {member.profile.email || '—'}
                  </Muted>
                </View>
                {member.role === 'admin' ? <Badge tone="primary">Admin</Badge> : null}
              </Pressable>
            );
          })}
        </Card>
      )}

      {!isAdmin && !membersQuery.isLoading && members.length > 0 ? (
        <Muted className="text-center text-2xs">
          Only admins can change roles or remove people.
        </Muted>
      ) : null}

      {/* Admin action sheet for one member */}
      <Sheet
        visible={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.profile.full_name || 'Member'}
      >
        {selected ? (
          <View className="gap-2.5">
            <Muted className="text-2xs">{selected.profile.email || '—'}</Muted>

            {selected.role === 'admin' ? (
              <Button
                variant="secondary"
                fullWidth
                icon={<ShieldCheck size={16} color="#FAFAFA" />}
                onPress={() => void changeRole(selected, 'member')}
                loading={setRoleMutation.isPending}
              >
                Demote to member
              </Button>
            ) : (
              <Button
                variant="secondary"
                fullWidth
                icon={<ShieldCheck size={16} color="#FAFAFA" />}
                onPress={() => void changeRole(selected, 'admin')}
                loading={setRoleMutation.isPending}
              >
                Make admin
              </Button>
            )}

            <Button
              variant="danger"
              fullWidth
              icon={<UserMinus size={16} color="#fff" />}
              onPress={() => {
                setConfirmTarget(selected);
                setSelected(null);
              }}
            >
              Remove from flat
            </Button>
          </View>
        ) : null}
      </Sheet>

      <Confirm
        visible={confirmTarget !== null}
        title={`Remove ${confirmTarget?.profile.full_name ?? 'this member'}?`}
        message="They will lose access to this household. You can invite them again later."
        confirmLabel="Remove"
        destructive
        loading={removeMutation.isPending}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setConfirmTarget(null)}
      />
    </Screen>
  );
}
