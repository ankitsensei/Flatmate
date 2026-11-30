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
