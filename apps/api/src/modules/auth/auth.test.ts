import { authResponseSchema } from '@expense-tracker/shared';
import { SignJWT } from 'jose';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GoogleIdentity } from '../../lib/google-verify.js';
import {
  cookiesOf,
  createTestApp,
  createTestDatabase,
  FakeGoogleVerifier,
  NATIVE_HEADERS,
  resetDatabase,
  TEST_JWT_SECRET,
  testConfig,
  WEB_HEADERS,
} from '../../lib/test-app.js';
import { ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_ISSUER } from '../../lib/tokens.js';
import { normalizeDisplayName } from './auth.service.js';

const { db, url } = createTestDatabase();
const apps: ReturnType<typeof createTestApp>[] = [];
let verifier: FakeGoogleVerifier;

const alice: GoogleIdentity = {
  googleId: 'google-alice',
  email: 'alice@example.com',
  name: 'Alice Nguyễn',
  picture: 'https://lh3.googleusercontent.com/a/alice',
};

function createApp(config = testConfig()) {
  const app = createTestApp(db, { verifier, config });
  apps.push(app);
  return app;
}

type App = ReturnType<typeof createApp>;

function googleLogin(
  app: App,
  identity: GoogleIdentity,
  headers: Record<string, string> = WEB_HEADERS,
) {
  const idToken = `id-token-${identity.googleId}`;
  verifier.identities.set(idToken, identity);
  return app.inject({ method: 'POST', url: '/api/v1/auth/google', headers, payload: { idToken } });
}

async function nativeLogin(app: App, identity: GoogleIdentity = alice) {
  const response = await googleLogin(app, identity, NATIVE_HEADERS);
  expect(response.statusCode).toBe(200);
  return response.json<{ accessToken: string; refreshToken: string; user: { id: string } }>();
}

