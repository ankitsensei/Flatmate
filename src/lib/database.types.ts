/**
 * Hand-written Supabase `Database` types.
 *
 * Supabase normally generates this file with `supabase gen types typescript`.
 * Until a hosted project exists we maintain it by hand from the migrations in
 * `supabase/migrations/`. After connecting a real project you can regenerate
 * it and replace this file — the shape is intentionally identical.
 */

import type {
  AssignmentStatus,
  CompletionStatus,
  HouseholdRole,
  RotationAction,
  ScheduleType,
  TaskCategory,
  TaskState,
} from '@/types/domain';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type Timestamps = { created_at: string; updated_at: string };

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string | null;
          full_name: string;
          avatar_url: string | null;
          timezone: string;
        } & Timestamps;
        Insert: { id: string; email?: string | null; full_name?: string; avatar_url?: string | null; timezone?: string };
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>;
      };
      households: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          created_by: string;
          archived_at: string | null;
        } & Timestamps;
        Insert: { id?: string; name: string; timezone?: string; created_by: string; archived_at?: string | null };
        Update: Partial<Database['public']['Tables']['households']['Insert']>;
      };
      household_members: {
        Row: {
          household_id: string;
          user_id: string;
          role: HouseholdRole;
          nickname: string | null;
          joined_at: string;
        } & Timestamps;
        Insert: {
          household_id: string;
          user_id: string;
          role?: HouseholdRole;
          nickname?: string | null;
        };
        Update: Partial<Database['public']['Tables']['household_members']['Insert']>;
      };
      household_invitations: {
        Row: {
          id: string;
          household_id: string;
          code: string;
          role: HouseholdRole;
          email: string | null;
          invited_by: string;
          max_uses: number;
          uses: number;
          expires_at: string;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          code: string;
          role?: HouseholdRole;
          email?: string | null;
          invited_by: string;
          max_uses?: number;
          uses?: number;
          expires_at: string;
          revoked_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['household_invitations']['Insert']>;
      };
      notification_preferences: {
        Row: {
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
          updated_at: string;
        };
        Insert: {
          user_id: string;
          household_id: string;
          daily_reminder?: boolean;
          daily_reminder_time?: string;
          upcoming_reminders?: boolean;
          overdue_reminders?: boolean;
          completion_notifications?: boolean;
          rotation_turn_notifications?: boolean;
          invitation_notifications?: boolean;
          quiet_hours_start?: string | null;
          quiet_hours_end?: string | null;
        };
        Update: Partial<Database['public']['Tables']['notification_preferences']['Insert']>;
      };
      device_push_tokens: {
        Row: {
          id: string;
          user_id: string;
          token: string;
          platform: 'ios' | 'android' | 'web';
          created_at: string;
          last_seen_at: string;
        };
        Insert: { id?: string; user_id: string; token: string; platform: 'ios' | 'android' | 'web' };
        Update: Partial<Database['public']['Tables']['device_push_tokens']['Insert']>;
      };
      tasks: {
        Row: {
          id: string;
          household_id: string;
          title: string;
          description: string | null;
          category: TaskCategory;
          icon: string;
          color: string;
          schedule_type: ScheduleType;
          state: TaskState;
          start_date: string;
          end_date: string | null;
          archived_at: string | null;
          created_by: string;
        } & Timestamps;
        Insert: {
          id?: string;
          household_id: string;
          title: string;
          description?: string | null;
          category?: TaskCategory;
          icon?: string;
          color?: string;
          schedule_type: ScheduleType;
          state?: TaskState;
          start_date?: string;
          end_date?: string | null;
          archived_at?: string | null;
          created_by: string;
        };
        Update: Partial<Database['public']['Tables']['tasks']['Insert']>;
      };
      task_schedules: {
        Row: {
          id: string;
          task_id: string;
          household_id: string;
          kind: ScheduleType;
          config: Json;
          reminder_enabled: boolean;
          reminder_time: string;
          materialized_through: string | null;
          version: number;
        } & Timestamps;
        Insert: {
          id?: string;
          task_id: string;
          household_id: string;
          kind: ScheduleType;
          config?: Json;
          reminder_enabled?: boolean;
          reminder_time?: string;
          materialized_through?: string | null;
          version?: number;
        };
        Update: Partial<Database['public']['Tables']['task_schedules']['Insert']>;
      };
      task_assignments: {
        Row: {
          id: string;
          household_id: string;
          task_id: string;
          assigned_date: string;
          status: AssignmentStatus;
          due_time: string | null;
          completed_at: string | null;
          completed_by: string | null;
          schedule_version: number;
        } & Timestamps;
        Insert: {
          id?: string;
          household_id: string;
          task_id: string;
          assigned_date: string;
          status?: AssignmentStatus;
          due_time?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          schedule_version?: number;
        };
        Update: Partial<Database['public']['Tables']['task_assignments']['Insert']>;
      };
      task_assignment_assignees: {
        Row: { assignment_id: string; user_id: string; created_at: string };
        Insert: { assignment_id: string; user_id: string };
        Update: never;
      };
      assignment_covers: {
        Row: {
          id: string;
          household_id: string;
          assignment_id: string;
          task_id: string;
          assigned_date: string;
          covered_user_id: string;
          cover_user_id: string;
          kind: string;
          actor_id: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
      task_completions: {
        Row: {
          id: string;
          household_id: string;
          task_id: string;
          assignment_id: string | null;
          completion_date: string;
          performed_at: string;
          assigned_to: string[];
          completed_by: string;
          performed_by: string;
          status: CompletionStatus;
          notes: string | null;
          idempotency_key: string | null;
          corrects: string | null;
          corrected_by: string | null;
          corrected_at: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          household_id: string;
          task_id: string;
          assignment_id?: string | null;
          completion_date?: string;
          performed_at?: string;
          assigned_to?: string[];
          completed_by: string;
          performed_by: string;
          status?: CompletionStatus;
          notes?: string | null;
          idempotency_key?: string | null;
          corrects?: string | null;
          corrected_by?: string | null;
          corrected_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['task_completions']['Insert']>;
      };
      task_completion_contributors: {
        Row: { completion_id: string; user_id: string; created_at: string };
        Insert: { completion_id: string; user_id: string };
        Update: never;
      };
      rotation_states: {
        Row: {
          task_id: string;
          household_id: string;
          member_ids: string[];
          current_index: number;
          current_member_id: string;
          version: number;
          last_completed_at: string | null;
          last_completed_by: string | null;
        } & Timestamps;
        Insert: never;
        Update: never;
      };
      rotation_history: {
        Row: {
          id: string;
          household_id: string;
          task_id: string;
          action: RotationAction;
          from_index: number;
          to_index: number;
          from_member_id: string;
          to_member_id: string;
          actor_id: string | null;
          completion_id: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
      activity_logs: {
        Row: {
          id: string;
          household_id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          summary: string;
          payload: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_household: {
        Args: { p_name: string; p_timezone?: string };
        Returns: Json;
      };
      create_invitation: {
        Args: { p_household_id: string; p_ttl_seconds?: number; p_email?: string | null; p_role?: HouseholdRole };
        Returns: Json;
      };
      join_household: { Args: { p_code: string }; Returns: Json };
      remove_member: { Args: { p_household_id: string; p_user_id: string }; Returns: undefined };
      set_member_role: {
        Args: { p_household_id: string; p_user_id: string; p_role: HouseholdRole };
        Returns: undefined;
      };
      revoke_invitation: { Args: { p_invitation_id: string }; Returns: undefined };
      update_household: {
        Args: { p_household_id: string; p_name?: string | null; p_timezone?: string | null };
        Returns: undefined;
      };
      save_task: {
        Args: {
          p_task_id?: string | null;
          p_household_id?: string | null;
          p_title?: string | null;
          p_description?: string | null;
          p_category?: TaskCategory;
          p_icon?: string;
          p_color?: string;
          p_schedule_type?: ScheduleType;
          p_start_date?: string | null;
          p_end_date?: string | null;
          p_config?: Json;
          p_reminder_enabled?: boolean;
          p_reminder_time?: string;
        };
        Returns: Json;
      };
      set_task_state: { Args: { p_task_id: string; p_archived: boolean }; Returns: undefined };
      delete_task: { Args: { p_task_id: string }; Returns: Json };
      materialize_assignments: {
        Args: { p_household_id: string; p_from?: string | null; p_to?: string | null };
        Returns: Json;
      };
      complete_task: {
        Args: {
          p_task_id: string;
          p_assignment_id?: string | null;
          p_completion_date?: string | null;
          p_performed_by?: string | null;
          p_contributed_by?: string[] | null;
          p_notes?: string | null;
          p_idempotency_key?: string | null;
          p_performed_at?: string | null;
        };
        Returns: Json;
      };
      undo_completion: { Args: { p_completion_id: string; p_reason?: string | null }; Returns: Json };
      manage_rotation: {
        Args: {
          p_task_id: string;
          p_action: RotationAction;
          p_target?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      cover_assignment: {
        Args: { p_assignment_id: string; p_covered_user_id: string; p_cover_user_id: string };
        Returns: Json;
      };
      swap_assignment_members: {
        Args: {
          p_assignment_a: string;
          p_user_a: string;
          p_assignment_b: string;
          p_user_b: string;
        };
        Returns: Json;
      };
      household_stats: {
        Args: { p_household_id: string; p_from?: string | null; p_to?: string | null };
        Returns: Json;
      };
    };
    Enums: {
      household_role: HouseholdRole;
      task_category: TaskCategory;
      schedule_type: ScheduleType;
      task_state: TaskState;
      assignment_status: AssignmentStatus;
      completion_status: CompletionStatus;
      rotation_action: RotationAction;
    };
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'];
