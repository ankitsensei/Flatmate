import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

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
  TaskState,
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

export type HistoryFilters = {
  from?: string;
  to?: string;
  memberId?: string | null;
  limit?: number;
};

const COMPLETION_SELECT =
  'id, household_id, task_id, assignment_id, completion_date, assigned_to, completed_by, performed_by, status, notes, ' +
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
        .order('created_at', { ascending: false })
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
        .order('created_at', { ascending: false });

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

export function useStats(householdId: string | null | undefined, from: string, to: string) {
  return useQuery({
    queryKey: qk.stats(householdId ?? '', from, to),
    enabled: !!householdId,
    queryFn: async (): Promise<HouseholdStats> => {
      const { data, error } = await supabase.rpc('household_stats', {
        p_household_id: householdId!,
        p_from: from,
        p_to: to,
      });
      if (error) throw new Error(toUserMessage(error));
      return data as unknown as HouseholdStats;
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export type SaveTaskInput = {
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
    },
  });
}

export function useMaterializeAssignments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ householdId, from, to }: { householdId: string; from?: string; to?: string }) => {
      const { data, error } = await supabase.rpc('materialize_assignments', {
        p_household_id: householdId,
        p_from: from ?? null,
        p_to: to ?? null,
      });
      if (error) throw new Error(toUserMessage(error));
      return data as { generated?: number };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['assignments', vars.householdId] });
      void qc.invalidateQueries({ queryKey: qk.tasks(vars.householdId) });
    },
  });
}

export type CompleteTaskInput = {
  householdId: string;
  taskId: string;
  assignmentId?: string | null;
  completionDate?: string | null;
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
      return data as { from_index?: number; to_index?: number };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.rotation(vars.taskId) });
      void qc.invalidateQueries({ queryKey: ['tasks', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['activity', vars.householdId] });
      void qc.invalidateQueries({ queryKey: ['history', vars.taskId] });
    },
  });
}
