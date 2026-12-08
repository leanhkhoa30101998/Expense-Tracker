import {
  createTransferSchema,
  transferHeadersSchema,
  transferQuerySchema,
  transferSchema,
  transfersResponseSchema,
  idParamsSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { TransfersService } from './transfers.service.js';
export const transfersRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: TransfersService;
}> = (app, { hooks, service }, done) => {
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '',
    { schema: { querystring: transferQuerySchema, response: { 200: transfersResponseSchema } } },
    (request) => service.list(requireAuth(request).userId, request.query),
  );
  app.post(
    '',
    {
      schema: {
        headers: transferHeadersSchema,
        body: createTransferSchema,
        response: { 201: transferSchema },
      },
    },
    async (request, reply) => {
      const result = await service.create(
        requireAuth(request).userId,
        request.headers['idempotency-key'],
        request.body,
      );
      return reply.code(result.code).send(result.body);
    },
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await service.remove(requireAuth(request).userId, request.params.id);
    return reply.code(204).send();
  });
  done();
};
