import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { qk } from '@/lib/queries/keys';
import { supabase } from '@/lib/supabase/client';
import { isOfflineError, toUserMessage } from '@/lib/supabase/errors';
import type {
  Assignment,
  Completion,
  HouseholdStats,
  RotationState,
  ScheduleType,
  Task,
  TaskCategory,
} from '@/types/domain';

// ── Tasks ────────────────────────────────────────────────────────────────────

export type TaskWithSchedule = Task & {
  schedule: {
    id: string;
    kind: ScheduleType;
    config: Record<string, unknown>;
    reminder_enabled: boolean;
    reminder_time: string;
    version: number;
  } | null;
};

const TASK_SELECT =
  'id, household_id, title, description, category, icon, color, schedule_type, state, start_date, end_date, archived_at, created_by, created_at, updated_at, ' +
  'schedule:task_schedules(id, kind, config, reminder_enabled, reminder_time, version)';

export function useTasks(householdId: string | null | undefined, includeArchived = false) {
  return useQuery({
    queryKey: [...qk.tasks(householdId ?? ''), includeArchived],
    enabled: !!householdId,
    // Task edits invalidate this key; ordinary tab switches should not.
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<TaskWithSchedule[]> => {
      let query = supabase
        .from('tasks')
        .select(TASK_SELECT)
        .eq('household_id', householdId!)
        .order('created_at', { ascending: false });

      if (!includeArchived) query = query.eq('state', 'active');

      const { data, error } = await query;
      if (error) throw new Error(toUserMessage(error));

      // `schedule` comes back as an array because of the join; flatten it.
      return ((data ?? []) as unknown as (Task & { schedule: unknown[] })[]).map((row) => ({
        ...row,
        schedule: Array.isArray(row.schedule) ? (row.schedule[0] ?? null) : row.schedule,
      })) as TaskWithSchedule[];
    },
  });
}

export function useTask(taskId: string | null | undefined) {
  return useQuery({
    queryKey: qk.task(taskId ?? ''),
    enabled: !!taskId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<TaskWithSchedule> => {
      const { data, error } = await supabase
        .from('tasks')
        .select(TASK_SELECT)
        .eq('id', taskId!)
        .maybeSingle();
      if (error) throw new Error(toUserMessage(error));
      if (!data) throw new Error("That task doesn't exist.");
      const row = data as unknown as Task & { schedule: unknown[] };
      return {
        ...row,
        schedule: Array.isArray(row.schedule) ? (row.schedule[0] ?? null) : row.schedule,
      } as TaskWithSchedule;
    },
  });
}

// ── Assignments (what is due on a day) ──────────────────────────────────────

export type AssignmentWithTask = Assignment & {
  task: TaskWithSchedule;
  assignees: string[];
};

const ASSIGNMENT_SELECT =
  'id, household_id, task_id, assigned_date, status, due_time, completed_at, completed_by, schedule_version, ' +
  'task:tasks(' +
  TASK_SELECT +
  '), assignees:task_assignment_assignees(user_id)';

function mapAssignments(rows: unknown[]): AssignmentWithTask[] {
  // `assignees`/`task` come back as joined rows, not as the domain shape, so
  // the raw row type is built with Omit instead of an intersection.
  type AssignmentRow = Omit<Assignment, 'assignees'> & {
    task: unknown;
    assignees: { user_id: string }[] | null;
  };

  return (rows as AssignmentRow[]).map((row) => ({
      ...row,
      task: {
        ...(row.task as Task),
        schedule: Array.isArray((row.task as Task & { schedule: unknown[] }).schedule)
          ? (((row.task as Task & { schedule: unknown[] }).schedule[0] ?? null) as Task['schedule'])
          : ((row.task as Task & { schedule: unknown[] }).schedule as Task['schedule']),
      } as TaskWithSchedule,
      assignees: (row.assignees ?? []).map((a) => a.user_id),
    }),
  );
}

