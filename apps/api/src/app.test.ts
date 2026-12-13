import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { buildApp } from './build-app.js';
import { readEnv } from './config/env.js';
import { AppError } from './lib/errors.js';

const config = readEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://ci-user:dummy@127.0.0.1:5432/expense_tracker_test',
  WEB_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'test-only-jwt-secret-with-32-plus-characters',
});
const apps: ReturnType<typeof buildApp>[] = [];

function createApp() {
  const app = buildApp({ config });
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('API foundation', () => {
  it('serves public health without opening a listening socket and applies Helmet', async () => {
    const app = createApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual({ status: 'ok' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(app.server.listening).toBe(false);
  });

  it.each(['http://localhost:5173', 'capacitor://localhost', 'https://localhost'])(
    'allows exact web/native origin %s with credentials',
    async (origin) => {
      const app = createApp();
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/health',
        headers: { origin },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    },
  );

  it.each(['http://localhost:5173', 'capacitor://localhost', 'https://localhost'])(
    'accepts preflight for all API headers from %s',
    async (origin) => {
      const app = createApp();
      const response = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/health',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type,authorization,x-client,idempotency-key',
        },
      });
      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      const allowedHeaders = String(response.headers['access-control-allow-headers']).toLowerCase();
      for (const header of ['content-type', 'authorization', 'x-client', 'idempotency-key']) {
        expect(allowedHeaders).toContain(header);
      }
    },
  );

  it.each([
    'https://evil.example',
    'http://localhost:5173.evil.example',
    'https://localhost.evil.example',
    'null',
  ])('rejects a non-allowlisted origin %s', async (origin) => {
    const app = createApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin, 'x-client': 'native' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'ORIGIN_NOT_ALLOWED' } });
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects preflight from a disallowed origin', async () => {
    const response = await createApp().inject({
      method: 'OPTIONS',
      url: '/api/v1/health',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('returns the standard error envelope for invalid preflight and unknown routes', async () => {
    const app = createApp();
    const malformed = await app.inject({ method: 'OPTIONS', url: '/api/v1/health' });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json<unknown>()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
    const missing = await app.inject({ method: 'GET', url: '/health' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json<unknown>()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('validates request schemas through Zod and serializes validation errors consistently', async () => {
    const app = createApp();
    app.post(
      '/__test/validate',
      { schema: { body: z.object({ name: z.string().min(1) }) } },
      (request) => ({ name: request.body.name }),
    );
    const invalid = await app.inject({
      method: 'POST',
      url: '/__test/validate',
      payload: { name: '' },
    });
    expect(invalid.statusCode).toBe(400);
    const validation = invalid.json<{ error: { code: string; details: { fields: unknown } } }>();
    expect(validation.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(validation.error.details.fields)).toBe(true);
    const valid = await app.inject({
      method: 'POST',
      url: '/__test/validate',
      payload: { name: 'ok' },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json<unknown>()).toEqual({ name: 'ok' });
  });

  it('handles AppError details without exposing unexpected server errors', async () => {
    const app = createApp();
    app.get('/__test/conflict', () => {
      throw new AppError('CONFLICT', 409, 'Dữ liệu bị xung đột.', { field: 'name' });
    });
    app.get('/__test/internal', () => {
      throw new Error('secret-token-and-database-password');
    });
    app.get('/__test/internal-app-error', () => {
      throw new AppError('PRIVATE_CODE', 500, 'secret-token-and-database-password');
    });
    const conflict = await app.inject({ method: 'GET', url: '/__test/conflict' });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<unknown>()).toEqual({
      error: { code: 'CONFLICT', message: 'Dữ liệu bị xung đột.', details: { field: 'name' } },
    });
    for (const url of ['/__test/internal', '/__test/internal-app-error']) {
      const internal = await app.inject({ method: 'GET', url });
      expect(internal.statusCode).toBe(500);
      expect(internal.json<unknown>()).toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống.' },
      });
      expect(internal.body).not.toContain('secret');
      expect(internal.body).not.toContain('stack');
    }
  });

  it('normalizes malformed JSON and oversized request errors without reflecting raw input', async () => {
    const app = createApp();
    app.post('/__test/body', { schema: { body: z.object({ name: z.string() }) } }, () => ({
      ok: true,
    }));
    const malformed = await app.inject({
      method: 'POST',
      url: '/__test/body',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":"private-payload-secret"',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json<unknown>()).toEqual({
      error: { code: 'BAD_REQUEST', message: 'Yêu cầu không hợp lệ.' },
    });
    expect(malformed.body).not.toContain('private-payload-secret');

    const oversized = await app.inject({
      method: 'POST',
      url: '/__test/body',
      payload: { name: 'private-payload-secret'.repeat(60000) },
    });
    expect(oversized.statusCode).toBe(413);
    expect(oversized.json<unknown>()).toEqual({
      error: { code: 'BAD_REQUEST', message: 'Yêu cầu không hợp lệ.' },
    });
    expect(oversized.body).not.toContain('private-payload-secret');
  });

  it('does not expose synthetic test routes in a normal app', async () => {
    const response = await createApp().inject({ method: 'GET', url: '/__test/validate' });
    expect(response.statusCode).toBe(404);
  });
});
