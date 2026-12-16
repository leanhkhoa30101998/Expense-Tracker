import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import {
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
let app: ReturnType<typeof createTestApp>;
const transactions = '/api/v1/transactions';

beforeEach(async () => {
  await resetDatabase(db, url);
  app = createTestApp(db);
});
afterEach(async () => app.close());
afterAll(async () => db.$disconnect());

async function login(name: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/dev-login',
    headers: NATIVE_HEADERS,
    payload: { email: `${name}@example.test` },
  });
  expect(response.statusCode, response.body).toBe(200);
  const { accessToken, user } = response.json<{ accessToken: string; user: { id: string } }>();
  const { ledgerId } = await db.membership.findFirstOrThrow({
    where: { userId: user.id, leftAt: null },
  });
  return {
    userId: user.id,
    ledgerId,
    headers: { ...NATIVE_HEADERS, authorization: `Bearer ${accessToken}` },
  };
}

async function expenseInput(ownerId: string) {
  const wallet = await db.wallet.findFirstOrThrow({ where: { ownerId } });
  const category = await db.category.findFirstOrThrow({ where: { ownerId, type: 'EXPENSE' } });
  return {
    walletId: wallet.id,
    categoryId: category.id,
    type: 'EXPENSE',
    amount: '70000',
    occurredOn: '2026-12-16',
    note: 'Chi tiêu trước khi cùng dùng sổ',
  };
}

async function moveMembership(userId: string, ledgerId: string) {
  await db.$transaction([
    db.membership.updateMany({ where: { userId, leftAt: null }, data: { leftAt: new Date() } }),
    db.membership.create({ data: { userId, ledgerId } }),
  ]);
}

it('allows a member to read and edit another member’s expense without changing its author', async () => {
  const author = await login('author');
  const editor = await login('editor');
  const outsider = await login('outsider');
  const create = await app.inject({
    method: 'POST',
    url: transactions,
    headers: {
      ...author.headers,
      'x-ledger-id': author.ledgerId,
      'idempotency-key': randomUUID(),
    },
    payload: await expenseInput(author.userId),
  });
  expect(create.statusCode, create.body).toBe(201);
  const { id } = create.json<{ id: string }>();
  await moveMembership(editor.userId, author.ledgerId);

  const visible = await app.inject({ method: 'GET', url: transactions, headers: editor.headers });
  expect(visible.statusCode, visible.body).toBe(200);
  expect(visible.json()).toMatchObject({ transactions: [{ id, createdById: author.userId }] });

  const edit = await app.inject({
    method: 'PATCH',
    url: `${transactions}/${id}`,
    headers: { ...editor.headers, 'x-ledger-id': author.ledgerId },
    payload: { note: 'Được chỉnh sửa bởi thành viên khác', amount: '71000' },
  });
  expect(edit.statusCode, edit.body).toBe(200);
  expect(edit.json()).toMatchObject({ id, createdById: author.userId, amount: '71000' });

  const denied = await app.inject({
    method: 'PATCH',
    url: `${transactions}/${id}`,
    headers: outsider.headers,
    payload: { amount: '1' },
  });
  expect(denied.statusCode, denied.body).toBe(404);
  expect(await db.transaction.findUniqueOrThrow({ where: { id } })).toMatchObject({
    createdById: author.userId,
    amount: 71000n,
  });

  const filtered = await app.inject({
    method: 'GET',
    url: `${transactions}?createdById=${author.userId}`,
    headers: editor.headers,
  });
  expect(filtered.statusCode, filtered.body).toBe(200);
  expect(filtered.json()).toMatchObject({ transactions: [{ id }] });

  const hiddenAuthor = await app.inject({
    method: 'GET',
    url: `${transactions}?createdById=${outsider.userId}`,
    headers: editor.headers,
  });
  expect(hiddenAuthor.statusCode, hiddenAuthor.body).toBe(404);
});

it('lets different members post into the same wallet with independently scoped retry keys', async () => {
  const author = await login('author');
  const member = await login('member');
  const payload = await expenseInput(author.userId);
  await moveMembership(member.userId, author.ledgerId);
  const key = randomUUID();
  const post = (headers: typeof author.headers) =>
    app.inject({
      method: 'POST',
      url: transactions,
      headers: { ...headers, 'x-ledger-id': author.ledgerId, 'idempotency-key': key },
      payload,
    });

  const first = await post(author.headers);
  const second = await post(member.headers);
  const replay = await post(member.headers);
  expect(first.statusCode, first.body).toBe(201);
  expect(second.statusCode, second.body).toBe(201);
  expect(replay.statusCode, replay.body).toBe(201);
  expect(replay.json()).toEqual(second.json());
  expect(await db.transaction.findMany({ where: { walletId: payload.walletId } })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ createdById: author.userId }),
      expect.objectContaining({ createdById: member.userId }),
    ]),
  );
  expect(await db.transaction.count({ where: { walletId: payload.walletId } })).toBe(2);
});

it('rejects an expense draft scoped to the ledger the author just left', async () => {
  const member = await login('member');
  const host = await login('host');
  const payload = await expenseInput(member.userId);
  await moveMembership(member.userId, host.ledgerId);

  const response = await app.inject({
    method: 'POST',
    url: transactions,
    headers: {
      ...member.headers,
      'x-ledger-id': member.ledgerId,
      'idempotency-key': randomUUID(),
    },
    payload,
  });
  expect(response.statusCode, response.body).toBe(409);
  expect(await db.transaction.count()).toBe(0);
  expect(await db.idempotencyRecord.count()).toBe(0);
});
