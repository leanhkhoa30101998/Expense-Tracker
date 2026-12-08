import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import { readEnv, type Env } from './config/env.js';
import { AppError } from './lib/errors.js';
import { registerErrorHandler } from './plugins/error-handler.js';

interface AppOptions {
  config?: Env;
  logger?: boolean;
}

export function buildApp(options: AppOptions = {}) {
  const config = options.config ?? readEnv();
  const app = Fastify({
    logger:
      (options.logger ?? config.NODE_ENV !== 'test')
        ? {
            level: config.LOG_LEVEL,
            redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body', 'res.headers'],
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
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client', 'Idempotency-Key'],
    strictPreflight: true,
  });

  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.get(
    '/api/v1/health',
    { schema: { response: { 200: z.object({ status: z.literal('ok') }) } } },
    () => ({ status: 'ok' as const }),
  );

  return typedApp;
}
