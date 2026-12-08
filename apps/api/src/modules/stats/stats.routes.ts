import {
  calendarQuerySchema,
  calendarResponseSchema,
  overviewQuerySchema,
  overviewResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { StatsService } from './stats.service.js';
export const statsRoutes: FastifyPluginCallbackZod<{ hooks: AuthHooks; service: StatsService }> = (
  app,
  { hooks, service },
  done,
) => {
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '/calendar',
    { schema: { querystring: calendarQuerySchema, response: { 200: calendarResponseSchema } } },
    (request) => service.calendar(requireAuth(request).userId, request.query.month),
  );
  app.get(
    '/overview',
    { schema: { querystring: overviewQuerySchema, response: { 200: overviewResponseSchema } } },
    (request) => service.overview(requireAuth(request).userId, request.query.month),
  );
  done();
};
