import {
  categoryReportQuerySchema,
  categoryReportResponseSchema,
  monthlyReportQuerySchema,
  monthlyReportResponseSchema,
} from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { requireAuth, type AuthHooks } from '../../plugins/auth.js';
import type { ReportsService } from './reports.service.js';
export const reportsRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  service: ReportsService;
}> = (app, { hooks, service }, done) => {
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
    (request) => service.byCategory(requireAuth(request).userId, request.query),
  );
  app.get(
    '/monthly',
    {
      schema: {
        querystring: monthlyReportQuerySchema,
        response: { 200: monthlyReportResponseSchema },
      },
    },
    (request) => service.monthly(requireAuth(request).userId, request.query),
  );
  done();
};
