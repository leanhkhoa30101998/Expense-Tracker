import { sessionsResponseSchema, userSchema } from '@expense-tracker/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  cookiesOf,
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
  WEB_HEADERS,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
let app: ReturnType<typeof createTestApp>;

interface NativeLogin {
  accessToken: string;
  refreshToken: string;
  user: { id: string };
}

async function devLogin(email: string, headers: Record<string, string> = NATIVE_HEADERS) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/dev-login',
    headers,
    payload: { email },
  });
  expect(response.statusCode).toBe(200);
  return response;
}

async function nativeLogin(email: string) {
  return (await devLogin(email)).json<NativeLogin>();
}

function bearer(token: string) {
  return { ...NATIVE_HEADERS, authorization: `Bearer ${token}` };
}

beforeEach(async () => {
  await resetDatabase(db, url);
  app = createTestApp(db);
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

describe('GET /me', () => {
  it('returns the current user DTO without internal identifiers', async () => {
    const alice = await nativeLogin('alice@example.test');
    await nativeLogin('bob@example.test');
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: bearer(alice.accessToken),
    });
    expect(response.statusCode).toBe(200);
    const user = userSchema.parse(response.json());
    expect(user).toMatchObject({ id: alice.user.id, email: 'alice@example.test' });
    expect(response.body).not.toContain('googleId');
    expect(response.body).not.toContain('dev:');
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(response.statusCode).toBe(401);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
  });
});

describe('PATCH /me', () => {
  it('updates only the current user (native Bearer flow)', async () => {
    const alice = await nativeLogin('alice@example.test');
    const bob = await nativeLogin('bob@example.test');
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: bearer(alice.accessToken),
      payload: {
        name: '  Alice  ',
        timezone: 'Asia/Tokyo',
        avatarUrl: 'https://example.com/a.png',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toMatchObject({
      id: alice.user.id,
      name: 'Alice',
      timezone: 'Asia/Tokyo',
      avatarUrl: 'https://example.com/a.png',
    });
    const storedBob = await db.user.findUniqueOrThrow({ where: { id: bob.user.id } });
    expect(storedBob).toMatchObject({ name: 'Dev User', timezone: 'Asia/Ho_Chi_Minh' });

    const cleared = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: bearer(alice.accessToken),
      payload: { avatarUrl: null },
    });
    expect(cleared.json<{ avatarUrl: null; name: string }>()).toMatchObject({
      avatarUrl: null,
      name: 'Alice',
    });
  });

  it.each([
    {},
    { name: '   ' },
    { name: 'x'.repeat(101) },
    { timezone: 'Moon/Sea' },
    { avatarUrl: 'javascript:alert(1)' },
    { email: 'other@example.test' },
    { id: 'other-user' },
  ])('rejects invalid body %j', async (payload) => {
    const alice = await nativeLogin('alice@example.test');
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: bearer(alice.accessToken),
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('applies web CSRF checks to cookie-authenticated writes', async () => {
    const access = cookiesOf(await devLogin('alice@example.test', WEB_HEADERS)).access_token ?? '';
    const patch = (headers: Record<string, string>) =>
      app.inject({
        method: 'PATCH',
        url: '/api/v1/me',
        headers,
        cookies: { access_token: access },
        payload: { name: 'Changed' },
      });
    for (const headers of [
      {},
      NATIVE_HEADERS,
      { 'x-client': 'web' },
      { ...WEB_HEADERS, origin: 'https://evil.example' },
    ]) {
      expect([403]).toContain((await patch(headers)).statusCode);
    }
    expect((await db.user.findFirstOrThrow()).name).toBe('Dev User');
    const allowed = await patch(WEB_HEADERS);
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json<{ name: string }>().name).toBe('Changed');
  });
});

describe('/me/sessions', () => {
  it('lists only the current user active sessions and flags the current one', async () => {
    const phone = await nativeLogin('alice@example.test');
    const laptop = await nativeLogin('alice@example.test');
    await nativeLogin('bob@example.test');
    const revoked = await nativeLogin('alice@example.test');
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: bearer(revoked.accessToken),
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me/sessions',
      headers: bearer(phone.accessToken),
    });
    expect(response.statusCode).toBe(200);
    const { sessions } = sessionsResponseSchema.parse(response.json());
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.isCurrent)).toHaveLength(1);
    const ownSessions = await db.session.findMany({
      where: { userId: phone.user.id, revokedAt: null },
    });
    expect(sessions.map((session) => session.id).sort()).toEqual(
      ownSessions.map((session) => session.id).sort(),
    );
    expect(sessions.every((session) => session.client === 'native')).toBe(true);
    expect(response.body).not.toContain('refreshTokenHash');
    expect(response.body).not.toContain(laptop.refreshToken);
  });

  it('revokes one of my sessions (soft) so its access token stops working immediately', async () => {
    const phone = await nativeLogin('alice@example.test');
    const laptop = await nativeLogin('alice@example.test');
    const laptopSession = await db.session.findFirstOrThrow({
      where: { userId: laptop.user.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(laptop.accessToken) }))
        .statusCode,
    ).toBe(200);

    const revoke = () =>
      app.inject({
        method: 'DELETE',
        url: `/api/v1/me/sessions/${laptopSession.id}`,
        headers: bearer(phone.accessToken),
      });
    expect((await revoke()).statusCode).toBe(204);
    const stored = await db.session.findUniqueOrThrow({ where: { id: laptopSession.id } });
    expect(stored.revokedAt).not.toBeNull();

    // Repeating keeps the original revocation time.
    expect((await revoke()).statusCode).toBe(204);
    expect(
      (await db.session.findUniqueOrThrow({ where: { id: laptopSession.id } })).revokedAt,
    ).toEqual(stored.revokedAt);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: bearer(laptop.accessToken),
    });
    expect(me.statusCode).toBe(401);
    const refresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: laptop.refreshToken },
    });
    expect(refresh.statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(phone.accessToken) }))
        .statusCode,
    ).toBe(200);
  });

  it("returns 404 for another user's or an unknown session and leaves it untouched", async () => {
    const alice = await nativeLogin('alice@example.test');
    const bob = await nativeLogin('bob@example.test');
    const bobSession = await db.session.findFirstOrThrow({ where: { userId: bob.user.id } });
    for (const id of [bobSession.id, 'missing-session']) {
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/me/sessions/${id}`,
        headers: bearer(alice.accessToken),
      });
      expect(response.statusCode).toBe(404);
      expect(response.json<unknown>()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    }
    expect(
      (await db.session.findUniqueOrThrow({ where: { id: bobSession.id } })).revokedAt,
    ).toBeNull();
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(bob.accessToken) }))
        .statusCode,
    ).toBe(200);
  });

  it('validates the session id and requires authentication', async () => {
    const alice = await nativeLogin('alice@example.test');
    const tooLong = await app.inject({
      method: 'DELETE',
      url: `/api/v1/me/sessions/${'x'.repeat(129)}`,
      headers: bearer(alice.accessToken),
    });
    // Fastify's maxParamLength (100) rejects oversized IDs before schema validation runs.
    expect(tooLong.statusCode).toBe(414);
    expect(await db.session.count({ where: { revokedAt: { not: null } } })).toBe(0);
    const anonymous = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me/sessions/anything',
      headers: NATIVE_HEADERS,
    });
    expect(anonymous.statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/me/sessions' })).statusCode).toBe(401);
  });
});
