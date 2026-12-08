import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { Env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_MS,
  type AccessTokens,
} from '../lib/tokens.js';
import type { AuthRepo } from '../modules/auth/auth.repo.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
// Host-only cookies (no Domain): through the web rewrite they belong to the web host.
const ACCESS_COOKIE_PATH = '/api/v1';
// The refresh token is only ever sent to /auth/refresh and /auth/logout.
const REFRESH_COOKIE_PATH = '/api/v1/auth';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const BEARER = /^Bearer ([A-Za-z0-9_\-.]+)$/;

function unauthorized() {
  return new AppError('UNAUTHORIZED', 401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
}

function csrfRejected() {
  return new AppError('CSRF_REJECTED', 403, 'Yêu cầu bị từ chối.');
}

function hasBody(request: FastifyRequest) {
  const length = request.headers['content-length'];
  return (
    (length !== undefined && length !== '0') || request.headers['transfer-encoding'] !== undefined
  );
}

function isJson(contentType: string | undefined) {
  return contentType?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

export function usesAuthCookies(request: FastifyRequest) {
  return (
    request.cookies[ACCESS_COOKIE] !== undefined || request.cookies[REFRESH_COOKIE] !== undefined
  );
}

/** X-Client only selects how tokens are transported; it grants no trust. */
export function clientType(request: FastifyRequest): 'web' | 'native' {
  return request.headers['x-client'] === 'native' ? 'native' : 'web';
}

/**
 * Reads the access token from the cookie or `Authorization: Bearer`. Sending both is rejected
 * with 400 (not 401) so clients do not answer it with a refresh-and-retry loop.
 */
export function readAccessToken(request: FastifyRequest): string | null {
  const cookie = request.cookies[ACCESS_COOKIE];
  const header = request.headers.authorization;
  if (cookie !== undefined && header !== undefined) {
    throw new AppError(
      'AMBIGUOUS_CREDENTIALS',
      400,
      'Không gửi đồng thời cookie và header Authorization.',
    );
  }
  if (header !== undefined) {
    const match = BEARER.exec(header);
    if (!match?.[1]) throw unauthorized();
    return match[1];
  }
  return cookie === undefined || cookie === '' ? null : cookie;
}

function cookieOptions(config: Env, path: string): CookieSerializeOptions {
  return { httpOnly: true, sameSite: 'lax', secure: config.NODE_ENV === 'production', path };
}

export function setAuthCookies(
  reply: FastifyReply,
  config: Env,
  tokens: { accessToken: string; refreshToken: string },
) {
  reply.setCookie(ACCESS_COOKIE, tokens.accessToken, {
    ...cookieOptions(config, ACCESS_COOKIE_PATH),
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  reply.setCookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...cookieOptions(config, REFRESH_COOKIE_PATH),
    maxAge: REFRESH_TOKEN_TTL_MS / 1000,
  });
}

export function clearAuthCookies(reply: FastifyReply, config: Env) {
  reply.clearCookie(ACCESS_COOKIE, cookieOptions(config, ACCESS_COOKIE_PATH));
  reply.clearCookie(REFRESH_COOKIE, cookieOptions(config, REFRESH_COOKIE_PATH));
}

export function registerAuth(
  app: FastifyInstance,
  deps: { config: Env; allowedOrigins: ReadonlySet<string>; tokens: AccessTokens; repo: AuthRepo },
) {
  const { allowedOrigins, tokens, repo } = deps;
  app.decorateRequest('auth', null);

  /**
   * PROJECT.md 9.1 CSRF guard (onRequest, before any business logic or body parsing).
   * Web flow (any auth cookie, or not claiming native): allowlisted Origin, `X-Client: web`
   * and JSON content type when a body is present. Native without cookies: Origin, if sent,
   * must still be allowlisted.
   */
  function assertCsrf(request: FastifyRequest) {
    if (!UNSAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    if (origin !== undefined && !allowedOrigins.has(origin)) {
      throw new AppError('ORIGIN_NOT_ALLOWED', 403, 'Origin không được phép.');
    }
    if (request.headers['x-client'] === 'native' && !usesAuthCookies(request)) return;
    if (origin === undefined || request.headers['x-client'] !== 'web') throw csrfRejected();
    if (hasBody(request) && !isJson(request.headers['content-type'])) throw csrfRejected();
  }

  return {
    csrf: (request: FastifyRequest): Promise<void> =>
      Promise.resolve().then(() => assertCsrf(request)),

    /** Requires a valid access JWT whose session is still active in the DB. */
    authenticate: async (request: FastifyRequest): Promise<void> => {
      const token = readAccessToken(request);
      if (token === null) throw unauthorized();
      const claims = await tokens.verify(token);
      if (!claims) throw unauthorized();
      const session = await repo.findActiveSession(claims.sessionId, claims.userId, new Date());
      if (!session) throw unauthorized();
      request.auth = claims;
    },
  };
}

export type AuthHooks = ReturnType<typeof registerAuth>;

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}
