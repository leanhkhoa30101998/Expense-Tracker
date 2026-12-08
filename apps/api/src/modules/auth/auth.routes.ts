import {
  authResponseSchema,
  devLoginSchema,
  googleLoginSchema,
  refreshSchema,
} from '@expense-tracker/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import type { Env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import {
  clearAuthCookies,
  clientType,
  readAccessToken,
  REFRESH_COOKIE,
  setAuthCookies,
  type AuthHooks,
} from '../../plugins/auth.js';
import type { AuthService, IssuedSession } from './auth.service.js';

interface AuthRoutesOptions {
  config: Env;
  hooks: AuthHooks;
  service: AuthService;
}

const AUTH_RATE_LIMIT = { max: 10, timeWindow: 60_000 } as const;
const response = { 200: authResponseSchema };

function sendSession(
  request: FastifyRequest,
  reply: FastifyReply,
  config: Env,
  issued: IssuedSession,
) {
  if (clientType(request) === 'native') return issued;
  setAuthCookies(reply, config, issued);
  return { user: issued.user };
}

/** Refresh token from the cookie (web) or JSON body (native); both at once is ambiguous. */
function readRefreshToken(request: FastifyRequest, bodyToken: string | undefined) {
  const cookie = request.cookies[REFRESH_COOKIE];
  if (cookie !== undefined && bodyToken !== undefined) {
    throw new AppError('AMBIGUOUS_CREDENTIALS', 400, 'Chỉ gửi refresh token theo một cách.');
  }
  return bodyToken ?? (cookie === '' ? undefined : cookie) ?? null;
}

export const authRoutes: FastifyPluginCallbackZod<AuthRoutesOptions> = (app, options, done) => {
  const { config, hooks, service } = options;

  // One shared per-IP counter for every /auth/* route (in-memory, per instance: PROJECT.md 12.3).
  app.addHook(
    'onRequest',
    app.rateLimit({
      ...AUTH_RATE_LIMIT,
      errorResponseBuilder: () =>
        new AppError('RATE_LIMITED', 429, 'Quá nhiều yêu cầu, vui lòng thử lại sau.'),
    }),
  );
  app.addHook('onRequest', hooks.csrf);

  app.post('/google', { schema: { body: googleLoginSchema, response } }, async (request, reply) => {
    const issued = await service.loginWithGoogle(
      request.body.idToken,
      clientType(request),
      request.headers['user-agent'],
    );
    return sendSession(request, reply, config, issued);
  });

  app.post(
    '/refresh',
    { schema: { body: refreshSchema.nullish(), response } },
    async (request, reply) => {
      const token = readRefreshToken(request, request.body?.refreshToken);
      if (token === null) {
        throw new AppError('UNAUTHORIZED', 401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      // Failed refreshes leave cookies untouched: a request that lost a concurrent rotation must
      // not clear the cookies just set by the winner.
      return sendSession(request, reply, config, await service.refresh(token));
    },
  );

  app.post('/logout', { schema: { body: refreshSchema.nullish() } }, async (request, reply) => {
    await service.logout({
      accessToken: readAccessToken(request),
      refreshToken: readRefreshToken(request, request.body?.refreshToken),
    });
    if (clientType(request) === 'web') clearAuthCookies(reply, config);
    return reply.code(204).send();
  });

  if (config.NODE_ENV !== 'production') {
    app.post(
      '/dev-login',
      { schema: { body: devLoginSchema.nullish(), response } },
      async (request, reply) => {
        const issued = await service.devLogin(
          request.body ?? {},
          clientType(request),
          request.headers['user-agent'],
        );
        return sendSession(request, reply, config, issued);
      },
    );
  }
  done();
};
