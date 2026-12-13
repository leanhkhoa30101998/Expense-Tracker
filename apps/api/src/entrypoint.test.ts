import { afterAll, expect, it, vi } from 'vitest';

import { testDatabaseUrl } from './config/database.js';
import { disconnectPrismaClient } from './plugins/prisma.js';

vi.stubEnv('NODE_ENV', 'test');
vi.stubEnv('DATABASE_URL', testDatabaseUrl());
vi.stubEnv('JWT_SECRET', 'test-only-jwt-secret-more-than-32-characters');

const { default: handler, app } = await import('./app.js');
const server = createServer((request, response) => {
  void handler(request, response);
});

afterAll(async () => {
  if (server.listening) {
    server.close();
    await once(server, 'close');
  }
  await app.close();
  await disconnectPrismaClient();
  vi.unstubAllEnvs();
});

it('exports a Node HTTP handler sharing one Fastify app without a Fastify listener', async () => {
  expect(app.server.listening).toBe(false);
  expect((await import('./app.js')).app).toBe(app);
  expect((await import('./app.js')).default).toBe(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected local HTTP address');
  const origin = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${origin}/api/v1/health`);
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok' });
  expect(health.headers.get('x-content-type-options')).toBe('nosniff');
  const protectedRoute = await fetch(`${origin}/api/v1/me`);
  expect(protectedRoute.status).toBe(401);
  expect(await protectedRoute.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
  const missing = await fetch(`${origin}/missing`);
  expect(missing.status).toBe(404);
  expect(app.server.listening).toBe(false);

  vi.spyOn(app, 'ready').mockImplementationOnce(() => {
    throw new Error('private-boot-secret');
  });
  const failed = await fetch(`${origin}/api/v1/health`);
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({
    error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống.' },
  });
});
import { createServer } from 'node:http';
import { once } from 'node:events';
