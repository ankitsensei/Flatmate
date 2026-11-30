import { BarChart3, CheckCircle2, CircleDashed, TriangleAlert } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Segmented } from '@/components/ui/Segmented';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useStats } from '@/lib/queries/tasks';
import {
  addDays,
  formatDayLabel,
  percentage,
  todayIn,
} from '@/lib/scheduling';
import type { HouseholdStats, IsoDate } from '@/types/domain';

type Period = '7' | '30';

/**
 * Stats — fairness at a glance.
 *
 * Answers the two questions flatmates actually argue about: who is doing
 * their share, and which chores keep coming back. All numbers come from the
 * `household_stats` database function so client and server never disagree.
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
          <AppText variant="body" className="text-danger">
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
  const maxMember = Math.max(1, ...stats.by_member.map((m) => m.led));
  const maxTask = Math.max(1, ...stats.by_task.map((t) => t.completions));
  const maxTrend = Math.max(1, ...stats.trend.map((t) => t.count));

  return (
    <>
      {/* Headline numbers */}
      <View className="flex-row gap-2.5">
        <Tile
          icon={<CheckCircle2 size={16} color="#16a34a" />}
          value={stats.total_completions}
          label="Done"
          tone="success"
        />
        <Tile
          icon={<CircleDashed size={16} color="#d97706" />}
          value={stats.pending_assignments}
          label="Pending"
          tone="warning"
        />
        <Tile
          icon={<TriangleAlert size={16} color="#dc2626" />}
          value={stats.overdue_assignments}
          label="Overdue"
          tone="danger"
        />
      </View>

      {/* Trend */}
      {stats.trend.length > 0 ? (
        <>
          <SectionTitle>Day by day</SectionTitle>
          <Card className="p-4">
            <View className="h-24 flex-row items-end gap-1">
              {stats.trend.map((point) => (
                <View key={point.date} className="flex-1 items-center gap-1">
                  <View
                    className="w-full rounded-t-sm bg-primary-500/85"
                    style={{
                      height: `${Math.max(4, Math.round((point.count / maxTrend) * 100))}%`,
                    }}
                  />
                </View>
              ))}
            </View>
            <View className="mt-2 flex-row justify-between">
              <Muted className="text-2xs">{formatDayLabel(stats.trend[0]!.date, today)}</Muted>
              <Muted className="text-2xs">
                {formatDayLabel(stats.trend[stats.trend.length - 1]!.date, today)}
              </Muted>
            </View>
          </Card>
        </>
      ) : null}

      {/* Fairness leaderboard */}
      {stats.by_member.length > 0 ? (
        <>
          <SectionTitle>Who’s pulling their weight?</SectionTitle>
          <Card className="gap-4 p-4">
            {stats.by_member.map((member) => {
              const share = percentage(member.led, stats.total_completions);
              return (
                <View key={member.user_id} className="gap-1.5">
                  <View className="flex-row items-baseline justify-between gap-2">
                    <AppText variant="body" className="flex-1 font-semibold" numberOfLines={1}>
                      {member.full_name || 'Someone'}
                    </AppText>
                    <Muted className="text-2xs">
                      {member.led} done · {share}%
                    </Muted>
                  </View>
                  <View className="h-2.5 w-full overflow-hidden rounded-full bg-surface-sunken dark:bg-dsurface-sunken">
                    <View
                      className="h-full rounded-full bg-primary-500"
                      style={{ width: `${Math.max(2, Math.round((member.led / maxMember) * 100))}%` }}
                    />
                  </View>
                </View>
              );
            })}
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
                  <Muted className="text-2xs">{task.completions}×</Muted>
                </View>
                <View className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken dark:bg-dsurface-sunken">
                  <View
                    className="h-full rounded-full bg-primary-400"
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

function Tile({
  icon,
  value,
  label,
  tone,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  tone: 'success' | 'warning' | 'danger';
}) {
  const bg =
    tone === 'success' ? 'bg-success/10' : tone === 'warning' ? 'bg-warning/10' : 'bg-danger/10';

  return (
    <Card className={['flex-1 items-center gap-1 py-3', bg].join(' ')}>
      <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-raised dark:bg-dsurface-raised">
        {icon}
      </View>
      <AppText variant="title" className="text-xl">
        {value}
      </AppText>
      <Muted className="text-2xs">{label}</Muted>
    </Card>
  );
}

function isEmpty(stats: HouseholdStats): boolean {
  return (
    stats.total_completions === 0 &&
    stats.by_member.length === 0 &&
    stats.by_task.length === 0 &&
    stats.trend.length === 0
  );
}