/** All assignments due between two dates (inclusive), newest first. */
export function useAssignments(householdId: string | null | undefined, from: string, to: string) {
  return useQuery({
    queryKey: qk.assignmentsRange(householdId ?? '', from, to),
    enabled: !!householdId,
    queryFn: async (): Promise<AssignmentWithTask[]> => {
      const { data, error } = await supabase
        .from('task_assignments')
        .select(ASSIGNMENT_SELECT)
        .eq('household_id', householdId!)
        .gte('assigned_date', from)
        .lte('assigned_date', to)
        .order('assigned_date', { ascending: false });

      if (error) throw new Error(toUserMessage(error));
      return mapAssignments(data ?? []);
    },
  });
}

/** A single day's assignments — the dashboard's main source. */
export function useDayAssignments(householdId: string | null | undefined, date: string) {
  return useQuery({
    queryKey: qk.assignments(householdId ?? '', date),
    enabled: !!householdId,
    queryFn: async (): Promise<AssignmentWithTask[]> => {
      const { data, error } = await supabase
        .from('task_assignments')
        .select(ASSIGNMENT_SELECT)
        .eq('household_id', householdId!)
        .eq('assigned_date', date)
        .order('created_at', { ascending: true });

      if (error) throw new Error(toUserMessage(error));
      return mapAssignments(data ?? []);
    },
  });
}

// ── History ──────────────────────────────────────────────────────────────────

export type CompletionWithRelations = Completion & { contributors: string[] };

type HistoryFilters = {
  from?: string;
  to?: string;
  memberId?: string | null;
  limit?: number;
};

const COMPLETION_SELECT =
  'id, household_id, task_id, assignment_id, completion_date, performed_at, assigned_to, completed_by, performed_by, status, notes, ' +
  'corrects, corrected_by, corrected_at, created_at, ' +
  'contributors:task_completion_contributors(user_id), ' +
  'task:tasks(id, title, category, icon, color)';

function mapCompletions(rows: unknown[]): CompletionWithRelations[] {
  type CompletionRow = Omit<Completion, 'contributors'> & {
    contributors: { user_id: string }[] | null;
  };

  return (rows as CompletionRow[]).map((row) => ({
    ...row,
    contributors: (row.contributors ?? []).map((c) => c.user_id),
  }));
}

/**
 * "Who did this task last time?" — the answer the whole app exists for.
 */
