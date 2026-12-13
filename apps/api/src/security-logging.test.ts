import { expect, it } from 'vitest';
import { buildApp } from './build-app.js';
import { readEnv } from './config/env.js';

it('logs method, route template and status without request/query/response/error credentials', async () => {
  const chunks: string[] = [];
  const app = buildApp({
    logger: true,
    logStream: {
      write(message: string) {
        chunks.push(message);
      },
    },
    config: readEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1:5432/expense_tracker_test',
      WEB_ORIGIN: 'http://localhost:5173',
      JWT_SECRET: 'test-only-jwt-secret-with-32-plus-characters',
    }),
  });
  app.get('/security-check/:id', (_request, reply) =>
    reply
      .header('set-cookie', 'access_token=RESPONSE_COOKIE_SENTINEL; HttpOnly')
      .send({ ok: true }),
  );
  app.get('/security-error', () => {
    throw new Error('ERROR_CREDENTIAL_SENTINEL');
  });
  try {
    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google?idToken=QUERY_TOKEN_SENTINEL',
      headers: {
        origin: 'http://localhost:5173',
        'x-client': 'web',
        authorization: 'Bearer AUTH_HEADER_SENTINEL',
        cookie: 'access_token=REQUEST_COOKIE_SENTINEL',
        host: 'HOST_CREDENTIAL_SENTINEL',
      },
      payload: { idToken: 'BODY_TOKEN_SENTINEL' },
    });
    expect(auth.statusCode).toBeGreaterThanOrEqual(400);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/security-check/PATH_CREDENTIAL_SENTINEL?refreshToken=SECOND_QUERY_SENTINEL',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/UNKNOWN_PATH_SENTINEL?token=UNKNOWN_QUERY_SENTINEL',
        })
      ).statusCode,
    ).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/security-error' })).statusCode).toBe(500);
  } finally {
    await app.close();
  }
  const output = chunks.join('');
  for (const sentinel of [
    'QUERY_TOKEN_SENTINEL',
    'AUTH_HEADER_SENTINEL',
    'REQUEST_COOKIE_SENTINEL',
    'HOST_CREDENTIAL_SENTINEL',
    'BODY_TOKEN_SENTINEL',
    'PATH_CREDENTIAL_SENTINEL',
    'SECOND_QUERY_SENTINEL',
    'UNKNOWN_PATH_SENTINEL',
    'UNKNOWN_QUERY_SENTINEL',
    'RESPONSE_COOKIE_SENTINEL',
    'ERROR_CREDENTIAL_SENTINEL',
  ])
    expect(output).not.toContain(sentinel);
  const rows: unknown[] = chunks.flatMap((chunk) =>
    chunk
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line: string) => JSON.parse(line) as unknown),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({ req: { method: 'POST', route: '/api/v1/auth/google' } }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({ req: { method: 'GET', route: '/security-check/:id' } }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({ req: { method: 'GET', route: '[unmatched]' } }),
  );
  expect(rows).toContainEqual(expect.objectContaining({ res: { statusCode: 500 } }));
});
