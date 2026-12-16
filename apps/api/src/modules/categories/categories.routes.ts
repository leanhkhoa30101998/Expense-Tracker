import {
  categoriesResponseSchema,
  categoryOrderSchema,
  categoryQuerySchema,
  categorySchema,
  createCategorySchema,
  idParamsSchema,
  updateCategorySchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { CategoriesService } from './categories.service.js';

export const categoriesRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<CategoriesService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '',
    { schema: { querystring: categoryQuerySchema, response: { 200: categoriesResponseSchema } } },
    (request) => run(request, (service, ledgerId) => service.list(ledgerId, request.query.type)),
  );
  app.post(
    '',
    { schema: { body: createCategorySchema, response: { 201: categorySchema } } },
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
      schema: {
        params: idParamsSchema,
        body: updateCategorySchema,
        response: { 200: categorySchema },
      },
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
  app.put('/order', { schema: { body: categoryOrderSchema } }, async (request, reply) => {
    await run(request, (service, ledgerId) => service.order(ledgerId, request.body));
    return reply.code(204).send();
  });
  done();
};