export function useTaskHistory(taskId: string | null | undefined, filters: HistoryFilters = {}) {
  const { from, to, memberId, limit = 100 } = filters;
  return useQuery({
    queryKey: qk.history(taskId ?? '', filters),
    enabled: !!taskId,
    queryFn: async (): Promise<CompletionWithRelations[]> => {
      let query = supabase
        .from('task_completions')
        .select(COMPLETION_SELECT)
        .eq('task_id', taskId!)
        .order('completion_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit);

      if (from) query = query.gte('completion_date', from);
      if (to) query = query.lte('completion_date', to);

      const { data, error } = await query;
      if (error) throw new Error(toUserMessage(error));

      const all = mapCompletions(data ?? []);
      return memberId ? all.filter((c) => c.performed_by === memberId) : all;
    },
  });
}

// ── Rotation ─────────────────────────────────────────────────────────────────

export function useRotation(taskId: string | null | undefined) {
  return useQuery({
    queryKey: qk.rotation(taskId ?? ''),
    enabled: !!taskId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<RotationState | null> => {
      const { data, error } = await supabase
        .from('rotation_states')
        .select(
          'task_id, household_id, member_ids, current_index, current_member_id, version, last_completed_at, last_completed_by',
        )
        .eq('task_id', taskId!)
        .maybeSingle();
      if (error) throw new Error(toUserMessage(error));
      return (data as RotationState | null) ?? null;
    },
  });
}

/** Every rotation in the household — powers "whose turn is next?". */
export function useRotations(householdId: string | null | undefined) {
  return useQuery({
    queryKey: [...qk.rotation('all'), householdId],
    enabled: !!householdId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<(RotationState & { task: Pick<Task, 'id' | 'title' | 'category' | 'icon' | 'color' | 'state'> })[]> => {
      const { data, error } = await supabase
        .from('rotation_states')
        .select(
          'task_id, household_id, member_ids, current_index, current_member_id, version, last_completed_at, last_completed_by, ' +
            'task:tasks(id, title, category, icon, color, state)',
        )
        .eq('household_id', householdId!);

      if (error) throw new Error(toUserMessage(error));
      return ((data ?? []) as unknown as (RotationState & { task: Task })[]).map((row) => ({
        ...row,
        task: {
          id: row.task.id,
          title: row.task.title,
          category: row.task.category,
          icon: row.task.icon,
          color: row.task.color,
          state: row.task.state,
        },
      }));
    },
  });
}

/** The last N completions in the household — "recently completed". */
export function useRecentCompletions(householdId: string | null | undefined, limit = 6) {
  return useQuery({
    queryKey: ['recent-completions', householdId, limit],
    enabled: !!householdId,
    queryFn: async (): Promise<CompletionWithRelations[]> => {
      const { data, error } = await supabase
        .from('task_completions')
        .select(COMPLETION_SELECT)
        .eq('household_id', householdId!)
        .eq('status', 'completed')
        .order('performed_at', { ascending: false })
        .limit(limit);

      if (error) throw new Error(toUserMessage(error));
      return mapCompletions(data ?? []);
    },
  });
}

/** All completions recorded on one date (household timezone). */
export function useCompletionsForDate(householdId: string | null | undefined, date: string) {
  return useQuery({
    queryKey: ['completions', householdId, date],
    enabled: !!householdId,
    queryFn: async (): Promise<CompletionWithRelations[]> => {
      const { data, error } = await supabase
        .from('task_completions')
        .select(COMPLETION_SELECT)
        .eq('household_id', householdId!)
        .eq('completion_date', date)
        .eq('status', 'completed')
        .order('performed_at', { ascending: false });

      if (error) throw new Error(toUserMessage(error));
      return mapCompletions(data ?? []);
    },
  });
}

// ── Activity feed ────────────────────────────────────────────────────────────

const PAGE_SIZE = 30;

export function useActivity(householdId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: qk.activity(householdId ?? '', null),
    enabled: !!householdId,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<{
      items: {
        id: string;
        actor_id: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        summary: string;
        payload: Record<string, unknown>;
        created_at: string;
      }[];
      nextCursor: string | null;
    }> => {
      let query = supabase
        .from('activity_logs')
        .select('id, actor_id, action, entity_type, entity_id, summary, payload, created_at')
        .eq('household_id', householdId!)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(PAGE_SIZE);

      if (pageParam) query = query.lt('created_at', pageParam);

      const { data, error } = await query;
      if (error) throw new Error(toUserMessage(error));

      const items = (data ?? []) as unknown as {
        id: string;
        actor_id: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        summary: string;
        payload: Record<string, unknown>;
        created_at: string;
      }[];

      return {
        items,
        nextCursor:
          items.length === PAGE_SIZE ? (items[items.length - 1]?.created_at ?? null) : null,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

// ── Statistics ───────────────────────────────────────────────────────────────

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asIsoDate(value: unknown): string | null {
  return typeof value === 'string' && ISO_DATE_RE.test(value) ? value : null;
}

/**
 * Validate (and repair) the `household_stats` payload before it is rendered.
 *
 * The Stats screen reads `totals.*`, `by_member[]` and `trend[].day`
 * unguarded, so a `null` column, an unexpected key (`date` instead of `day`
 * in an older function) or a truncated payload used to throw
 * `Invalid ISO date: undefined` / `Cannot read property of undefined` and
 * red-screen the tab. Dropped rows are dropped silently; if the core shape is
 * missing this returns `null` and the caller shows an error state instead.
 */
export function normalizeStats(
  data: unknown,
  fallbackRange: { from: string; to: string; today: string },
): HouseholdStats | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;

  const totalsRaw = payload.totals;
  if (!totalsRaw || typeof totalsRaw !== 'object') return null;
  const t = totalsRaw as Record<string, unknown>;
  const totals = {
    completions: asFiniteNumber(t.completions),
    today: asFiniteNumber(t.today),
    due_today: asFiniteNumber(t.due_today),
    overdue: asFiniteNumber(t.overdue),
    this_week: asFiniteNumber(t.this_week),
    this_month: asFiniteNumber(t.this_month),
  };
  if (Object.values(totals).some((value) => value === null)) return null;

  if (!Array.isArray(payload.by_member) || !Array.isArray(payload.by_task)) return null;

  const byMember = (payload.by_member as unknown[]).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const m = raw as Record<string, unknown>;
    if (typeof m.user_id !== 'string') return [];
    const led = asFiniteNumber(m.led) ?? 0;
    const participations = asFiniteNumber(m.participations) ?? led;
    const sharePct = asFiniteNumber(m.share_pct) ?? 0;
    const fairShare = asFiniteNumber(m.fair_share) ?? 0;
    return [{
      user_id: m.user_id,
      name: typeof m.name === 'string' && m.name ? m.name : 'Someone',
      led,
      participations,
      fair_share: fairShare,
      share_pct: sharePct,
    }];
  });

  const byTask = (payload.by_task as unknown[]).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const row = raw as Record<string, unknown>;
    const completions = asFiniteNumber(row.completions);
    if (typeof row.task_id !== 'string' || typeof row.title !== 'string' || completions === null) {
      return [];
    }
    return [{
      task_id: row.task_id,
      title: row.title,
      completions,
      last_date: asIsoDate(row.last_date),
      last_by: typeof row.last_by === 'string' ? row.last_by : '',
    }];
  });

  const trend = Array.isArray(payload.trend)
    ? (payload.trend as unknown[]).flatMap((raw) => {
        if (!raw || typeof raw !== 'object') return [];
        const point = raw as Record<string, unknown>;
        const day = asIsoDate(point.day);
        const completions = asFiniteNumber(point.completions);
        // an unusable day would throw inside formatDayLabel → drop the point
        return day !== null && completions !== null ? [{ day, completions }] : [];
      })
    : [];

  const rangeRaw = payload.range && typeof payload.range === 'object'
    ? (payload.range as Record<string, unknown>)
    : {};
  const range = {
    from: asIsoDate(rangeRaw.from) ?? fallbackRange.from,
    to: asIsoDate(rangeRaw.to) ?? fallbackRange.to,
    today: asIsoDate(rangeRaw.today) ?? fallbackRange.today,
  };

  return { range, totals: totals as HouseholdStats['totals'], by_member: byMember, by_task: byTask, trend };
}