function getMe(app: App, accessToken: string) {
  return app.inject({
    method: 'GET',
    url: '/api/v1/me',
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

/** Polls until `count` backends of the test DB are blocked waiting on a lock. */
async function waitForLockWaiters(count: number) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const [row] = await db.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Expected ${count} requests waiting on the session row lock`);
}

beforeEach(async () => {
  await resetDatabase(db, url);
  verifier = new FakeGoogleVerifier();
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

afterAll(async () => {
  await db.$disconnect();
});

describe('POST /auth/google', () => {
  it('creates and seeds a new user, opens a session and sets web cookies only', async () => {
    const response = await googleLogin(createApp(), alice);
    expect(response.statusCode).toBe(200);
    const body = response.json<{ user: { id: string; name: string } }>();
    expect(Object.keys(body)).toEqual(['user']);
    expect(body.user).toMatchObject({
      email: 'alice@example.com',
      name: 'Alice Nguyễn',
      avatarUrl: 'https://lh3.googleusercontent.com/a/alice',
      timezone: 'Asia/Ho_Chi_Minh',
    });
    expect(response.body).not.toContain('google-alice');

    const cookies = Object.fromEntries(response.cookies.map((cookie) => [cookie.name, cookie]));
    expect(cookies.access_token).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      path: '/api/v1',
    });
    expect(cookies.refresh_token).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      path: '/api/v1/auth',
      maxAge: 30 * 24 * 60 * 60,
    });
    expect(cookies.access_token?.maxAge).toBe(15 * 60);
    for (const cookie of response.cookies) {
      expect(cookie.secure).toBeUndefined();
      expect(cookie.domain).toBeUndefined();
    }

    const userId = body.user.id;
    const wallets = await db.wallet.findMany({ where: { ownerId: userId } });
    expect(wallets).toHaveLength(1);
    expect(wallets[0]).toMatchObject({ name: 'Chi tiêu', initialBalance: 0n, archivedAt: null });

    const categories = await db.category.findMany({
      where: { ownerId: userId },
      orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }],
    });
    const byType = (type: 'EXPENSE' | 'INCOME') =>
      categories.filter((category) => category.type === type);
    expect(byType('EXPENSE').map((category) => category.name)).toEqual([
      'Ăn uống',
      'Đi lại',
      'Mua sắm',
      'Bia',
      'Cà phê',
      'Cân đối',
      'Điện-Gas-Internet',
      'Giải trí',
      'Nhà cửa',
      'Du lịch',
      'Sức khoẻ',
      'Thể thao',
      'Sự kiện',
      'Spa',
      'Đầu tư',
      'Khác',
    ]);
    expect(byType('INCOME').map((category) => category.name)).toEqual([
      'Lương',
      'Thưởng',
      'Phụ cấp',
      'Lãi đầu tư',
      'Thu khác',
    ]);
    for (const type of ['EXPENSE', 'INCOME'] as const) {
      expect(byType(type).map((category) => category.sortOrder)).toEqual(
        byType(type).map((_, index) => index),
      );
    }
    for (const category of categories) {
      expect(category.icon).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(category.archivedAt).toBeNull();
    }

    const sessions = await db.session.findMany({ where: { userId } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.client).toBe('web');
    // Only the hash is stored.
    expect(sessions[0]?.refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sessions[0]?.refreshTokenHash).not.toBe(cookiesOf(response).refresh_token);
  });

  it('keeps existing users and their edited profile on later logins without reseeding', async () => {
    const app = createApp();
    const first = await nativeLogin(app);
    await db.user.update({ where: { id: first.user.id }, data: { name: 'Tên đã sửa' } });
    const second = await nativeLogin(app, { ...alice, name: 'Google Name' });
    expect(second.user).toMatchObject({ id: first.user.id, name: 'Tên đã sửa' });
    expect(await db.user.count()).toBe(1);
    expect(await db.wallet.count()).toBe(1);
    expect(await db.category.count()).toBe(21);
    expect(await db.session.count({ where: { userId: first.user.id } })).toBe(2);
  });

  it('handles two concurrent first logins of the same Google account as one user', async () => {
    const app = createApp();
    const responses = await Promise.all([
      googleLogin(app, alice, NATIVE_HEADERS),
      googleLogin(app, alice, NATIVE_HEADERS),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(await db.user.count()).toBe(1);
    expect(await db.wallet.count()).toBe(1);
    expect(await db.category.count()).toBe(21);
    expect(await db.session.count()).toBe(2);
  });

  it('normalizes the Google name and drops unusable avatar URLs', async () => {
    const app = createApp();
    const long = await nativeLogin(app, {
      googleId: 'google-long',
      email: 'long@example.com',
      name: `  ${'Nguyễn '.repeat(30)}  `,
      picture: 'javascript:alert(1)',
    });
    expect(long.user.id).toBeDefined();
    const stored = await db.user.findUniqueOrThrow({ where: { googleId: 'google-long' } });
    expect(stored.name.length).toBeLessThanOrEqual(100);
    expect(stored.name).toBe(stored.name.trim());
    expect(stored.avatarUrl).toBeNull();

    await nativeLogin(app, {
      googleId: 'google-empty',
      email: 'empty.name@example.com',
      name: ' \n ',
      picture: null,
    });
    expect((await db.user.findUniqueOrThrow({ where: { googleId: 'google-empty' } })).name).toBe(
      'empty.name',
    );
  });

  it('rejects an invalid Google token without creating anything', async () => {
    const response = await createApp().inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      headers: WEB_HEADERS,
      payload: { idToken: 'forged' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'INVALID_GOOGLE_TOKEN' } });
    expect(response.cookies).toHaveLength(0);
    expect(await db.user.count()).toBe(0);
  });

  it.each([{}, { idToken: '' }, { idToken: 'x', ownerId: 'other' }])(
    'rejects an invalid body %j with VALIDATION_ERROR',
    async (payload) => {
      const response = await createApp().inject({
        method: 'POST',
        url: '/api/v1/auth/google',
        headers: WEB_HEADERS,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json<unknown>()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
      expect(verifier.calls).toBe(0);
    },
  );
});

describe('CSRF and origin checks (PROJECT.md 9.1)', () => {
  it.each([
    { origin: 'https://evil.example', 'x-client': 'native' },
    { origin: 'https://evil.example', 'x-client': 'web' },
    { origin: 'null', 'x-client': 'native' },
  ])('blocks a wrong Origin before verifying the token: %j', async (headers) => {
    const response = await googleLogin(createApp(), alice, headers);
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'ORIGIN_NOT_ALLOWED' } });
    expect(verifier.calls).toBe(0);
    expect(await db.user.count()).toBe(0);
  });

  it.each([
    { name: 'missing Origin', headers: { 'x-client': 'web' } },
    { name: 'missing X-Client', headers: { origin: WEB_HEADERS.origin } },
    { name: 'unknown X-Client', headers: { ...WEB_HEADERS, 'x-client': 'browser' } },
  ])('rejects web login with $name', async ({ headers }) => {
    const response = await googleLogin(createApp(), alice, headers);
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'CSRF_REJECTED' } });
    expect(verifier.calls).toBe(0);
  });

  it('rejects a web login form post that is not JSON', async () => {
    const response = await createApp().inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      headers: { ...WEB_HEADERS, 'content-type': 'text/plain' },
      payload: '{"idToken":"id-token-google-alice"}',
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'CSRF_REJECTED' } });
    expect(verifier.calls).toBe(0);
  });

  it('applies web CSRF checks to a request claiming native that carries auth cookies', async () => {
    const app = createApp();
    const login = await googleLogin(app, alice);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      cookies: { refresh_token: cookiesOf(login).refresh_token ?? '' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'CSRF_REJECTED' } });
  });

  it('accepts native requests from the Capacitor origins and without an Origin', async () => {
    const app = createApp();
    for (const origin of ['capacitor://localhost', 'https://localhost', undefined]) {
      const headers = origin ? { ...NATIVE_HEADERS, origin } : NATIVE_HEADERS;
      expect((await googleLogin(app, alice, headers)).statusCode).toBe(200);
    }
  });
});

describe('web flow (cookies)', () => {
  it('logs in, reads /me, rotates the refresh cookie and logs out', async () => {
    const app = createApp();
    const login = await googleLogin(app, alice);
    const first = cookiesOf(login);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      cookies: { access_token: first.access_token ?? '' },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json<{ email: string }>().email).toBe('alice@example.com');

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: WEB_HEADERS,
      cookies: { refresh_token: first.refresh_token ?? '' },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(Object.keys(refreshed.json<object>())).toEqual(['user']);
    const second = cookiesOf(refreshed);
    expect(second.refresh_token).toBeDefined();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(second.access_token).toBeDefined();

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: WEB_HEADERS,
      cookies: { refresh_token: first.refresh_token ?? '' },
    });
    expect(reused.statusCode).toBe(401);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: WEB_HEADERS,
      cookies: {
        access_token: second.access_token ?? '',
        refresh_token: second.refresh_token ?? '',
      },
    });
    expect(logout.statusCode).toBe(204);
    const cleared = Object.fromEntries(logout.cookies.map((cookie) => [cookie.name, cookie]));
    expect(cleared.access_token).toMatchObject({ value: '', path: '/api/v1' });
    expect(cleared.refresh_token).toMatchObject({ value: '', path: '/api/v1/auth' });

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      cookies: { access_token: second.access_token ?? '' },
    });
    expect(afterLogout.statusCode).toBe(401);
    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: WEB_HEADERS,
      cookies: { refresh_token: second.refresh_token ?? '' },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);
  });

  it('marks cookies Secure in production', async () => {
    const app = createApp(testConfig({ NODE_ENV: 'production' }));
    const response = await googleLogin(app, alice);
    expect(response.statusCode).toBe(200);
    expect(response.cookies.map((cookie) => cookie.secure)).toEqual([true, true]);
  });
});

describe('native flow (JSON tokens + Bearer)', () => {
  it('returns tokens in JSON without cookies and accepts Bearer access tokens', async () => {
    const app = createApp();
    const response = await googleLogin(app, alice, NATIVE_HEADERS);
    expect(response.statusCode).toBe(200);
    expect(response.cookies).toHaveLength(0);
    const tokens = authResponseSchema.parse(response.json());
    expect(tokens).toHaveProperty('accessToken');
    const body = response.json<{ accessToken: string; refreshToken: string }>();
    expect((await getMe(app, body.accessToken)).statusCode).toBe(200);

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: body.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.cookies).toHaveLength(0);
    const next = refreshed.json<{ accessToken: string; refreshToken: string }>();
    expect(next.refreshToken).not.toBe(body.refreshToken);
    expect((await getMe(app, next.accessToken)).statusCode).toBe(200);

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: body.refreshToken },
    });
    expect(reused.statusCode).toBe(401);
    expect(reused.json<unknown>()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { ...NATIVE_HEADERS, authorization: `Bearer ${next.accessToken}` },
    });
    expect(logout.statusCode).toBe(204);
    expect((await getMe(app, next.accessToken)).statusCode).toBe(401);
  });

  it('logs out with only a refresh token (expired access token case)', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: tokens.refreshToken },
    });
    expect(logout.statusCode).toBe(204);
    expect((await getMe(app, tokens.accessToken)).statusCode).toBe(401);
  });

  it('rejects refresh without a token and with an invalid body', async () => {
    const app = createApp();
    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
    });
    expect(missing.statusCode).toBe(401);
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: 'x', sessionId: 'other' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json<unknown>()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});

describe('refresh rotation', () => {
  it('lets exactly one of two concurrent refreshes succeed without revoking the session', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    const session = await db.session.findFirstOrThrow();
    const refresh = (refreshToken: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        headers: NATIVE_HEADERS,
        payload: { refreshToken },
      });

    // Barrier: hold the session row lock so both refreshes are in flight at the database and
    // blocked before either can write. A read-then-write rotation would let both succeed here.
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked = () => {};
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const locker = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Session" WHERE "id" = ${session.id} FOR UPDATE`;
        markLocked();
        await released;
      },
      { timeout: 15_000 },
    );
    await Promise.race([locked, locker]);
    const pending = Promise.all([refresh(tokens.refreshToken), refresh(tokens.refreshToken)]);
    try {
      await waitForLockWaiters(2);
    } finally {
      release();
      await locker;
    }
    const responses = await pending;
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 401]);

    const winner = responses.find((response) => response.statusCode === 200);
    const next = winner?.json<{ accessToken: string; refreshToken: string }>();
    expect(next).toBeDefined();
    // The session survives: the winner's tokens and the earlier access token still work.
    expect((await getMe(app, next?.accessToken ?? '')).statusCode).toBe(200);
    expect((await getMe(app, tokens.accessToken)).statusCode).toBe(200);
    expect((await refresh(next?.refreshToken ?? '')).statusCode).toBe(200);
    expect(await db.session.count({ where: { revokedAt: null } })).toBe(1);
  });

  it('rejects refresh and access for an expired session', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await getMe(app, tokens.accessToken)).statusCode).toBe(401);
    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: NATIVE_HEADERS,
      payload: { refreshToken: tokens.refreshToken },
    });
    expect(refreshed.statusCode).toBe(401);
  });
});

