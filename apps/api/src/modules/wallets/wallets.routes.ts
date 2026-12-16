import {
  archivedWalletsResponseSchema,
  createWalletSchema,
  updateWalletSchema,
  idParamsSchema,
  walletSchema,
  walletsResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { WalletsService } from './wallets.service.js';

export const walletsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<WalletsService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get('', { schema: { response: { 200: walletsResponseSchema } } }, (request) =>
    run(request, (service, ledgerId) => service.list(ledgerId)),
  );
  app.get(
    '/archived',
    { schema: { response: { 200: archivedWalletsResponseSchema } } },
    (request) => run(request, (service, ledgerId) => service.listArchived(ledgerId)),
  );
  app.post(
    '/:id/restore',
    { schema: { params: idParamsSchema, response: { 200: walletSchema } } },
    (request) => run(request, (service, ledgerId) => service.restore(ledgerId, request.params.id)),
  );
  app.post(
    '',
    { schema: { body: createWalletSchema, response: { 201: walletSchema } } },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          await run(request, (service, ledgerId, actorId) =>
            service.create(ledgerId, actorId, request.body),
          ),
        ),
  );
  app.patch(
    '/:id',
    {
      schema: { params: idParamsSchema, body: updateWalletSchema, response: { 200: walletSchema } },
    },
    (request) =>
      run(request, (service, ledgerId) =>
        service.update(ledgerId, request.params.id, request.body),
      ),
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await run(request, (service, ledgerId) => service.archive(ledgerId, request.params.id));
    return reply.code(204).send();
  });
  done();
};
