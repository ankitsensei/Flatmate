import { z } from 'zod';

import type { ScheduleType, WeekdayIndex } from '@/types/domain';

/**
 * Validation for the task form.
 *
 * The database re-validates everything (that is the real security boundary),
 * but the user should never have to wait for a round trip to learn that a
 * title is empty. This schema powers React Hook Form.
 *
 * One flat shape is used for all four schedule types — simpler for forms and
 * for tests — and the *conditional* rules live in `superRefine`.
 */

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_24 = /^([01]\d|2[0-3]):[0-5]\d$/;
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const MAX_TITLE = 80;
export const MAX_DESCRIPTION = 500;
export const MAX_NOTES = 300;

const weekday = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

export const weeklyDaySchema = z.object({
  weekday,
  memberId: z.string().min(1, 'Pick who is responsible'),
});

export const taskFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Give the task a name')
      .max(MAX_TITLE, `Keep it under ${MAX_TITLE} characters`),
    description: z
      .string()
      .trim()
      .max(MAX_DESCRIPTION, `Keep it under ${MAX_DESCRIPTION} characters`)
      .optional()
      .or(z.literal('')),
    category: z.enum(['food', 'cleaning', 'garbage', 'shopping', 'maintenance', 'other']),
    schedule_type: z.enum(['fixed_weekly', 'daily_shared', 'rotation', 'on_demand']),
    start_date: z.string().regex(ISO_DATE, 'Use the date picker'),
    end_date: z
      .string()
      .refine((v) => v === '' || ISO_DATE.test(v), 'Use the date picker')
      .optional(),
    memberIds: z.array(z.string().min(1)),
    weeklyDays: z.array(weeklyDaySchema),
    reminder_enabled: z.boolean(),
    reminder_time: z.string().regex(TIME_24, 'Use a 24-hour time like 09:00'),
  })
  .superRefine((values, ctx) => {
    if (values.end_date && values.end_date < values.start_date) {
      ctx.addIssue({
        code: 'custom',
        path: ['end_date'],
        message: 'The end date must be on or after the start date',
      });
    }

    switch (values.schedule_type as ScheduleType) {
      case 'fixed_weekly': {
        if (values.weeklyDays.length === 0) {
          ctx.addIssue({
            code: 'custom',
            path: ['weeklyDays'],
            message: 'Choose at least one weekday',
          });
        }
        // One person per weekday keeps the rota unambiguous.
        const seen = new Set<number>();
        values.weeklyDays.forEach((entry, i) => {
          if (seen.has(entry.weekday)) {
            ctx.addIssue({
              code: 'custom',
              path: ['weeklyDays', i, 'weekday'],
              message: 'That day is already in the schedule',
            });
          }
          seen.add(entry.weekday);
        });
        break;
      }
      case 'daily_shared': {
        if (values.memberIds.length < 1) {
          ctx.addIssue({
            code: 'custom',
            path: ['memberIds'],
            message: 'Choose at least one responsible member',
          });
        }
        break;
      }
      case 'rotation': {
        if (values.memberIds.length < 2) {
          ctx.addIssue({
            code: 'custom',
            path: ['memberIds'],
            message: 'A rotation needs at least two members',
          });
        }
        break;
      }
      case 'on_demand':
        break;
    }

    if (new Set(values.memberIds).size !== values.memberIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['memberIds'],
        message: 'Each member can only be listed once',
      });
    }
  });

export type TaskFormValues = z.input<typeof taskFormSchema>;
export type ValidatedTaskForm = z.output<typeof taskFormSchema>;

/** Defaults used when opening the "new task" form. */
export function defaultTaskForm(todayIso: string): TaskFormValues {
  return {
    title: '',
    description: '',
    category: 'cleaning',
    schedule_type: 'on_demand',
    start_date: todayIso,
    end_date: '',
    memberIds: [],
    weeklyDays: [],
    reminder_enabled: false,
    reminder_time: '09:00',
  };
}

// ── Invitation codes ─────────────────────────────────────────────────────────

/** Codes are 10 chars from a 32-symbol alphabet (see 00003_household_functions). */
export const INVITE_CODE_LENGTH = 10;
export const inviteCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(INVITE_CODE_LENGTH, `Codes are ${INVITE_CODE_LENGTH} characters`)
  .regex(/^[A-Z0-9]+$/, 'Only letters and numbers');

export const householdNameSchema = z
  .string()
  .trim()
  .min(1, 'Give your flat a name')
  .max(60, 'Keep it under 60 characters');

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(80, 'Keep it under 80 characters');

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Enter your email')
  .email('That does not look like an email');

export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Keep it under 128 characters');

export const signUpSchema = z
  .object({
    fullName: displayNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export type SignUpValues = z.input<typeof signUpSchema>;
export type SignInValues = z.input<typeof signInSchema>;
export type ForgotPasswordValues = z.input<typeof forgotPasswordSchema>;
