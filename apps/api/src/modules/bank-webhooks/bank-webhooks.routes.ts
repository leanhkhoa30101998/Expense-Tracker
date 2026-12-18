import type { FastifyPluginCallback } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { Database } from '../../plugins/prisma.js';
import { importBankEvent, type BankConnection } from './bank-webhooks.service.js';
import { parseSePay, verifySePay } from './sepay.js';

type Options = {
  db: Database;
  connection: BankConnection;
};

export const bankWebhookRoutes: FastifyPluginCallback<Options> = (
  app,
  { db, connection },
  done,
) => {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, finish) =>
    finish(null, body),
  );

  app.post<{ Params: { connectionId: string } }>(
    '/sepay/:connectionId',
    { bodyLimit: 16_384 },
    async (request, reply) => {
      if (request.params.connectionId !== connection.id)
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy kết nối ngân hàng.');
      const raw = request.body;
      if (
        !Buffer.isBuffer(raw) ||
        !verifySePay(
          raw,
          request.headers['x-sepay-timestamp'],
          request.headers['x-sepay-signature'],
          connection.secret,
        )
      ) {
        throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Chữ ký webhook không hợp lệ.');
      }
      await importBankEvent(db, 'sepay', connection, parseSePay(raw));
      return reply.code(201).send({ success: true });
    },
  );
  done();
};
