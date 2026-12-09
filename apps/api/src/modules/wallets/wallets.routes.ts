import {
  createWalletSchema,
  updateWalletSchema,
  idParamsSchema,
  walletSchema,
  walletsResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { WalletsService } from './wallets.service.js';

export const walletsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: WalletsService;
}> = (app, { hooks, service }, done) => {
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get('', { schema: { response: { 200: walletsResponseSchema } } }, (request) =>
    service.list(requireAuth(request).userId),
  );
  app.post(
    '',
    { schema: { body: createWalletSchema, response: { 201: walletSchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.create(requireAuth(request).userId, request.body)),
  );
  app.patch(
    '/:id',
    {
      schema: { params: idParamsSchema, body: updateWalletSchema, response: { 200: walletSchema } },
    },
    (request) => service.update(requireAuth(request).userId, request.params.id, request.body),
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await service.archive(requireAuth(request).userId, request.params.id);
    return reply.code(204).send();
  });
  done();
};
