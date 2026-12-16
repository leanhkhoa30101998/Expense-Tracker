import {
  createTransferSchema,
  transferHeadersSchema,
  transferQuerySchema,
  transferSchema,
  transfersResponseSchema,
  idParamsSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { TransfersService } from './transfers.service.js';
export const transfersRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<TransfersService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '',
    { schema: { querystring: transferQuerySchema, response: { 200: transfersResponseSchema } } },
    (request) => run(request, (service, ledgerId) => service.list(ledgerId, request.query)),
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
      const result = await run(request, (service, ledgerId, actorId) =>
        service.create(ledgerId, actorId, request.headers['idempotency-key'], request.body),
      );
      return reply.code(result.code).send(result.body);
    },
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await run(request, (service, ledgerId, actorId) =>
      service.remove(ledgerId, actorId, request.params.id),
    );
    return reply.code(204).send();
  });
  done();
};
