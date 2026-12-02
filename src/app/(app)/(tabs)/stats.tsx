import { BarChart3, CheckCircle2, CircleDashed, TriangleAlert } from '@/components/ui/icons';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { MetricTile } from '@/components/ui/MetricTile';
import { Segmented } from '@/components/ui/Segmented';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useStats } from '@/lib/queries/tasks';
import { addDays, formatDayLabel, todayIn } from '@/lib/scheduling';
import type { HouseholdStats, IsoDate } from '@/types/domain';

type Period = '7' | '30';

/**
 * Stats — fairness at a glance.
 *
 * Answers the two questions flatmates actually argue about: who is doing
 * their share, and which chores keep coming back. All numbers come from the
 * `household_stats` database function so client and server never disagree.
 *
 * Colour carries meaning: coral for chore volume, periwinkle for people.
 */
export default function StatsScreen() {
  const { active, activeId } = useActiveHousehold();
  const householdId = activeId ?? undefined;
  const timeZone = active?.timezone ?? 'Asia/Kolkata';
  const today = todayIn(timeZone);

  const [period, setPeriod] = useState<Period>('7');
  const days = Number(period);

  const from = useMemo(() => addDays(today, -(days - 1)), [today, days]);
  const statsQuery = useStats(householdId, from, today);
  const stats = statsQuery.data;

  return (
    <Screen
      eyebrow="Fairness"
      title="Stats"
      subtitle={active?.name ? `${active.name} · ${formatDayLabel(from, today)} – today` : undefined}
    >
      <Segmented<Period>
        options={[
          { value: '7', label: 'Last 7 days' },
          { value: '30', label: 'Last 30 days' },
        ]}
        value={period}
        onChange={setPeriod}
      />

      {statsQuery.isLoading ? (
        <ListSkeleton count={4} />
      ) : statsQuery.isError ? (
        <Card className="gap-3 p-4">
          <AppText variant="body" className="text-error">
            {(statsQuery.error as Error)?.message ?? 'Could not load the numbers.'}
          </AppText>
          <Button variant="secondary" size="sm" onPress={() => void statsQuery.refetch()}>
            Try again
          </Button>
        </Card>
      ) : !stats || isEmpty(stats) ? (
        <EmptyState
          icon={BarChart3}
          title="Nothing to show yet"
          message={`Complete a few chores and the last ${days} days will fill up with numbers.`}
        />
      ) : (
        <StatsContent stats={stats} today={today} />
      )}
    </Screen>
  );
}

function StatsContent({ stats, today }: { stats: HouseholdStats; today: IsoDate }) {
  // Count every completion a member took part in, not just the ones they
  // were the recorded performer for — shared chores are credited to all.
  const maxMember = Math.max(1, ...stats.by_member.map((m) => m.participations));
  const maxTask = Math.max(1, ...stats.by_task.map((t) => t.completions));
  const maxTrend = Math.max(1, ...stats.trend.map((t) => t.completions));

  return (
    <>
      {/* Headline numbers */}
      <View className="flex-row gap-2.5">
        <MetricTile
          icon={<CheckCircle2 size={16} color="#4ADE80" />}
          value={stats.totals.completions}
          label="Done"
          tint="#4ADE80"
        />
        <MetricTile
          icon={<CircleDashed size={16} color="#FCE570" />}
          value={stats.totals.due_today}
          label="Pending"
          tint="#FCE570"
        />
        <MetricTile
          icon={<TriangleAlert size={16} color="#EF4444" />}
          value={stats.totals.overdue}
          label="Overdue"
          tint="#EF4444"
        />
      </View>

      {/* Trend */}
      {stats.trend.length > 0 ? (
        <>
          <SectionTitle>Day by day</SectionTitle>
          <Card className="p-4">
            <View className="h-24 flex-row items-end gap-1 border-b border-border pb-1">
              {stats.trend.map((point) => (
                <View key={point.day} className="flex-1 items-center">
                  <View
                    className="w-full rounded-t-sm bg-coral"
                    style={{
                      height: `${point.completions === 0 ? 0 : Math.max(4, Math.round((point.completions / maxTrend) * 100))}%`,
                    }}
                  />
                </View>
              ))}
            </View>
            <View className="mt-2 flex-row justify-between">
              <Muted className="text-2xs">{formatDayLabel(stats.trend[0]!.day, today)}</Muted>
              <Muted className="text-2xs">
                {formatDayLabel(stats.trend[stats.trend.length - 1]!.day, today)}
              </Muted>
            </View>
          </Card>
        </>
      ) : null}

      {/* Fairness leaderboard */}
      {stats.by_member.length > 0 ? (
        <>
          <SectionTitle>Who&apos;s pulling their weight?</SectionTitle>
          <Card className="gap-4 p-4">
            {stats.by_member.map((member) => (
              <View key={member.user_id} className="gap-1.5">
                <View className="flex-row items-baseline justify-between gap-2">
                  <AppText variant="subheading" className="flex-1" numberOfLines={1}>
                    {member.name || 'Someone'}
                  </AppText>
                  <AppText variant="mono" className="text-2xs text-on-surface-variant">
                    {member.participations} done · {member.share_pct}%
                  </AppText>
                </View>
                <View className="h-1.5 w-full overflow-hidden rounded-full bg-surface-alt">
                  <View
                    className="h-full rounded-full bg-secondary"
                    style={{
                      width: `${Math.max(2, Math.round((member.participations / maxMember) * 100))}%`,
                    }}
                  />
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {/* Busiest chores */}
      {stats.by_task.length > 0 ? (
        <>
          <SectionTitle>Most completed</SectionTitle>
          <Card className="gap-3 p-4">
            {stats.by_task.slice(0, 6).map((task) => (
              <View key={task.task_id} className="gap-1.5">
                <View className="flex-row items-baseline justify-between gap-2">
                  <AppText variant="body" className="flex-1" numberOfLines={1}>
                    {task.title}
                  </AppText>
                  <AppText variant="mono" className="text-2xs text-on-surface-variant">
                    {task.completions}×
                  </AppText>
                </View>
                <View className="h-1.5 w-full overflow-hidden rounded-full bg-surface-alt">
                  <View
                    className="h-full rounded-full bg-coral"
                    style={{
                      width: `${Math.max(2, Math.round((task.completions / maxTask) * 100))}%`,
                    }}
                  />
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}

function isEmpty(stats: HouseholdStats): boolean {
  return (
    stats.totals.completions === 0 &&
    stats.totals.due_today === 0 &&
    stats.totals.overdue === 0 &&
    stats.by_task.length === 0
  );
}
