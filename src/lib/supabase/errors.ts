/**
 * Human-readable messages for every error the backend can raise.
 *
 * The database functions raise *stable machine codes* (for example
 * `not_authorized`, `duplicate_completion`). Keeping the mapping in one file
 * guarantees the app never leaks SQL internals to the user and never shows a
 * raw "PGRST116" style error.
 */

const MESSAGES: Record<string, string> = {
  // auth
  not_authenticated: 'Please sign in again.',
  invalid_credentials: 'Incorrect email or password.',
  email_not_confirmed: 'Please confirm your email address first.',
  user_already_exists: 'An account with this email already exists.',
  weak_password: 'Please choose a password with at least 8 characters.',
  session_expired: 'Your session expired. Please sign in again.',
  signup_disabled: 'Sign-ups are disabled on this project.',
  email_provider_disabled: 'Email sign-ups are turned off on this project.',
  email_address_invalid: 'That email address looks invalid. Check it and try again.',
  email_exists: 'An account with this email already exists. Sign in instead.',
  validation_failed: 'Please check the details and try again.',
  // Supabase's built-in mailer allows only a couple of emails per hour. This
  // is the 429 a new account hits after a few sign-up attempts — it used to
  // fall through to the generic "Something went wrong" message.
  over_email_send_rate_limit:
    'Too many sign-up emails were sent from this project in the last hour. Please wait a while and try again.',
  email_rate_limit_exceeded:
    'Too many emails were sent from this project in the last hour. Please wait a while and try again.',
  over_request_rate_limit: 'Too many attempts. Please wait a moment and try again.',
  unexpected_failure:
    'The server could not finish creating the account. Please try again in a moment.',
  'email rate limit exceeded':
    'Too many sign-up emails were sent from this project in the last hour. Please wait a while and try again.',
  'Error sending confirmation email':
    "The confirmation email couldn't be sent. Check the project's email settings, or turn off email confirmation — see DEVELOPMENT.md.",
  'Database error saving new user':
    'The server could not create your profile. The database trigger needs attention — see DEVELOPMENT.md.',

  // households / members
  not_authorized: "You don't have permission to do that.",
  household_not_found: "That household doesn't exist.",
  member_not_found: "That member isn't in this household.",
  already_member: 'You are already a member of that household.',
  invitation_not_found: 'That invitation code is not valid.',
  invitation_revoked: 'That invitation was revoked.',
  invitation_expired: 'That invitation code has expired.',
  invitation_exhausted: 'That invitation code has been used up.',
  'A household must keep at least one admin': 'A household must keep at least one admin.',
  invalid_household_name: 'Household names must be 1–60 characters.',

  // tasks
  task_not_found: "That task doesn't exist.",
  task_archived: 'That task is archived.',
  invalid_schedule: 'The schedule is not valid for this task type.',
  no_members: 'Add at least one member first.',
  'rotation_needs_two_members': 'A rotation needs at least two members.',
  invalid_dates: 'The end date must be on or after the start date.',

  // completions / rotation
  duplicate_completion: 'This was already marked done today.',
  already_completed: 'This was already marked done.',
  completion_date_in_future: 'A task cannot be marked done in the future.',
  completion_date_too_old: 'Completions can only be logged up to one year back.',
  completion_time_in_future: 'The time you picked is in the future.',
  completion_time_too_old: 'Completions can only be logged up to one year back.',
  not_completed: 'There is nothing to undo.',
  completion_not_found: 'That completion no longer exists.',
  use_complete_task: 'Use the complete button for this action.',
  already_void: 'That completion was already undone.',
  outside_schedule: 'This task is not scheduled on that date.',
  assignment_not_found: 'There is no assignment for that date.',
  not_your_turn: "It isn't this member's turn yet.",

  // cover / swap (responsibility moved between flatmates)
  assignment_not_pending: 'That occurrence is already recorded — undo it first if it was wrong.',
  cannot_cover_self: 'Pick a different flatmate to take over.',
  covered_user_not_assigned: "That flatmate isn't responsible for this occurrence.",
  already_assigned: 'That flatmate is already responsible for this occurrence.',
  cover_user_not_member: 'Only flatmates of this home can take over a task.',
  cannot_swap_same_task: 'Pick two different tasks to swap people between.',

  // network / generic
  failed_fetch: 'Cannot reach the server. Check your connection.',
  network_request_failed: 'No internet connection. We will retry when you are back online.',
  timeout: 'The request took too long. Please try again.',
  PGRST301: 'Your session expired. Please sign in again.',
  PGRST116: 'The requested record was not found.',
  // The server is reachable but the database was never installed
  // (migrations not applied) — say so instead of a generic failure.
  PGRST202: 'The database is not installed on the server yet — see DEVELOPMENT.md for the setup steps.',
  PGRST205: 'The database is not installed on the server yet — see DEVELOPMENT.md for the setup steps.',
  JWT_expired: 'Your session expired. Please sign in again.',
  rate_limit_exceeded: 'Too many attempts. Please wait a moment.',
  // Foreign key violation: a row this action needs is missing — in practice
  // an account registered before the migrations ran (no profile row).
  23503: 'Your account is missing required setup — run supabase/REPAIR_missing_profiles.sql (see DEVELOPMENT.md).',
  // undefined function/table — a migration (or a REPAIR_*.sql) never ran.
  42883: 'The database on the server is out of date — run the repair SQL from DEVELOPMENT.md, then try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** Extract the stable code Supabase/PostgreSQL put in `error.message`. */
function extractCode(raw: string): string {
  // Postgres raises: `duplicate_completion` or `42703` etc. PostgREST wraps
  // it as `{"code":"42501","message":"..."}` or just passes the message.
  const jsonMatch = raw.match(/"message"\s*:\s*"([^"]+)"/);
  const message = jsonMatch ? jsonMatch[1] : raw;

  // GoTrue's JSON puts the stable name in `error_code`, not `message`
  // (e.g. {"code":429,"error_code":"over_email_send_rate_limit"}).
  const errorCodeMatch = raw.match(/"error_code"\s*:\s*"([^"]+)"/);
  if (errorCodeMatch && MESSAGES[errorCodeMatch[1]]) return errorCodeMatch[1];

  // Take the first token if it looks like a snake_case code.
  const token = message.trim().split(/[\s(]/)[0].replace(/[.:]+$/, '');
  if (MESSAGES[token]) return token;
  // Longer human phrases are matched by `toUserMessage`'s substring pass —
  // they are messages, not machine codes, so `errorCode` must not report them.
  return '';
}

