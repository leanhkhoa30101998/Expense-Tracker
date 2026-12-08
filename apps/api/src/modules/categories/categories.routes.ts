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

import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { CategoriesService } from './categories.service.js';

export const categoriesRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: CategoriesService;
}> = (app, { hooks, service }, done) => {
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '',
    { schema: { querystring: categoryQuerySchema, response: { 200: categoriesResponseSchema } } },
    (request) => service.list(requireAuth(request).userId, request.query.type),
  );
  app.post(
    '',
    { schema: { body: createCategorySchema, response: { 201: categorySchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.create(requireAuth(request).userId, request.body)),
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
    (request) => service.update(requireAuth(request).userId, request.params.id, request.body),
  );
  app.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    await service.archive(requireAuth(request).userId, request.params.id);
    return reply.code(204).send();
  });
  app.put('/order', { schema: { body: categoryOrderSchema } }, async (request, reply) => {
    await service.order(requireAuth(request).userId, request.body);
    return reply.code(204).send();
  });
  done();
};
