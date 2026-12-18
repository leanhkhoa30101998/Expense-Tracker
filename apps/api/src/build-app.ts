import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyLoggerOptions } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import { readEnv, type Env } from './config/env.js';
import { AppError } from './lib/errors.js';
import { createGoogleVerifier, type GoogleVerifier } from './lib/google-verify.js';
import { createAccessTokens } from './lib/tokens.js';
import { createAuthRepo } from './modules/auth/auth.repo.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { bankWebhookRoutes } from './modules/bank-webhooks/bank-webhooks.routes.js';
import { createCategoriesRepo } from './modules/categories/categories.repo.js';
import { categoriesRoutes } from './modules/categories/categories.routes.js';
import { createCategoriesService } from './modules/categories/categories.service.js';
import { createLedgerRepo } from './modules/ledger/ledger.repo.js';
import { ledgerRoutes } from './modules/ledger/ledger.routes.js';
import { createLedgerService } from './modules/ledger/ledger.service.js';
import { createMeRepo } from './modules/me/me.repo.js';
import { meRoutes } from './modules/me/me.routes.js';
import { createMeService } from './modules/me/me.service.js';
import { createStatsRepo } from './modules/stats/stats.repo.js';
import { statsRoutes } from './modules/stats/stats.routes.js';
import { createStatsService } from './modules/stats/stats.service.js';
import { createWalletsRepo } from './modules/wallets/wallets.repo.js';
import { walletsRoutes } from './modules/wallets/wallets.routes.js';
import { createWalletsService } from './modules/wallets/wallets.service.js';
import { createTransactionsRepo } from './modules/transactions/transactions.repo.js';
import { createTransactionsService } from './modules/transactions/transactions.service.js';
import { createTransfersRepo } from './modules/transfers/transfers.repo.js';
import { transfersRoutes } from './modules/transfers/transfers.routes.js';
import { createTransfersService } from './modules/transfers/transfers.service.js';
import { transactionsRoutes } from './modules/transactions/transactions.routes.js';
import { createReportsRepo } from './modules/reports/reports.repo.js';
import { createReportsService } from './modules/reports/reports.service.js';
import { reportsRoutes } from './modules/reports/reports.routes.js';
import { createExportRepo } from './modules/export/export.repo.js';
import { exportRoutes } from './modules/export/export.routes.js';
import { createExportService } from './modules/export/export.service.js';
import { registerAuth } from './plugins/auth.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { getPrismaClient, type Database } from './plugins/prisma.js';

interface AppOptions {
  config?: Env;
  logger?: boolean;
  /** Controlled destination for actual logger assertions; never supplied by HTTP input. */
  logStream?: FastifyLoggerOptions['stream'];
  /** Tests inject a client bound to the guarded *_test database. */
  prisma?: Database;
  /** Tests inject a fake; production verifies with Google. */
  googleVerifier?: GoogleVerifier;
}

export function buildApp(options: AppOptions = {}) {
  const config = options.config ?? readEnv();
  const app = Fastify({
    logger:
      (options.logger ?? config.NODE_ENV !== 'test')
        ? {
            level: config.LOG_LEVEL,
            redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body', 'res.headers'],
            ...(options.logStream ? { stream: options.logStream } : {}),
            serializers: {
              req(request) {
                // URLs, parameters, host and query strings can all contain credentials.
                // Log only trusted routing metadata, including for unmatched requests.
                return {
                  method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(
                    request.method,
                  )
                    ? request.method
                    : 'OTHER',
                  route: request.routeOptions.url ?? '[unmatched]',
                };
              },
              res(reply) {
                return { statusCode: reply.statusCode };
              },
            },
          }
        : false,
  });

  registerErrorHandler(app);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.register(helmet);

  // CORS otherwise sends its malformed-preflight error as plain text.
  app.addHook('onRequest', (request, _reply, done) => {
    if (
      request.method === 'OPTIONS' &&
      (!request.headers.origin || !request.headers['access-control-request-method'])
    ) {
      done(new AppError('BAD_REQUEST', 400, 'Yêu cầu không hợp lệ.'));
      return;
    }
    done();
  });

  const allowedOrigins = new Set([config.WEB_ORIGIN, 'capacitor://localhost', 'https://localhost']);
  app.register(cors, {
    origin(origin, callback) {
      if (origin === undefined || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new AppError('ORIGIN_NOT_ALLOWED', 403, 'Origin không được phép.'), false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client', 'Idempotency-Key', 'X-Ledger-Id'],
    strictPreflight: true,
  });

  app.register(cookie);
  // Limits are applied per scope (see auth routes), not globally.
  app.register(rateLimit, { global: false });

  const prisma = options.prisma ?? getPrismaClient(config.DATABASE_URL);
  const tokens = createAccessTokens(config.JWT_SECRET);
  const authRepo = createAuthRepo(prisma);
  const hooks = registerAuth(app, { config, allowedOrigins, tokens, repo: authRepo });
  const authService = createAuthService({
    repo: authRepo,
    verifier: options.googleVerifier ?? createGoogleVerifier(config.GOOGLE_CLIENT_IDS),
    tokens,
  });

  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.get(
    '/api/v1/health',
    { schema: { response: { 200: z.object({ status: z.literal('ok') }) } } },
    () => ({ status: 'ok' as const }),
  );
  typedApp.register(authRoutes, { prefix: '/api/v1/auth', config, hooks, service: authService });
  const bankConnection =
    config.NODE_ENV === 'production'
      ? config.APP_ENV === 'uat'
        ? config.SEPAY_UAT_CONNECTION
        : undefined
      : config.SEPAY_LOCAL_CONNECTION;
  if (bankConnection) {
    typedApp.register(bankWebhookRoutes, {
      prefix: '/api/v1/webhooks',
      db: prisma,
      connection: bankConnection,
    });
  }
  typedApp.register(ledgerRoutes, {
    prefix: '/api/v1',
    hooks,
    service: createLedgerService(createLedgerRepo(prisma)),
  });
  typedApp.register(meRoutes, {
    prefix: '/api/v1/me',
    hooks,
    service: createMeService(createMeRepo(prisma)),
  });

  typedApp.register(walletsRoutes, {
    prefix: '/api/v1/wallets',
    hooks,
    scope: { db: prisma, build: (tx) => createWalletsService(createWalletsRepo(tx)) },
  });
  typedApp.register(categoriesRoutes, {
    prefix: '/api/v1/categories',
    hooks,
    scope: { db: prisma, build: (tx) => createCategoriesService(createCategoriesRepo(tx)) },
  });
  typedApp.register(transactionsRoutes, {
    prefix: '/api/v1/transactions',
    hooks,
    scope: { db: prisma, build: (tx) => createTransactionsService(createTransactionsRepo(tx)) },
  });
  typedApp.register(transfersRoutes, {
    prefix: '/api/v1/transfers',
    hooks,
    scope: { db: prisma, build: (tx) => createTransfersService(createTransfersRepo(tx)) },
  });
  typedApp.register(statsRoutes, {
    prefix: '/api/v1/stats',
    hooks,
    scope: { db: prisma, build: (tx) => createStatsService(createStatsRepo(tx)) },
  });
  typedApp.register(reportsRoutes, {
    prefix: '/api/v1/reports',
    hooks,
    scope: { db: prisma, build: (tx) => createReportsService(createReportsRepo(tx)) },
  });
  typedApp.register(exportRoutes, {
    prefix: '/api/v1',
    hooks,
    scope: { db: prisma, build: (tx) => createExportService(createExportRepo(tx)) },
  });
  return typedApp;
}
