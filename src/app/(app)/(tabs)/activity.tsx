import { Activity as ActivityIcon, RefreshCw } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { groupActivityByDay } from '@/lib/activity';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { useActivity } from '@/lib/queries/tasks';
import { formatActivityTime, todayIn } from '@/lib/scheduling';

/**
 * Activity — the flat's timeline.
 *
 * Every mutation writes an activity row (mostly from database triggers), so
 * this feed is the audit trail: who completed what, who joined, what changed.
 * Newest first, grouped by day, with cursor pagination.
 */
export default function ActivityScreen() {
  const { active, activeId } = useActiveHousehold();
  const householdId = activeId ?? undefined;
  const today = todayIn(active?.timezone ?? 'Asia/Kolkata');

  const activityQuery = useActivity(householdId);
  const membersQuery = useMembers(householdId);

  const items = useMemo(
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

  const groups = useMemo(
    () => groupActivityByDay(items, today, active?.timezone ?? 'Asia/Kolkata'),
    [items, today, active?.timezone],
  );

  const isLoading = activityQuery.isLoading;

  return (
    <Screen
      title="Activity"
      subtitle={active?.name ? `What's been happening in ${active.name}` : undefined}
      right={
        <Pressable
          onPress={() => void activityQuery.refetch()}
          accessibilityRole="button"
          accessibilityLabel="Refresh activity"
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dsurface-sunken"
        >
          <RefreshCw size={18} className="text-neutral-700 dark:text-neutral-200" />
        </Pressable>
      }
    >
      {isLoading ? (
        <ListSkeleton count={5} />
      ) : activityQuery.isError ? (
        <Card className="gap-3 p-4">
          <AppText variant="body" className="text-danger">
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
            <View key={group.date} className="gap-2.5">
              <SectionTitle>{group.label}</SectionTitle>
              <Card className="gap-3 p-3.5">
                {group.items.map((item) => {
                  const actor = item.actor_id ? memberNames.get(item.actor_id) : undefined;
                  // Completion summaries already carry the name ("Ankit
                  // completed …"); the other actions do not, so add it.
                  const text =
                    actor && !item.summary.includes(actor)
                      ? `${actor} ${item.summary}`
                      : item.summary;

                  return (
                    <View key={item.id} className="flex-row items-start gap-3">
                      <View className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary-500" />
                      <View className="flex-1 gap-0.5">
                        <AppText variant="body" className="leading-5">
                          {text}
                        </AppText>
                        <Muted className="text-2xs">
                          {formatActivityTime(item.created_at, today)}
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
            <Muted className="pb-2 text-center text-2xs">You’ reached the beginning.</Muted>
          )}
        </>
      )}
    </Screen>
  );
}
