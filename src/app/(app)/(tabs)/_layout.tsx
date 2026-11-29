import { Tabs } from 'expo-router';
import { useColorScheme } from 'react-native';
import {
  House,
  ListChecks,
  Activity as ActivityIcon,
  BarChart3,
  User,
} from 'lucide-react-native';

/**
 * Bottom tab bar.
 *
 * Five destinations, ordered by how often they are used: the dashboard first
 * because it answers "what do I need to do today?" in one glance.
 */
export default function TabsLayout() {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';

  const active = dark ? '#34d399' : '#059669';
  const inactive = dark ? '#9aa09d' : '#8a8378';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: active,
        tabBarInactiveTintColor: inactive,
        tabBarStyle: {
          backgroundColor: dark ? '#1c1e1e' : '#ffffff',
          borderTopColor: dark ? '#2a2d2d' : '#e7e3de',
          borderTopWidth: 1,
          height: 84,
          paddingTop: 8,
          paddingBottom: 26,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: dark ? '#131414' : '#faf9f7' },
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