export function useStats(householdId: string | null | undefined, from: string, to: string) {
  return useQuery({
    queryKey: qk.stats(householdId ?? '', from, to),
    enabled: !!householdId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<HouseholdStats> => {
      const { data, error } = await supabase.rpc('household_stats', {
        p_household_id: householdId!,
        p_from: from,
        p_to: to,
      });
      if (error) throw new Error(toUserMessage(error));

      const stats = normalizeStats(data, { from, to, today: to });
      if (!stats) {
        // Never hand an unvalidated payload to the renderer.
        throw new Error('Could not load the numbers. Please try again.');
      }
      return stats;
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

type SaveTaskInput = {
  taskId?: string | null;
  householdId: string;
  title: string;
  description?: string | null;
  category: TaskCategory;
  icon?: string;
  color?: string;
  scheduleType: ScheduleType;
  startDate?: string | null;
  endDate?: string | null;
  config?: Record<string, unknown>;
  reminderEnabled?: boolean;
  reminderTime?: string;
};

export function useSaveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveTaskInput) => {
      const { data, error } = await supabase.rpc('save_task', {
        p_task_id: input.taskId ?? null,
        p_household_id: input.householdId,
        p_title: input.title,
        p_description: input.description ?? null,
        p_category: input.category,
        p_icon: input.icon ?? 'clipboard-list',
        p_color: input.color ?? '#10b981',
        p_schedule_type: input.scheduleType,
        p_start_date: input.startDate ?? null,
        p_end_date: input.endDate ?? null,
        p_config: (input.config ?? {}) as Record<string, unknown>,
        p_reminder_enabled: input.reminderEnabled ?? false,
        p_reminder_time: input.reminderTime ?? '09:00',
      });
      if (error) throw new Error(toUserMessage(error));
      return data as { id: string };
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: qk.tasks(vars.householdId) });
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      // Saving can change rotation members, so refresh both the detail state
      // and the "whose turn" list even though they are cached for 5 minutes.
      void qc.invalidateQueries({ queryKey: ['rotation'] });
      if (vars.taskId) void qc.invalidateQueries({ queryKey: qk.task(vars.taskId) });
    },
  });
}

