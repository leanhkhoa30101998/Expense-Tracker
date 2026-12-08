import { OAuth2Client, type TokenPayload } from 'google-auth-library';

import { AppError } from './errors.js';

export interface GoogleIdentity {
  googleId: string;
  email: string;
  name: string | null;
  picture: string | null;
}

/** Verifies a Google ID token; tests inject a fake implementation and never call Google. */
export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleIdentity>;
}

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

function invalidToken() {
  return new AppError('INVALID_GOOGLE_TOKEN', 401, 'Đăng nhập Google không hợp lệ.');
}

/**
 * Checks claims after the library has verified the signature and expiry. Audience and issuer
 * are re-checked here so the guarantees do not depend on library defaults.
 */
export function identityFromPayload(
  payload: TokenPayload | undefined,
  clientIds: readonly string[],
  nowSeconds = Math.floor(Date.now() / 1000),
): GoogleIdentity {
  if (
    !payload ||
    !clientIds.includes(payload.aud) ||
    !GOOGLE_ISSUERS.includes(payload.iss) ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSeconds ||
    payload.email_verified !== true ||
    typeof payload.email !== 'string' ||
    payload.email === '' ||
    typeof payload.sub !== 'string' ||
    payload.sub === ''
  ) {
    throw invalidToken();
  }
  return {
    googleId: payload.sub,
    email: payload.email,
    name: typeof payload.name === 'string' ? payload.name : null,
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
}

export function createGoogleVerifier(clientIds: readonly string[]): GoogleVerifier {
  const client = new OAuth2Client();
  return {
    async verify(idToken) {
      // An empty audience list must never mean "accept any audience".
      if (clientIds.length === 0) throw invalidToken();
      let payload: TokenPayload | undefined;
      try {
        const ticket = await client.verifyIdToken({ idToken, audience: [...clientIds] });
        payload = ticket.getPayload();
      } catch {
        // Library errors may quote token contents; never forward them.
        throw invalidToken();
      }
      return identityFromPayload(payload, clientIds);
    },
  };
}