describe('access token verification', () => {
  it('rejects the access token of a revoked session immediately', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    expect((await getMe(app, tokens.accessToken)).statusCode).toBe(200);
    await db.session.updateMany({ data: { revokedAt: new Date() } });
    const response = await getMe(app, tokens.accessToken);
    expect(response.statusCode).toBe(401);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
  });

  it('rejects a request carrying both an access cookie and a Bearer header', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${tokens.accessToken}` },
      cookies: { access_token: tokens.accessToken },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toMatchObject({ error: { code: 'AMBIGUOUS_CREDENTIALS' } });
  });

  it('rejects expired, foreign-key, wrong-claim, unsigned and malformed tokens', async () => {
    const app = createApp();
    const tokens = await nativeLogin(app);
    const session = await db.session.findFirstOrThrow();
    const sign = (
      secret: string,
      edit: (jwt: SignJWT) => SignJWT = (jwt) => jwt,
      alg: 'HS256' | 'HS512' = 'HS256',
    ) =>
      edit(
        new SignJWT({ sid: session.id })
          .setProtectedHeader({ alg })
          .setSubject(session.userId)
          .setIssuer(ACCESS_TOKEN_ISSUER)
          .setAudience(ACCESS_TOKEN_AUDIENCE)
          .setIssuedAt()
          .setExpirationTime('15m'),
      ).sign(new TextEncoder().encode(secret));

    // Sanity check: the helper produces a valid token with the right key.
    expect((await getMe(app, await sign(TEST_JWT_SECRET))).statusCode).toBe(200);

    const header = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: session.userId, sid: session.id, exp: 4102444800, iat: 1 }),
    ).toString('base64url');
    const invalid = [
      await sign(TEST_JWT_SECRET, (jwt) =>
        jwt.setExpirationTime(Math.floor(Date.now() / 1000) - 60),
      ),
      await sign('another-secret-with-at-least-32-characters!!'),
      await sign(TEST_JWT_SECRET, (jwt) => jwt.setAudience('other-audience')),
      await sign(TEST_JWT_SECRET, (jwt) => jwt.setIssuer('other-issuer')),
      await sign(TEST_JWT_SECRET, (jwt) => jwt.setSubject('another-user')),
      await sign(TEST_JWT_SECRET, undefined, 'HS512'),
      `${header}.${payload}.`,
      tokens.refreshToken,
    ];
    for (const token of invalid) {
      expect((await getMe(app, token)).statusCode).toBe(401);
    }
    const malformed = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Basic ${tokens.accessToken}` },
    });
    expect(malformed.statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/me' })).statusCode).toBe(401);
  });
});

