import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';

import { buildApp } from './build-app.js';

// One app per warm instance. Vercel invokes the Node handler, never a local listener.
export const app: FastifyInstance = buildApp();

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  try {
    await app.ready();
    app.server.emit('request', request, response);
  } catch {
    // Startup errors can contain credentials; never log or reflect the original exception.
    if (!response.headersSent && !response.writableEnded) {
      response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      response.end(
        JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống.' } }),
      );
    } else if (!response.writableEnded) {
      response.destroy();
    }
  }
}
