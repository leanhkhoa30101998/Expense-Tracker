import {
  acceptLedgerInvitationSchema,
  createdLedgerInvitationSchema,
  createLedgerInvitationSchema,
  idParamsSchema,
  ledgerInvitationsSchema,
  ledgerSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { LedgerService } from './ledger.service.js';

export const ledgerRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: LedgerService;
}> = (app, { hooks, service }, done) => {
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get('/ledger', { schema: { response: { 200: ledgerSchema } } }, (request) =>
    service.read(requireAuth(request).userId),
  );
  app.get(
    '/ledger/invitations',
    { schema: { response: { 200: ledgerInvitationsSchema } } },
    (request) => service.listInvitations(requireAuth(request).userId),
  );
  app.post(
    '/ledger/invitations',
    {
      schema: {
        body: createLedgerInvitationSchema,
        response: { 201: createdLedgerInvitationSchema },
      },
    },
    async (request, reply) => {
      const created = await service.invite(
        requireAuth(request).userId,
        request.headers['x-ledger-id'],
        request.body.email,
      );
      return reply.code(201).send(created);
    },
  );
  app.delete(
    '/ledger/invitations/:id',
    { schema: { params: idParamsSchema } },
    async (request, reply) => {
      await service.revoke(
        requireAuth(request).userId,
        request.headers['x-ledger-id'],
        request.params.id,
      );
      return reply.code(204).send();
    },
  );
  app.post(
    '/ledger-invitations/accept',
    { schema: { body: acceptLedgerInvitationSchema, response: { 200: ledgerSchema } } },
    (request) =>
      service.accept(
        requireAuth(request).userId,
        request.headers['x-ledger-id'],
        request.body.token,
      ),
  );
  app.post('/ledger/leave', { schema: { response: { 200: ledgerSchema } } }, (request) =>
    service.leave(requireAuth(request).userId, request.headers['x-ledger-id']),
  );
  app.delete(
    '/ledger/members/:id',
    { schema: { params: idParamsSchema, response: { 200: ledgerSchema } } },
    (request) =>
      service.removeMember(
        requireAuth(request).userId,
        request.headers['x-ledger-id'],
        request.params.id,
      ),
  );
  done();
};
