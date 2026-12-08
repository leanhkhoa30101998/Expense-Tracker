import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

import { AppError } from '../lib/errors.js';

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      // Do not serialize arbitrary errors: their messages can contain tokens or DB URLs.
      request.log.error({ errorCode: 'INTERNAL_ERROR' }, 'Request failed');
      return reply.code(500).send({
        error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống.' },
      });
    }

    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu gửi lên không hợp lệ.',
          details: {
            fields: error.validation.map((issue) => ({
              path: issue.instancePath,
              message: issue.message ?? 'Dữ liệu không hợp lệ.',
            })),
          },
        },
      });
    }

    return reply.code(statusCode >= 400 ? statusCode : 400).send({
      error: { code: 'BAD_REQUEST', message: 'Yêu cầu không hợp lệ.' },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài nguyên.' },
    });
  });
}
