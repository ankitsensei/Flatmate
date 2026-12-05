import {
  isResetPasswordUrl,
  parseRecoveryLink,
  recoveryErrorMessage,
} from '@/lib/auth/recovery';

describe('password recovery links', () => {
  it('parses implicit tokens from a double-slash deep link', () => {
    expect(
      parseRecoveryLink(
        'flatmate://reset-password#access_token=access&refresh_token=refresh&type=recovery',
      ),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'access',
      refreshToken: 'refresh',
      type: 'recovery',
    });
  });

  it('parses implicit tokens from a triple-slash deep link', () => {
    expect(
      parseRecoveryLink(
        'flatmate:///reset-password#access_token=access&refresh_token=refresh&type=recovery',
      ),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'access',
      refreshToken: 'refresh',
      type: 'recovery',
    });
  });

  it('parses the web reset URL', () => {
    expect(
      parseRecoveryLink(
        'http://localhost:3000/reset-password#access_token=access&refresh_token=refresh&type=recovery',
      ),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'access',
      refreshToken: 'refresh',
      type: 'recovery',
    });
  });

  it('parses a token_hash link', () => {
    expect(
      parseRecoveryLink('flatmate://reset-password?token_hash=hash&type=recovery'),
    ).toEqual({ kind: 'token_hash', tokenHash: 'hash', type: 'recovery' });
  });

  it('parses a PKCE code link', () => {
    expect(parseRecoveryLink('flatmate://reset-password?code=abc')).toEqual({
      kind: 'code',
      code: 'abc',
      type: null,
    });
  });

  it('parses an expired-link error', () => {
    const url =
      'http://localhost:3000/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
    expect(parseRecoveryLink(url)).toEqual({
      kind: 'error',
      code: 'otp_expired',
      description: 'Email link is invalid or has expired',
    });
  });

  it('ignores unrelated deep links', () => {
    expect(parseRecoveryLink('flatmate://task/123')).toBeNull();
    expect(parseRecoveryLink('https://example.com/reset-password')).toBeNull();
    expect(parseRecoveryLink('not a url')).toBeNull();
  });

  it('recognises the reset route in both native and web shapes', () => {
    expect(isResetPasswordUrl('flatmate://reset-password')).toBe(true);
    expect(isResetPasswordUrl('flatmate:///reset-password')).toBe(true);
    expect(isResetPasswordUrl('http://localhost:3000/reset-password')).toBe(true);
    expect(isResetPasswordUrl('flatmate://task/123')).toBe(false);
  });

  it('gives a friendly message for expired links', () => {
    expect(
      recoveryErrorMessage({
        kind: 'error',
        code: 'otp_expired',
        description: 'Email link is invalid or has expired',
      }),
    ).toContain('expired');
  });
});
