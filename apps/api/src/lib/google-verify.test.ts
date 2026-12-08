import type { TokenPayload } from 'google-auth-library';
import { describe, expect, it } from 'vitest';

import { AppError } from './errors.js';
import { createGoogleVerifier, identityFromPayload } from './google-verify.js';

const now = 1_800_000_000;
const payload: TokenPayload = {
  iss: 'https://accounts.google.com',
  aud: 'web-client',
  sub: 'google-123',
  email: 'user@example.com',
  email_verified: true,
  name: 'User',
  picture: 'https://lh3.googleusercontent.com/a/user',
  iat: now - 10,
  exp: now + 3600,
};

describe('Google ID token claims', () => {
  it('maps a verified payload to an identity', () => {
    expect(identityFromPayload(payload, ['ios-client', 'web-client'], now)).toEqual({
      googleId: 'google-123',
      email: 'user@example.com',
      name: 'User',
      picture: 'https://lh3.googleusercontent.com/a/user',
    });
    expect(
      identityFromPayload({ ...payload, iss: 'accounts.google.com' }, ['web-client'], now),
    ).toMatchObject({ googleId: 'google-123' });
  });

  it.each<[string, Partial<TokenPayload>, ('email' | 'email_verified')?]>([
    ['foreign audience', { aud: 'other-client' }],
    ['foreign issuer', { iss: 'https://evil.example' }],
    ['expired', { exp: now - 1 }],
    ['unverified email', { email_verified: false }],
    ['missing email_verified', {}, 'email_verified'],
    ['missing email', {}, 'email'],
    ['empty subject', { sub: '' }],
  ])('rejects a payload with %s', (_name, override, omit) => {
    const claims: TokenPayload = { ...payload, ...override };
    if (omit) delete claims[omit];
    let thrown: unknown;
    try {
      identityFromPayload(claims, ['web-client'], now);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({ code: 'INVALID_GOOGLE_TOKEN', statusCode: 401 });
  });

  it('rejects everything when no client ID is configured, without contacting Google', async () => {
    await expect(createGoogleVerifier([]).verify('any-token')).rejects.toMatchObject({
      code: 'INVALID_GOOGLE_TOKEN',
    });
    expect(() => identityFromPayload(payload, [], now)).toThrow();
  });
});