export function useSetTaskState() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, householdId, archived }: { taskId: string; householdId: string; archived: boolean }) => {
      const { error } = await supabase.rpc('set_task_state', {
        p_task_id: taskId,
        p_archived: archived,
      });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: qk.task(vars.taskId) });
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
    },
  });
}

/**
 * Permanently delete a task and everything that hangs off it.
 *
 * Archiving is the normal way to retire a chore; this exists for mistakes and
 * duplicates. The database restricts it to admins and the task's creator, and
 * writes an activity entry before the row disappears.
 */
export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
    }: {
      taskId: string;
      householdId: string;
    }) => {
      const { data, error } = await supabase.rpc('delete_task', { p_task_id: taskId });
      if (error) throw new Error(toUserMessage(error));
      return data as { id: string };
    },
    onSuccess: (_data, vars) => {
      // Drop the detail entry first so a back navigation cannot show a task
      // that no longer exists while the list refetches.
      qc.removeQueries({ queryKey: qk.task(vars.taskId) });
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['stats', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
    },
  });
}

export type CompleteTaskInput = {
  householdId: string;
  taskId: string;
  assignmentId?: string | null;
  completionDate?: string | null;
  /** ISO timestamp chosen in the completion sheet (defaults to now). */
  performedAt?: string | null;
  performedBy: string;
  contributedBy?: string[];
  notes?: string | null;
  idempotencyKey: string;
};

export function useCompleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CompleteTaskInput) => {
      const { data, error } = await supabase.rpc('complete_task', {
        p_task_id: input.taskId,
        p_assignment_id: input.assignmentId ?? null,
        p_completion_date: input.completionDate ?? null,
        p_performed_by: input.performedBy,
        p_contributed_by: input.contributedBy ?? null,
        p_notes: input.notes ?? null,
        p_idempotency_key: input.idempotencyKey,
        p_performed_at: input.performedAt ?? null,
      });
      if (error) {
        // An offline error is re-thrown with a marker so the queue can retry it.
        if (isOfflineError(error)) throw Object.assign(new Error(toUserMessage(error)), { offline: true });
        throw new Error(toUserMessage(error));
      }
      return data as { completion_id?: string; duplicate?: boolean };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['stats', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
    },
  });
}

export function useUndoCompletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      completionId,
      householdId,
      reason,
    }: {
      completionId: string;
      householdId: string;
      reason?: string;
    }) => {
      const { data, error } = await supabase.rpc('undo_completion', {
        p_completion_id: completionId,
        p_reason: reason ?? null,
      });
      if (error) throw new Error(toUserMessage(error));
      return data as { completion_id?: string };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['stats', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
      void qc.invalidateQueries({ queryKey: ['history'] });
    },
  });
}

export function useManageRotation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      householdId,
      action,
      target,
      notes,
    }: {
      taskId: string;
      householdId: string;
      action: 'skip' | 'swap' | 'reassign' | 'manual';
      target?: string | null;
      notes?: string;
    }) => {
      const { data, error } = await supabase.rpc('manage_rotation', {
        p_task_id: taskId,
        p_action: action,
        p_target: target ?? null,
        p_notes: notes ?? null,
      });
      if (error) throw new Error(toUserMessage(error));
      // manage_rotation returns current_/previous_member + member_ids (00005).
      return data as {
        current_index?: number;
        current_member_id?: string | null;
        previous_member_id?: string | null;
        member_ids?: string[];
      };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['rotation'] });
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['history', vars.taskId] });
    },
  });
}

// ── Dated occurrences ───────────────────────────────────────────────────────

