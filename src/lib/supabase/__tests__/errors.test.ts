import { errorCode, isOfflineError, toUserMessage } from '@/lib/supabase/errors';

/**
 * The message pipeline is the app's only line of defence between raw
 * PostgREST/Postgres errors and the user, so every shape the backend can
 * throw is pinned here.
 */
describe('toUserMessage', () => {
  it('maps a missing database object (PGRST202) to the setup message', () => {
    // Exactly what "Create flat" raised before the migrations were applied.
    const error = {
      code: 'PGRST202',
      message:
        'Could not find the function public.create_household(p_name) in the schema cache',
    };
    expect(toUserMessage(error)).toBe(
      'The database is not installed on the server yet — see DEVELOPMENT.md for the setup steps.',
    );
  });

  it('maps a missing table (PGRST205) to the setup message', () => {
    const error = { code: 'PGRST205', message: 'Could not find the table public.households' };
    expect(toUserMessage(error)).toContain('not installed on the server');
  });

  it('maps stable SQL exception names from the message', () => {
    expect(toUserMessage(new Error('duplicate_completion'))).toBe(
      'This was already marked done today.',
    );
    expect(toUserMessage(new Error('not_authorized'))).toBe(
      "You don't have permission to do that.",
    );
  });

  it('keeps auth errors readable', () => {
    expect(toUserMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(
      'Incorrect email or password.',
    );
  });

  it('maps the Supabase email rate limit (429) to a clear message', () => {
    // Exactly what a sign-up returns once the built-in mailer's hourly quota
    // is used up. Before this mapping the screen said "Something went wrong".
    const error = {
      code: 'over_email_send_rate_limit',
      status: 429,
      message: 'email rate limit exceeded',
    };
    expect(toUserMessage(error)).toMatch(/Too many sign-up emails/);
    expect(errorCode(error)).toBe('over_email_send_rate_limit');
  });

  it('maps a raw GoTrue 429 payload without a structured code', () => {
    const raw =
      '{"code":429,"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}';
    expect(toUserMessage(new Error(raw))).toMatch(/Too many sign-up emails/);
  });

  it('maps an existing account and an invalid address', () => {
    expect(toUserMessage({ code: 'user_already_exists', message: 'User already registered' })).toBe(
      'An account with this email already exists.',
    );
    expect(toUserMessage({ code: 'email_address_invalid', message: 'Email address is invalid' })).toBe(
      'That email address looks invalid. Check it and try again.',
    );
  });

  it('maps a missing-record foreign key (23503) to the repair hint', () => {
    // "Create flat" failed exactly like this when the account predated the
    // migrations: households.created_by references profiles(id), and the
    // profile row had never been created for that user.
    const error = {
      code: '23503',
      message:
        'insert or update on table "households" violates foreign key constraint "households_created_by_fkey"',
    };
    expect(toUserMessage(error)).toMatch(/REPAIR_missing_profiles\.sql/);
    expect(errorCode(error)).toBe('23503');
  });

  it('maps a missing database function (42883) to the repair hint', () => {
    // "Create invite code" failed exactly like this until
    // supabase/REPAIR_invite_codes.sql was applied to the hosted project.
    const error = { code: '42883', message: 'function gen_random_bytes(integer) does not exist' };
    expect(toUserMessage(error)).toMatch(/DEVELOPMENT\.md/);
    expect(toUserMessage(error)).not.toMatch(/gen_random_bytes/);
    expect(errorCode(error)).toBe('42883');
  });

  it('falls back without leaking SQL internals', () => {
    expect(toUserMessage(new Error('relation "public.foo" does not exist'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(toUserMessage(null)).toBe('Something went wrong. Please try again.');
  });

  it('recognises offline failures', () => {
    expect(isOfflineError(new Error('Network request failed'))).toBe(true);
    expect(isOfflineError(new Error('duplicate_completion'))).toBe(false);
  });
});

describe('errorCode', () => {
  it('prefers the stable name from the message', () => {
    expect(errorCode(new Error('duplicate_completion'))).toBe('duplicate_completion');
  });

  it('uses the structured code when the message has no stable name', () => {
    expect(errorCode({ code: 'PGRST202', message: 'Could not find the function' })).toBe(
      'PGRST202',
    );
  });

  it('returns unknown for empty input', () => {
    expect(errorCode(undefined)).toBe('unknown');
  });
});
