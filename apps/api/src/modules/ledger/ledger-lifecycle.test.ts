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
const base = '/api/v1';

interface Member {
  id: string;
  email: string;
  authorization: string;
}

interface Ledger {
  id: string;
  viewerId: string;
  members: { userId: string; name: string }[];
}

interface Entry {
  id: string;
  walletId: string;
  categoryId: string;
  createdById: string;
  amount: string;
  note: string;
}

beforeEach(async () => {
  await resetDatabase(db, url);
  app = createTestApp(db);
});
afterEach(async () => app.close());
afterAll(async () => db.$disconnect());

function headers(user: Member, ledgerId?: string) {
  return {
    ...NATIVE_HEADERS,
    authorization: user.authorization,
    ...(ledgerId ? { 'x-ledger-id': ledgerId } : {}),
  };
}

async function login(name: string): Promise<Member> {
  const email = `${name}@example.test`;
  const login = await app.inject({
    method: 'POST',
    url: `${base}/auth/dev-login`,
    headers: NATIVE_HEADERS,
    payload: { email, name },
  });
  expect(login.statusCode, login.body).toBe(200);
  const { accessToken, user } = login.json<{ accessToken: string; user: { id: string } }>();
  return { email, id: user.id, authorization: `Bearer ${accessToken}` };
}

