import { exportTransactionsQuerySchema } from '@expense-tracker/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { AuthHooks } from '../../plugins/auth.js';
import { scopedService, type ScopedService } from '../../plugins/ledger-scope.js';
import type { ExportService } from './export.service.js';

export const exportRoutes: FastifyPluginCallbackZod<{
  hooks: AuthHooks;
  scope: ScopedService<ExportService>;
}> = (app, { hooks, scope }, done) => {
  const run = scopedService(scope);
  app.addHook('onRequest', hooks.authenticate);
  app.get(
    '/export.csv',
    { schema: { querystring: exportTransactionsQuerySchema } },
    async (request, reply) => {
      const csv = await run(request, (service, ledgerId) => service.csv(ledgerId, request.query));
      return reply
        .header('Cache-Control', 'no-store')
        .header(
          'Content-Disposition',
          `attachment; filename="giao-dich-${request.query.from}-${request.query.to}.csv"`,
        )
        .type('text/csv; charset=utf-8')
        .send(csv);
    },
  );
  done();
};
