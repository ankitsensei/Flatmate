import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { Activity as ActivityIcon, RefreshCw } from '@/components/ui/icons';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { activityActors, groupActivityByDay, activityTimestamp } from '@/lib/activity';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { useActivity } from '@/lib/queries/tasks';
import { formatActivityTimeIn, todayIn } from '@/lib/scheduling';

type ActivityItem = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  payload: Record<string, unknown>;
  created_at: string;
};

/**
 * Household activity — the flat's complete audit trail.
 *
 * Every mutation writes an activity row (mostly from database triggers), so
 * this feed shows who completed what, when the chore was actually done, and
 * which account tapped the completion button. Newest first, grouped by day,
 * with cursor pagination.
 */
export function HouseholdActivityScreen({ showBack = false }: { showBack?: boolean }) {
  const { active, activeId } = useActiveHousehold();
  const householdId = activeId ?? undefined;
  const timezone = active?.timezone ?? 'Asia/Kolkata';
  const today = todayIn(timezone);

  const activityQuery = useActivity(householdId);
  const membersQuery = useMembers(householdId);

  const items = useMemo<ActivityItem[]>(
    () => activityQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [activityQuery.data],
  );

  const memberNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of membersQuery.data ?? []) {
      if (m.profile.full_name) map.set(m.user_id, m.profile.full_name);
    }
    return map;
  }, [membersQuery.data]);

  const groups = useMemo(() => {
    // A backfilled completion belongs on the day it happened, not the day it
    // was logged. Sort by that timestamp before grouping so groups stay in
    // descending order even when a past chore is recorded today.
    const ordered = [...items].sort((a, b) => {
      const delta = Date.parse(activityTimestamp(b)) - Date.parse(activityTimestamp(a));
      return Number.isNaN(delta) ? 0 : delta;
    });
    return groupActivityByDay(ordered, today, timezone, activityTimestamp);
  }, [items, today, timezone]);

  return (
    <Screen
      eyebrow="Audit trail"
      title="Household activity"
      subtitle={active?.name ? `What's been happening in ${active.name}` : undefined}
      showBack={showBack}
      right={
        <Pressable
          onPress={() => void activityQuery.refetch()}
          accessibilityRole="button"
          accessibilityLabel="Refresh activity"
          hitSlop={8}
          className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
        >
          <RefreshCw size={15} color="#FAFAFA" />
        </Pressable>
      }
    >
      {activityQuery.isLoading ? (
        <ListSkeleton count={5} />
      ) : activityQuery.isError ? (
        <Card className="gap-3 p-4">
          <AppText variant="body" className="text-error">
            {(activityQuery.error as Error)?.message ?? 'Could not load the activity feed.'}
          </AppText>
          <Button variant="secondary" size="sm" onPress={() => void activityQuery.refetch()}>
            Try again
          </Button>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ActivityIcon}
          title="No activity yet"
          message="Completed chores, new tasks and membership changes will show up here as your flat gets going."
        />
      ) : (
        <>
          {groups.map((group) => (
            <View key={group.date} className="gap-2">
              <SectionTitle>{group.label}</SectionTitle>
              <Card className="overflow-hidden p-0">
                {group.items.map((item, index) => {
                  const actor = item.actor_id ? memberNames.get(item.actor_id) : undefined;
                  // Completion summaries already carry the names ("Adarsh &
                  // Anmol completed …"); the other actions do not, so add the
                  // actor. Never prefix a completion: the confirmer may not be
                  // one of the people being credited.
                  const text =
                    actor &&
                    item.action !== 'task_completed' &&
                    !item.summary.includes(actor)
                      ? `${actor} ${item.summary}`
                      : item.summary;

                  const actors = activityActors(item, (id) => memberNames.get(id));
                  const actorDetail = actors
                    ? [
                        actors.performer ? `Done by ${actors.performer}` : null,
                        actors.checkedBy ? `Checked by ${actors.checkedBy}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '';

                  return (
                    <View
                      key={item.id}
                      className={
                        index < group.items.length - 1
                          ? 'flex-row items-start gap-2.5 border-b border-border px-3.5 py-2.5'
                          : 'flex-row items-start gap-2.5 px-3.5 py-2.5'
                      }
                    >
                      <View className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      <View className="flex-1 gap-0.5">
                        <AppText variant="body" className="leading-5">
                          {text}
                        </AppText>
                        {actorDetail ? <Muted className="text-2xs">{actorDetail}</Muted> : null}
                        <Muted className="text-2xs">
                          {formatActivityTimeIn(activityTimestamp(item), today, timezone)}
                        </Muted>
                      </View>
                    </View>
                  );
                })}
              </Card>
            </View>
          ))}

          {activityQuery.hasNextPage ? (
            <Button
              variant="secondary"
              fullWidth
              loading={activityQuery.isFetchingNextPage}
              onPress={() => void activityQuery.fetchNextPage()}
            >
              Load older activity
            </Button>
          ) : (
            <Muted className="pb-2 text-center text-2xs">You&apos;ve reached the beginning.</Muted>
          )}
        </>
      )}
    </Screen>
  );
}
