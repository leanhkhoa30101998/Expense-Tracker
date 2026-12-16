import {
  categoryReportQuerySchema,
  categoryReportResponseSchema,
  monthlyReportQuerySchema,
  monthlyReportResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { ReportsService } from './reports.service.js';
export const reportsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<ReportsService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.csrf);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '/by-category',
    {
      schema: {
        querystring: categoryReportQuerySchema,
        response: { 200: categoryReportResponseSchema },
      },
    },
    (request) => run(request, (service, ledgerId) => service.byCategory(ledgerId, request.query)),
  );
  app.get(
    '/monthly',
    {
      schema: {
        querystring: monthlyReportQuerySchema,
        response: { 200: monthlyReportResponseSchema },
      },
    },
    (request) => run(request, (service, ledgerId) => service.monthly(ledgerId, request.query)),
  );
  done();
};
