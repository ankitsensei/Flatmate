/**
 * Domain types — the shape screens actually work with.
 *
 * These mirror the PostgreSQL schema in `supabase/migrations/`. If the schema
 * changes, change these too.
 */

export type HouseholdRole = 'admin' | 'member';
export type TaskCategory =
  | 'food'
  | 'cleaning'
  | 'garbage'
  | 'shopping'
  | 'maintenance'
  | 'other';
export type ScheduleType = 'fixed_weekly' | 'daily_shared' | 'rotation' | 'on_demand';
export type TaskState = 'active' | 'archived';
export type AssignmentStatus = 'pending' | 'completed' | 'skipped';
export type CompletionStatus = 'completed' | 'void';
export type RotationAction = 'complete' | 'skip' | 'swap' | 'reassign' | 'manual' | 'undo';

/** ISO date, `YYYY-MM-DD`. Always interpreted in the household timezone. */
export type IsoDate = string;
/** `0`–`6`, Monday = 0 … Sunday = 6 (matches SQL `extract(isodow)`). */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEKDAYS_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const CATEGORIES: { id: TaskCategory; label: string}[] = [
  { id: 'food', label: 'Food' },
  { id: 'cleaning', label: 'Cleaning' },
  { id: 'garbage', label: 'Garbage' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'other', label: 'Other' },
];

export type Profile = {
  id: string;
  email: string | null;
  full_name: string;
  avatar_url: string | null;
  timezone: string;
  created_at: string;
};

export type Household = {
  id: string;
  name: string;
  timezone: string;
  created_by: string;
  archived_at: string | null;
  created_at: string;
};

export type Member = {
  household_id: string;
  user_id: string;
  role: HouseholdRole;
  nickname: string | null;
  joined_at: string;
  profile: Pick<Profile, 'id' | 'full_name' | 'avatar_url' | 'email'>;
};

/** Schedule payloads accepted by `save_task`. */
export type ScheduleConfig =
  | { type: 'fixed_weekly'; days: Partial<Record<WeekdayIndex, string>> }
  | { type: 'daily_shared'; memberIds: string[] }
  | { type: 'rotation'; memberIds: string[] }
  | { type: 'on_demand'; memberIds?: string[] };

export type Task = {
  id: string;
  household_id: string;
  title: string;
  description: string | null;
  category: TaskCategory;
  icon: string;
  color: string;
  schedule_type: ScheduleType;
  state: TaskState;
  start_date: IsoDate;
  end_date: IsoDate | null;
  archived_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  schedule: TaskSchedule | null;
};

export type TaskSchedule = {
  id: string;
  task_id: string;
  kind: ScheduleType;
  config: Record<string, unknown>;
  reminder_enabled: boolean;
  reminder_time: string;
  materialized_through: IsoDate | null;
  version: number;
};

export type Assignment = {
  id: string;
  household_id: string;
  task_id: string;
  assigned_date: IsoDate;
  status: AssignmentStatus;
  due_time: string | null;
  completed_at: string | null;
  completed_by: string | null;
  schedule_version: number;
  /** Everyone responsible for this occurrence. */
  assignees: string[];
  task?: Task;
};

export type Completion = {
  id: string;
  household_id: string;
  task_id: string;
  assignment_id: string | null;
  completion_date: IsoDate;
  assigned_to: string[];
  completed_by: string;
  performed_by: string;
  status: CompletionStatus;
  notes: string | null;
  idempotency_key: string | null;
  corrects: string | null;
  corrected_by: string | null;
  corrected_at: string | null;
  created_at: string;
  contributors: string[];
  task?: Pick<Task, 'id' | 'title' | 'category' | 'icon' | 'color'>;
};

export type RotationState = {
  task_id: string;
  household_id: string;
  member_ids: string[];
  current_index: number;
  current_member_id: string;
  version: number;
  last_completed_at: string | null;
  last_completed_by: string | null;
};

export type ActivityItem = {
  id: string;
  household_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export type NotificationPrefs = {
  user_id: string;
  household_id: string;
  daily_reminder: boolean;
  daily_reminder_time: string;
  upcoming_reminders: boolean;
  overdue_reminders: boolean;
  completion_notifications: boolean;
  rotation_turn_notifications: boolean;
  invitation_notifications: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
};

export type MemberStat = {
  user_id: string;
  name: string;
  led: number;
  fair_share: number;
  /** Server-computed fair share (credits shared completions correctly). */
  share_pct: number;
};

/** Exactly what `household_stats` returns — see 00005_completion_rotation.sql. */
export type HouseholdStats = {
  range: { from: IsoDate; to: IsoDate; today: IsoDate };
  totals: {
    completions: number;
    today: number;
    due_today: number;
    overdue: number;
    this_week: number;
    this_month: number;
  };
  by_member: MemberStat[];
  by_task: {
    task_id: string;
    title: string;
    completions: number;
    last_date: IsoDate | null;
    last_by: string;
  }[];
  trend: { day: IsoDate; completions: number }[];
};