/**
 * Turns any thrown value into a message that is safe and useful to show.
 */
export function toUserMessage(error: unknown): string {
  if (!error) return FALLBACK;

  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String((error as { message?: string })?.message ?? '');

  if (!raw) return FALLBACK;

  const code = extractCode(raw);
  if (code && MESSAGES[code]) return MESSAGES[code];

  // PostgREST also puts a machine code in `error.code` (e.g. PGRST202 for a
  // missing function, PGRST205 for a missing table). The message-only
  // extraction above cannot see it, so fall back to the structured field.
  const structuredCode = getStructuredCode(error);
  if (structuredCode && MESSAGES[structuredCode]) return MESSAGES[structuredCode];

  // Direct match on a longer phrase (e.g. the trigger message).
  for (const key of Object.keys(MESSAGES)) {
    if (raw.includes(key)) return MESSAGES[key];
  }

  if (/fetch|network|Failed to connect|ECONN|offline/i.test(raw)) {
    return MESSAGES.network_request_failed;
  }

  // Never show SQL or stack traces to the user.
  if (envLooksDangerous(raw)) return FALLBACK;
  return FALLBACK;
}

function envLooksDangerous(raw: string): boolean {
  return /relation |column |function |syntax error|permission denied|row-level security/i.test(
    raw,
  );
}

/** The `code` field PostgREST attaches to its errors, when present. */
function getStructuredCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

/** The stable machine code for an error — used for analytics/branching. */
export function errorCode(error: unknown): string {
  const raw = typeof error === 'string' ? error : ((error as Error)?.message ?? '');
  // Prefer the message-derived code: SQL exceptions surface their stable name
  // (e.g. `duplicate_completion`) in the message, not in `error.code`.
  return extractCode(raw) || getStructuredCode(error) || 'unknown';
}

/** True when the error means "you are offline / the server is unreachable". */
export function isOfflineError(error: unknown): boolean {
  const raw = typeof error === 'string' ? error : ((error as Error)?.message ?? '');
  return /Failed to connect|network request failed|fetch failed|offline|ECONN|ENOTFOUND|timed out/i.test(
    raw,
  );
}
