/**
 * Central query keys. Every cache entry in the app is derived from these so
 * invalidation after a mutation is one line and never misses a screen.
 */
export const qk = {
  session: ['session'] as const,
  profile: ['profile'] as const,
  households: (userId: string) => ['households', userId] as const,
  household: (id: string) => ['household', id] as const,
  members: (id: string) => ['members', id] as const,
  invitations: (id: string) => ['invitations', id] as const,
  tasks: (id: string) => ['tasks', id] as const,
  task: (id: string) => ['task', id] as const,
  assignments: (id: string, date: string) => ['assignments', id, date] as const,
  assignmentsRange: (id: string, from: string, to: string) =>
    ['assignments', id, 'range', from, to] as const,
  history: (taskId: string, filters: unknown) => ['history', taskId, filters] as const,
  rotation: (taskId: string) => ['rotation', taskId] as const,
  activity: (id: string, cursor: string | null) => ['activity', id, cursor] as const,
  stats: (id: string, from: string, to: string) => ['stats', id, from, to] as const,
  notifications: (id: string) => ['notification-prefs', id] as const,
  pushTokens: (userId: string) => ['push-tokens', userId] as const,
} as const;
