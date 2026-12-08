import {
  idParamsSchema,
  sessionsResponseSchema,
  updateMeSchema,
  userSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { MeService } from './me.service.js';

interface MeRoutesOptions {
  hooks: AuthHooks;
  service: MeService;
}

export const meRoutes: FastifyPluginCallbackZod<MeRoutesOptions> = (app, options, done) => {
  const { hooks, service } = options;
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);

  app.get('', { schema: { response: { 200: userSchema } } }, async (request) => {
    return service.getMe(requireAuth(request).userId);
  });

  app.patch(
    '',
    { schema: { body: updateMeSchema, response: { 200: userSchema } } },
    async (request) => {
      return service.updateMe(requireAuth(request).userId, request.body);
    },
  );

  app.get(
    '/sessions',
    { schema: { response: { 200: sessionsResponseSchema } } },
    async (request) => {
      const auth = requireAuth(request);
      return { sessions: await service.listSessions(auth.userId, auth.sessionId) };
    },
  );

  app.delete('/sessions/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await service.revokeSession(requireAuth(request).userId, request.params.id);
    return reply.code(204).send();
  });
  done();
};
