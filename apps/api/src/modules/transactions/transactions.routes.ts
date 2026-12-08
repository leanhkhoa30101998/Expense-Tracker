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
import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { TransactionsService } from './transactions.service.js';
export const transactionsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: TransactionsService;
}> = (app, { hooks, service }, done) => {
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
    (request) => service.list(requireAuth(request).userId, request.query),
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
      const result = await service.create(
        requireAuth(request).userId,
        request.headers['idempotency-key'],
        request.body,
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
    (request) => service.update(requireAuth(request).userId, request.params.id, request.body),
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await service.remove(requireAuth(request).userId, request.params.id);
    return reply.code(204).send();
  });
  done();
};