/**
 * Generates (and re-syncs) the dated occurrence rows that every list renders.
 *
 * `materialize_assignments` is the *only* thing that writes `task_assignments`
 * for a future date — without it a household would see an empty "due today"
 * list until somebody happened to complete something. Every screen that shows
 * occurrences calls this; it is idempotent, so running it again never
 * duplicates or rewrites anything that matters.
 *
 * It is modelled as a query on purpose: React Query then deduplicates the call
 * across screens and caches the result for `staleTime`, so opening the tabs
 * in any order still costs one request, not one per screen.
 *
 * Being offline is expected and says nothing to the user (the rows are simply
 * regenerated next time). Anything else comes back as `notice` so a screen can
 * explain why its list is empty.
 */
export function useMaterializeAssignments(householdId: string | null | undefined, date: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['materialize', householdId ?? '', date],
    enabled: !!householdId,
    // Long enough that tab-hopping is free, short enough that a failed attempt
    // (offline) is retried as soon as the user comes back to the screen.
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await supabase.rpc('materialize_assignments', {
        p_household_id: householdId!,
      });
      if (error) {
        const message = toUserMessage(error);
        throw Object.assign(new Error(message), { offline: isOfflineError(error) });
      }
      // Occurrences changed underneath the lists that are already on screen.
      void qc.invalidateQueries({ queryKey: ['assignments', householdId] });
      return data;
    },
  });
}

/** True when `useMaterializeAssignments` failed for a reason worth showing. */
export function materializeNotice(
  error: unknown,
  isOnline: boolean,
): string | null {
  if (!error || !isOnline) return null;
  const offline = (error as { offline?: boolean }).offline === true;
  return offline ? null : error instanceof Error ? error.message : null;
}

// ── Cover / swap ────────────────────────────────────────────────────────────

/**
 * "Adarsh is out for breakfast — Ankit does it in his place."
 *
 * Replaces ONE responsible person on ONE pending occurrence. The flat's
 * history is untouched: only `task_assignment_assignees` for that date changes
 * and the change is recorded in `assignment_covers`.
 */
export type CoverAssignmentInput = {
  householdId: string;
  taskId: string;
  assignmentId: string;
  /** Who is away. */
  coveredUserId: string;
  /** Who takes over. */
  coverUserId: string;
};

/**
 * "I'll take your breakfast if you take my dinner."
 *
 * Exchanges one responsible person between TWO pending occurrences — a fair
 * trade rather than somebody doing two jobs.
 */
export type SwapAssignmentInput = {
  householdId: string;
  taskId: string;
  assignmentA: string;
  userA: string;
  assignmentB: string;
  userB: string;
};

function invalidateOccurrences(qc: QueryClient, householdId: string, taskId: string) {
  void qc.invalidateQueries({ queryKey: ['assignments', householdId] });
  void qc.invalidateQueries({ queryKey: ['tasks', householdId] });
  void qc.invalidateQueries({ queryKey: ['activity', householdId] });
  void qc.invalidateQueries({ queryKey: ['stats', householdId] });
  void qc.invalidateQueries({ queryKey: qk.task(taskId) });
}

export function useCoverAssignment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CoverAssignmentInput) => {
      const { data, error } = await supabase.rpc('cover_assignment', {
        p_assignment_id: input.assignmentId,
        p_covered_user_id: input.coveredUserId,
        p_cover_user_id: input.coverUserId,
      });
      if (error) throw new Error(toUserMessage(error));
      return data;
    },
    onSuccess: (_d, vars) => invalidateOccurrences(qc, vars.householdId, vars.taskId),
  });
}

export function useSwapAssignmentMembers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SwapAssignmentInput) => {
      const { data, error } = await supabase.rpc('swap_assignment_members', {
        p_assignment_a: input.assignmentA,
        p_user_a: input.userA,
        p_assignment_b: input.assignmentB,
        p_user_b: input.userB,
      });
      if (error) throw new Error(toUserMessage(error));
      return data;
    },
    onSuccess: (_d, vars) => invalidateOccurrences(qc, vars.householdId, vars.taskId),
  });
}
