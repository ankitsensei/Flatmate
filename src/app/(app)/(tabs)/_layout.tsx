import { Tabs } from 'expo-router';
import {
  House,
  ListChecks,
  Activity as ActivityIcon,
  BarChart3,
  User,
} from 'lucide-react-native';

import { palette, useIsDark } from '@/config/theme';

/**
 * Bottom tab bar.
 *
 * Five destinations, ordered by how often they are used: the dashboard first
 * because it answers "what do I need to do today?" in one glance.
 * Colours come from the shared palette so the bar always matches the screen
 * backgrounds above it.
 */
export default function TabsLayout() {
  const isDark = useIsDark();
  const colors = isDark ? palette.dark : palette.light;

  const active = isDark ? colors.primary : colors.primaryStrong;
  const inactive = colors.muted;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: active,
        tabBarInactiveTintColor: inactive,
        tabBarStyle: {
          backgroundColor: colors.raised,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 84,
          paddingTop: 8,
          paddingBottom: 26,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <House size={size} color={color} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
          tabBarIcon: ({ color, size }) => <ListChecks size={size} color={color} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          title: 'Activity',
          tabBarIcon: ({ color, size }) => (
            <ActivityIcon size={size} color={color} strokeWidth={2} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarIcon: ({ color, size }) => (
            <BarChart3 size={size} color={color} strokeWidth={2} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <User size={size} color={color} strokeWidth={2} />,
        }}
      />
    </Tabs>
  );
}