describe('POST /auth/dev-login', () => {
  it('logs in a fake, seeded user in test via web and native flows', async () => {
    const app = createApp();
    const web = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: WEB_HEADERS,
    });
    expect(web.statusCode).toBe(200);
    expect(web.json<{ user: { email: string } }>().user.email).toBe('dev@example.test');
    expect(cookiesOf(web).access_token).toBeDefined();

    const native = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'second@example.test', name: 'Second' },
    });
    expect(native.statusCode).toBe(200);
    expect(native.json<{ accessToken: string }>().accessToken).toBeDefined();
    expect(await db.user.count()).toBe(2);
    expect(await db.wallet.count()).toBe(2);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'not-an-email' },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('returns 404 when NODE_ENV=production', async () => {
    const app = createApp(testConfig({ NODE_ENV: 'production' }));
    for (const headers of [WEB_HEADERS, NATIVE_HEADERS]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        headers,
        payload: {},
      });
      expect(response.statusCode).toBe(404);
      expect(response.json<unknown>()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    }
    expect(await db.user.count()).toBe(0);
  });
});

describe('rate limit', () => {
  it('allows 10 requests per minute across /auth/* and then returns 429', async () => {
    const app = createApp();
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      const response = await app.inject({
        method: 'POST',
        url: index % 2 === 0 ? '/api/v1/auth/refresh' : '/api/v1/auth/google',
        headers: NATIVE_HEADERS,
        payload: index % 2 === 0 ? { refreshToken: 'unknown' } : { idToken: 'unknown' },
      });
      statuses.push(response.statusCode);
      if (index === 10) {
        expect(response.json<unknown>()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
        expect(response.headers['retry-after']).toBeDefined();
      }
    }
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
    // Other routes are not limited by the auth bucket.
    expect((await app.inject({ method: 'GET', url: '/api/v1/health' })).statusCode).toBe(200);
  });
});

describe('normalizeDisplayName', () => {
  it('trims, collapses whitespace, caps at 100 UTF-16 units without splitting emoji', () => {
    expect(normalizeDisplayName('  An \t  Bình ', 'x@example.com')).toBe('An Bình');
    const emojiName = `${'a'.repeat(99)}😀tail`;
    const normalized = normalizeDisplayName(emojiName, 'x@example.com');
    expect(normalized).toBe('a'.repeat(99));
    expect(normalizeDisplayName(null, 'local.part@example.com')).toBe('local.part');
    expect(normalizeDisplayName('', '@example.com')).toBe('Người dùng');
  });
});
