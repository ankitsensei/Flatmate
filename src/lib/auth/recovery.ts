/**
 * Password-recovery deep links.
 *
 * Supabase can send the recovery session in three shapes:
 *
 *  - implicit:  flatmate://reset-password#access_token=…&refresh_token=…&type=recovery
 *  - PKCE:      flatmate://reset-password?code=…
 *  - token hash: flatmate://reset-password?token_hash=…&type=recovery
 *
 * The parser is intentionally pure so it can be tested without React Native.
 * `AuthProvider` decides what to do with the result.
 */
export type RecoveryLink =
  | {
      kind: 'tokens';
      accessToken: string;
      refreshToken: string;
      type: string | null;
    }
  | { kind: 'code'; code: string; type: string | null }
  | { kind: 'token_hash'; tokenHash: string; type: string | null }
  | { kind: 'error'; code: string | null; description: string | null };

/** True for both `flatmate://reset-password` and `flatmate:///reset-password`. */
export function isResetPasswordUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '');
    return path === '/reset-password' || parsed.hostname === 'reset-password';
  } catch {
    return false;
  }
}

/**
 * Extract recovery parameters from a deep link, or `null` when the URL is not
 * a password-recovery link (so unrelated app links are left to Expo Router).
 */
export function parseRecoveryLink(url: string): RecoveryLink | null {
  if (!url) return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const queryParams = parsed.searchParams;
  const get = (key: string): string | null => hashParams.get(key) ?? queryParams.get(key);

  const type = get('type');
  const isReset = isResetPasswordUrl(url);

  // An error from the reset endpoint must reach the reset screen even though
  // it has no `type` parameter. Other links are ignored.
  const error = get('error');
  const errorCode = get('error_code');
  if (error || errorCode) {
    if (!isReset && type !== 'recovery') return null;
    return {
      kind: 'error',
      code: errorCode ?? error,
      description: get('error_description'),
    };
  }

  if (!isReset && type !== 'recovery') return null;

  const accessToken = get('access_token');
  const refreshToken = get('refresh_token');
  if (accessToken && refreshToken) {
    return { kind: 'tokens', accessToken, refreshToken, type };
  }

  const code = get('code');
  if (code) return { kind: 'code', code, type };

  const tokenHash = get('token_hash');
  if (tokenHash) return { kind: 'token_hash', tokenHash, type };

  return null;
}

/** Friendly text for the error parameters Supabase appends to the link. */
export function recoveryErrorMessage(link: Extract<RecoveryLink, { kind: 'error' }>): string {
  if (link.code === 'otp_expired') {
    return 'This password reset link has expired or was already used. Request a new link and open it within an hour.';
  }
  if (link.code === 'access_denied') {
    return 'This password reset link is no longer valid. Request a new link and try again.';
  }
  return (
    link.description?.trim() ||
    'This password reset link is invalid or has expired. Request a new one.'
  );
}