async function ledger(user: Member) {
  const response = await app.inject({
    method: 'GET',
    url: `${base}/ledger`,
    headers: headers(user),
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<Ledger>();
}

async function invite(user: Member, ledgerId: string, email: string) {
  const response = await app.inject({
    method: 'POST',
    url: `${base}/ledger/invitations`,
    headers: headers(user, ledgerId),
    payload: { email },
  });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ id: string; token: string }>();
}

function accept(user: Member, token: string, ledgerId?: string) {
  return app.inject({
    method: 'POST',
    url: `${base}/ledger-invitations/accept`,
    headers: headers(user, ledgerId),
    payload: { token },
  });
}

async function postExpense(
  actor: Member,
  ledgerId: string,
  referenceOwner: Member,
  amount: string,
  note: string,
) {
  const wallet = await db.wallet.findFirstOrThrow({
    where: { ownerId: referenceOwner.id, ledgerId },
  });
  const category = await db.category.findFirstOrThrow({
    where: { ledgerId, type: 'EXPENSE', archivedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  const payload = {
    walletId: wallet.id,
    categoryId: category.id,
    type: 'EXPENSE',
    amount,
    occurredOn: '2026-12-16',
    note,
  };
  const key = randomUUID();
  const response = await app.inject({
    method: 'POST',
    url: `${base}/transactions`,
    headers: { ...headers(actor, ledgerId), 'idempotency-key': key },
    payload,
  });
  expect(response.statusCode, response.body).toBe(201);
  return { expense: response.json<Entry>(), payload, key };
}

async function entries(user: Member, createdById?: string) {
  const query = createdById ? `?createdById=${encodeURIComponent(createdById)}` : '';
  const response = await app.inject({
    method: 'GET',
    url: `${base}/transactions${query}`,
    headers: headers(user),
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ transactions: Entry[] }>().transactions;
}

it('grows one ledger from one to four members, then moves only the departing author’s history', async () => {
  const host = await login('An');
  const first = await login('Binh');
  const second = await login('Chi');
  const third = await login('Dung');
  const people = [host, first, second, third];
  const original = await Promise.all(people.map((person) => ledger(person)));
  expect(new Set(original.map((value) => value.id)).size).toBe(4);
  const originalEntries: Entry[] = [];
  for (const [index, person] of people.entries()) {
    const current = original[index]!;
    const post = await postExpense(person, current.id, person, `${index + 1}000`, person.email);
    originalEntries.push(post.expense);
  }

  const sharedId = original[0]!.id;
  for (const [index, person] of people.slice(1).entries()) {
    const invitation = await invite(host, sharedId, person.email);
    if (person === first) {
      const wrongRecipient = await accept(third, invitation.token);
      expect(wrongRecipient.statusCode, wrongRecipient.body).toBe(404);
    }
    const results = await Promise.all([
      accept(person, invitation.token),
      ...(person === first ? [accept(person, invitation.token)] : []),
    ]);
    const joined = results[0];
    expect(joined.statusCode, joined.body).toBe(200);
    expect(joined.json<Ledger>()).toMatchObject({ id: sharedId, viewerId: person.id });
    for (const duplicate of results.slice(1)) {
      expect(duplicate.statusCode, duplicate.body).toBe(200);
      expect(duplicate.json<Ledger>().id).toBe(sharedId);
    }
    expect((await ledger(host)).members.map(({ userId }) => userId).sort()).toEqual(
      people
        .slice(0, index + 2)
        .map(({ id }) => id)
        .sort(),
    );
    expect((await entries(person)).map(({ id }) => id).sort()).toEqual(
      originalEntries
        .slice(0, index + 2)
        .map(({ id }) => id)
        .sort(),
    );
    const retry = await accept(person, invitation.token);
    expect(retry.statusCode, retry.body).toBe(200);
  }

  const oldDraft = await app.inject({
    method: 'PATCH',
    url: `${base}/transactions/${originalEntries[3]!.id}`,
    headers: headers(third, original[3]!.id),
    payload: { note: 'Không được ghi từ bản nháp cũ' },
  });
  expect(oldDraft.statusCode, oldDraft.body).toBe(409);
  const noScope = await app.inject({
    method: 'PATCH',
    url: `${base}/transactions/${originalEntries[3]!.id}`,
    headers: headers(third),
    payload: { note: 'Thiếu mã sổ của bản nháp' },
  });
  expect(noScope.statusCode, noScope.body).toBe(409);
  const patched = await app.inject({
    method: 'PATCH',
    url: `${base}/transactions/${originalEntries[3]!.id}`,
    headers: headers(first, sharedId),
    payload: { note: 'Thành viên khác sửa', amount: '5000' },
  });
  expect(patched.statusCode, patched.body).toBe(200);
  expect((await entries(host, third.id))[0]).toMatchObject({
    id: originalEntries[3]!.id,
    note: 'Thành viên khác sửa',
    createdById: third.id,
  });

  const sharedWalletEntry = await postExpense(third, sharedId, host, '123', 'Chi qua ví của nhóm');
  const guestWalletId = originalEntries[3]!.walletId;
  await db.wallet.update({ where: { id: guestWalletId }, data: { initialBalance: 9000n } });
  const retainedEntry = await postExpense(host, sharedId, third, '321', 'Nhóm chi qua ví khách');
  const retainedTransfer = await app.inject({
    method: 'POST',
    url: `${base}/transfers`,
    headers: { ...headers(host, sharedId), 'idempotency-key': randomUUID() },
    payload: {
      fromWalletId: guestWalletId,
      toWalletId: originalEntries[0]!.walletId,
      occurredOn: '2026-12-16',
      amount: '200',
    },
  });
  expect(retainedTransfer.statusCode, retainedTransfer.body).toBe(201);
  const left = await app.inject({
    method: 'POST',
    url: `${base}/ledger/leave`,
    headers: headers(third, sharedId),
    payload: {},
  });
  expect(left.statusCode, left.body).toBe(200);
  const solo = left.json<Ledger>();
  expect(solo.id).not.toBe(sharedId);
  expect(solo.members.map(({ userId }) => userId)).toEqual([third.id]);
  expect((await ledger(host)).members).toHaveLength(3);
  expect((await entries(host)).map(({ id }) => id).sort()).toEqual(
    originalEntries
      .slice(0, 3)
      .concat(retainedEntry.expense)
      .map(({ id }) => id)
      .sort(),
  );
  const departed = await entries(third);
  expect(departed.map(({ id }) => id).sort()).toEqual(
    [originalEntries[3]!.id, sharedWalletEntry.expense.id].sort(),
  );
  const remapped = departed.find(({ id }) => id === sharedWalletEntry.expense.id)!;
  expect(remapped.walletId).not.toBe(sharedWalletEntry.expense.walletId);
  expect(remapped.categoryId).not.toBe(sharedWalletEntry.expense.categoryId);
  const departingHistoryWallet = await db.wallet.findUniqueOrThrow({
    where: { id: remapped.walletId },
  });
  expect(departingHistoryWallet.archivedAt).toBeInstanceOf(Date);
  expect(departingHistoryWallet).toMatchObject({
    ledgerId: solo.id,
    initialBalance: 0n,
    historyOnly: true,
  });
  expect(await db.wallet.findUniqueOrThrow({ where: { id: guestWalletId } })).toMatchObject({
    ledgerId: solo.id,
    initialBalance: 9000n,
    archivedAt: null,
  });
  expect(departed.find(({ id }) => id === originalEntries[3]!.id)?.walletId).toBe(guestWalletId);
  const retained = (await entries(host)).find(({ id }) => id === retainedEntry.expense.id)!;
  expect(retained.walletId).not.toBe(guestWalletId);
  const retainedHistoryWallet = await db.wallet.findUniqueOrThrow({
    where: { id: retained.walletId },
  });
  expect(retainedHistoryWallet.archivedAt).toBeInstanceOf(Date);
  expect(retainedHistoryWallet).toMatchObject({
    ledgerId: sharedId,
    initialBalance: 0n,
    historyOnly: true,
  });
  expect(
    await db.transfer.findUniqueOrThrow({
      where: { id: retainedTransfer.json<{ id: string }>().id },
    }),
  ).toMatchObject({
    ledgerId: sharedId,
    fromWalletId: retained.walletId,
    toWalletId: originalEntries[0]!.walletId,
    amount: 200n,
  });
  expect(
    await db.wallet.findUniqueOrThrow({ where: { id: sharedWalletEntry.expense.walletId } }),
  ).toMatchObject({
    ledgerId: sharedId,
  });

  const retry = await app.inject({
    method: 'POST',
    url: `${base}/transactions`,
    headers: { ...headers(third, solo.id), 'idempotency-key': sharedWalletEntry.key },
    payload: sharedWalletEntry.payload,
  });
  if (retry.statusCode === 201)
    expect(retry.json<Entry>()).toMatchObject({ id: remapped.id, walletId: remapped.walletId });
  else expect(retry.statusCode, retry.body).toBe(409);
  const retainedRetry = await app.inject({
    method: 'POST',
    url: `${base}/transactions`,
    headers: { ...headers(host, sharedId), 'idempotency-key': retainedEntry.key },
    payload: retainedEntry.payload,
  });
  expect(retainedRetry.statusCode, retainedRetry.body).toBe(409);
  expect(await db.transaction.count()).toBe(6);

  const nextInvitation = await invite(host, sharedId, third.email);
  const rejoin = await accept(third, nextInvitation.token, solo.id);
  expect(rejoin.statusCode, rejoin.body).toBe(200);
  expect(rejoin.json<Ledger>().id).toBe(sharedId);
  expect((await ledger(host)).members).toHaveLength(4);
  expect(await entries(host)).toHaveLength(6);
});

it('keeps a customized category with the same name when combining defaults', async () => {
  const host = await login('host');
  const guest = await login('guest');
  const hostLedger = await ledger(host);
  const guestLedger = await ledger(guest);
  const category = await db.category.findFirstOrThrow({
    where: { ledgerId: guestLedger.id, type: 'EXPENSE', name: 'Ăn uống' },
  });
  const updated = await app.inject({
    method: 'PATCH',
    url: `${base}/categories/${category.id}`,
    headers: headers(guest, guestLedger.id),
    payload: { icon: 'coffee' },
  });
  expect(updated.statusCode, updated.body).toBe(200);
  const invitation = await invite(host, hostLedger.id, guest.email);
  const joined = await accept(guest, invitation.token);
  expect(joined.statusCode, joined.body).toBe(200);

  const active = await db.category.findMany({
    where: { ledgerId: hostLedger.id, type: 'EXPENSE', archivedAt: null },
  });
  expect(
    active
      .filter(({ name }) => name === 'Ăn uống')
      .map(({ icon }) => icon)
      .sort(),
  ).toEqual(['coffee', 'utensils']);
  expect(active.filter(({ name }) => name === 'Đi lại')).toHaveLength(1);
});

it('lists only the issuer’s pending invitations and rejects revoked or expired links', async () => {
  const host = await login('host');
  const guest = await login('guest');
  const outsider = await login('outsider');
  const hostLedger = await ledger(host);
  const guestLedger = await ledger(guest);
  const invitation = await invite(host, hostLedger.id, guest.email);

  const pending = await app.inject({
    method: 'GET',
    url: `${base}/ledger/invitations`,
    headers: headers(host),
  });
  expect(pending.statusCode, pending.body).toBe(200);
  expect(pending.json()).toMatchObject({
    invitations: [{ id: invitation.id, email: guest.email }],
  });
  expect(pending.body).not.toContain(invitation.token);
  expect(pending.body).not.toContain('tokenHash');

  const revokePath = `${base}/ledger/invitations/${invitation.id}`;
  const denied = await app.inject({
    method: 'DELETE',
    url: revokePath,
    headers: headers(outsider),
  });
  expect(denied.statusCode, denied.body).toBe(404);
  const revoked = await app.inject({
    method: 'DELETE',
    url: revokePath,
    headers: headers(host, hostLedger.id),
  });
  expect(revoked.statusCode, revoked.body).toBe(204);
  expect((await accept(guest, invitation.token)).statusCode).toBe(404);

  const expiring = await invite(host, hostLedger.id, guest.email);
  await db.ledgerInvitation.update({
    where: { id: expiring.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  expect((await accept(guest, expiring.token)).statusCode).toBe(404);
  expect((await ledger(guest)).id).toBe(guestLedger.id);
  expect((await ledger(host)).members).toHaveLength(1);
});

it('only lets the owner remove a member and preserves the removed member’s own history', async () => {
  const host = await login('host');
  const guest = await login('guest');
  const other = await login('other');
  const member = await login('member');
  const hostId = (await ledger(host)).id;
  const guestId = (await ledger(guest)).id;
  const { expense } = await postExpense(guest, guestId, guest, '1500', 'Ghi chú của thành viên');
  const memberInvitation = await invite(host, hostId, member.email);
  expect((await accept(member, memberInvitation.token)).statusCode).toBe(200);
  const alternate = await invite(member, hostId, guest.email);
  const invitation = await invite(host, hostId, guest.email);
  expect((await accept(guest, invitation.token)).statusCode).toBe(200);
  const pending = await invite(guest, hostId, other.email);
  const removeMember = (actor: Member, targetId: string) =>
    app.inject({
      method: 'DELETE',
      url: `${base}/ledger/members/${targetId}`,
      headers: headers(actor, hostId),
    });

  expect((await removeMember(guest, host.id)).statusCode).toBe(403);
  expect((await removeMember(host, host.id)).statusCode).toBe(409);
  expect((await removeMember(host, other.id)).statusCode).toBe(404);
  const removed = await removeMember(host, guest.id);
  expect(removed.statusCode, removed.body).toBe(200);
  expect((await ledger(host)).members.map(({ userId }) => userId)).toEqual([host.id, member.id]);
  expect((await ledger(guest)).id).not.toBe(hostId);
  expect(await entries(host)).toHaveLength(0);
  expect(await entries(guest)).toMatchObject([{ id: expense.id, createdById: guest.id }]);
  expect((await accept(other, pending.token)).statusCode).toBe(404);
  expect((await accept(guest, alternate.token, (await ledger(guest)).id)).statusCode).toBe(404);
});

it('passes ownership to the longest-standing member when the owner leaves', async () => {
  const host = await login('host');
  const next = await login('next');
  const latest = await login('latest');
  const hostId = (await ledger(host)).id;
  for (const member of [next, latest]) {
    const invitation = await invite(host, hostId, member.email);
    expect((await accept(member, invitation.token)).statusCode).toBe(200);
  }
  const departed = await app.inject({
    method: 'POST',
    url: `${base}/ledger/leave`,
    headers: headers(host, hostId),
    payload: {},
  });
  expect(departed.statusCode, departed.body).toBe(200);
  expect((await ledger(next)).members.map(({ userId }) => userId)).toEqual([next.id, latest.id]);
  const removed = await app.inject({
    method: 'DELETE',
    url: `${base}/ledger/members/${latest.id}`,
    headers: headers(next, hostId),
  });
  expect(removed.statusCode, removed.body).toBe(200);
  expect((await ledger(next)).members.map(({ userId }) => userId)).toEqual([next.id]);
});
