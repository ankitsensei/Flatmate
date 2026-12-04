import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AURA } from '@/components/ui/aura';
import { cn } from '@/components/ui/cn';
import {
  BarChart3,
  Home,
  ListChecks,
  Plus,
  User,
  type LucideIcon,
} from '@/components/ui/icons';
import { useActiveHousehold } from '@/lib/household/active-household';

/**
 * Bottom navigation: four destinations plus a raised coral FAB in the middle
 * for household admins (task creation is admin-only).
 *
 * Activity is intentionally absent — it is the flat's audit trail, reached
 * from the Home feed header rather than treated as a primary destination.
 * The FAB is the one element in the chrome allowed a coloured aura; everything
 * else is separated by hairlines.
 */

type TabName = 'index' | 'tasks' | 'stats' | 'profile';

const TABS: { name: TabName; label: string; Icon: LucideIcon }[] = [
  { name: 'index', label: 'Home', Icon: Home },
  { name: 'tasks', label: 'Tasks', Icon: ListChecks },
  { name: 'stats', label: 'Stats', Icon: BarChart3 },
  { name: 'profile', label: 'Profile', Icon: User },
];

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { households, activeId } = useActiveHousehold();
  const activeName = state.routes[state.index]?.name;
  const isAdmin = households.find((h) => h.id === activeId)?.role === 'admin';

  const renderTab = ({ name, label, Icon }: (typeof TABS)[number]) => {
    const route = state.routes.find((r) => r.name === name);
    const active = activeName === name;

    return (
      <Pressable
        key={name}
        onPress={() => route && navigateToTab(route.key)}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        className="flex-1 items-center gap-1 py-2 active:opacity-60"
      >
        <Icon size={22} color={active ? '#F7A5A5' : '#71717A'} />
        <Text
          className={cn(
            'font-label text-3xs uppercase tracking-[1px]',
            active ? 'text-primary' : 'text-on-surface-variant',
          )}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View
      className="border-t border-border bg-background"
      style={{ paddingBottom: Math.max(insets.bottom, 10) }}
    >
      <View className="flex-row items-end px-2 pt-1">
        {TABS.slice(0, 2).map(renderTab)}

        {isAdmin ? (
          <View className="flex-1 items-center">
            <Pressable
              onPress={() => router.push('/task/new')}
              accessibilityRole="button"
              accessibilityLabel="New task"
              style={AURA}
              className="-mt-7 h-14 w-14 items-center justify-center rounded-full border-4 border-background bg-primary active:opacity-80"
            >
              <Plus size={26} color="#1A1A1C" />
            </Pressable>
            <Text className="mt-1 font-label text-3xs uppercase tracking-[1px] text-primary">
              New
            </Text>
          </View>
        ) : null}

        {TABS.slice(2).map(renderTab)}
      </View>
    </View>
  );
}
