import {
  createTransactionSchema,
  updateTransactionSchema,
  transactionHeadersSchema,
  transactionQuerySchema,
  transactionSchema,
  transactionsResponseSchema,
  idParamsSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { TransactionsService } from './transactions.service.js';
export const transactionsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<TransactionsService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '',
    {
      schema: {
        querystring: transactionQuerySchema,
        response: { 200: transactionsResponseSchema },
      },
    },
    (request) => run(request, (service, ledgerId) => service.list(ledgerId, request.query)),
  );
  app.post(
    '',
    {
      schema: {
        headers: transactionHeadersSchema,
        body: createTransactionSchema,
        response: { 201: transactionSchema },
      },
    },
    async (request, reply) => {
      const result = await run(request, (service, ledgerId, actorId) =>
        service.create(ledgerId, actorId, request.headers['idempotency-key'], request.body),
      );
      return reply.code(result.code).send(result.body);
    },
  );
  app.patch(
    '/:id',
    {
      schema: {
        params: idParamsSchema,
        body: updateTransactionSchema,
        response: { 200: transactionSchema },
      },
    },
    (request) =>
      run(request, (service, ledgerId) =>
        service.update(ledgerId, request.params.id, request.body),
      ),
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await run(request, (service, ledgerId, actorId) =>
      service.remove(ledgerId, actorId, request.params.id),
    );
    return reply.code(204).send();
  });
  done();
};
