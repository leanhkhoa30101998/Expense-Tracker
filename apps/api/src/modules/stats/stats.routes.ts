import {
  calendarQuerySchema,
  calendarResponseSchema,
  overviewQuerySchema,
  overviewResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { StatsService } from './stats.service.js';
export const statsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<StatsService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '/calendar',
    { schema: { querystring: calendarQuerySchema, response: { 200: calendarResponseSchema } } },
    (request) =>
      run(request, (service, ledgerId) => service.calendar(ledgerId, request.query.month)),
  );
  app.get(
    '/overview',
    { schema: { querystring: overviewQuerySchema, response: { 200: overviewResponseSchema } } },
    (request) =>
      run(
        request,
        (service, ledgerId) => service.overview(ledgerId, request.query.month),
        'RepeatableRead',
      ),
  );
  done();
};
