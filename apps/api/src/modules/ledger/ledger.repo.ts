import type { Ledger } from '@expense-tracker/shared';

import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { lockLedger } from '../../plugins/ledger-scope.js';
import type { Database } from '../../plugins/prisma.js';

function scopeChanged() {
  return new AppError('LEDGER_SCOPE_CHANGED', 409, 'Sổ đang dùng đã thay đổi. Vui lòng tải lại.');
}

export async function activeMembership(tx: Prisma.TransactionClient, userId: string) {
  const membership = await tx.membership.findFirst({ where: { userId, leftAt: null } });
  if (!membership) throw scopeChanged();
  return membership;
}

export async function ledgerDto(
  tx: Prisma.TransactionClient,
  ledgerId: string,
  viewerId: string,
): Promise<Ledger> {
  const ledger = await tx.ledger.findUniqueOrThrow({
    where: { id: ledgerId },
    select: {
      id: true,
      requiresWriteScope: true,
      memberships: {
        where: { leftAt: null },
        orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
        select: { userId: true, joinedAt: true, user: { select: { name: true } } },
      },
    },
  });
  return {
    id: ledger.id,
    viewerId,
    requiresWriteScope: ledger.requiresWriteScope,
    members: ledger.memberships.map(({ userId, joinedAt, user }) => ({
      userId,
      joinedAt: joinedAt.toISOString(),
      name: user.name,
    })),
  };
}

export async function lockMembership(
  tx: Prisma.TransactionClient,
  userId: string,
  exclusive: boolean,
) {
  const before = await activeMembership(tx, userId);
  await lockLedger(tx, before.ledgerId, exclusive);
  const after = await activeMembership(tx, userId);
  if (before.id !== after.id || before.ledgerId !== after.ledgerId) throw scopeChanged();
  return after;
}

async function deferFinancialReferences(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`
    SET CONSTRAINTS "Transaction_ledgerId_walletId_fkey", "Transaction_ledgerId_categoryId_type_fkey",
      "Transfer_ledgerId_fromWalletId_fkey", "Transfer_ledgerId_toWalletId_fkey" DEFERRED
  `;
}

export async function mergeLedgers(tx: Prisma.TransactionClient, source: string, target: string) {
  await deferFinancialReferences(tx);
  await tx.wallet.updateMany({ where: { ledgerId: source }, data: { ledgerId: target } });
  await tx.category.updateMany({ where: { ledgerId: source }, data: { ledgerId: target } });
  await tx.$executeRaw`UPDATE "Transaction" SET "ledgerId" = ${target} WHERE "ledgerId" = ${source}`;
  await tx.$executeRaw`UPDATE "Transfer" SET "ledgerId" = ${target} WHERE "ledgerId" = ${source}`;
  await tx.idempotencyRecord.updateMany({
    where: { ledgerId: source },
    data: { ledgerId: target },
  });
  await tx.$executeRaw`SELECT reconcile_default_categories(${target})`;
}

export async function splitLedger(
  tx: Prisma.TransactionClient,
  source: string,
  target: string,
  actorId: string,
  now: Date,
) {
  const author = { ledgerId: source, createdById: actorId };
  const [transactions, transfers] = await Promise.all([
    tx.transaction.findMany({
      where: author,
      distinct: ['walletId', 'categoryId'],
      select: { walletId: true, categoryId: true },
    }),
    tx.transfer.findMany({
      where: author,
      distinct: ['fromWalletId', 'toWalletId'],
      select: { fromWalletId: true, toWalletId: true },
    }),
  ]);
  const walletIds = [
    ...new Set([
      ...transactions.map((entry) => entry.walletId),
      ...transfers.flatMap((entry) => [entry.fromWalletId, entry.toWalletId]),
    ]),
  ];
  const categoryIds = [...new Set(transactions.map((entry) => entry.categoryId))];
  const [wallets, categories] = await Promise.all([
    tx.wallet.findMany({
      where: {
        ledgerId: source,
        OR: [{ ownerId: actorId, historyOnly: false }, { id: { in: walletIds } }],
      },
      select: {
        id: true,
        copiedFromId: true,
        ownerId: true,
        historyOnly: true,
        name: true,
        currency: true,
        color: true,
        icon: true,
        sortOrder: true,
        archivedAt: true,
        createdAt: true,
      },
    }),
    tx.category.findMany({
      where: {
        ledgerId: source,
        OR: [
          { ownerId: actorId, copiedFromId: null, defaultKey: null },
          { defaultKey: { not: null }, archivedAt: null },
          { id: { in: categoryIds } },
        ],
      },
      select: {
        id: true,
        copiedFromId: true,
        defaultKey: true,
        name: true,
        type: true,
        color: true,
        icon: true,
        sortOrder: true,
        archivedAt: true,
      },
    }),
  ]);
  const walletCopies = new Map<string, string>();
  const sourceCopies = new Map<string, string>();
  const categoryCopies = new Map<string, string>();
  const ownedWalletIds = wallets
    .filter((wallet) => wallet.ownerId === actorId && !wallet.historyOnly)
    .map(({ id }) => id);
  const retainedReferences = await tx.$queryRaw<{ id: string }[]>`
    SELECT "walletId" AS id FROM "Transaction"
      WHERE "ledgerId" = ${source} AND "createdById" IS DISTINCT FROM ${actorId}
        AND "walletId" = ANY(${ownedWalletIds}::text[])
    UNION
    SELECT "fromWalletId" AS id FROM "Transfer"
      WHERE "ledgerId" = ${source} AND "createdById" IS DISTINCT FROM ${actorId}
        AND "fromWalletId" = ANY(${ownedWalletIds}::text[])
    UNION
    SELECT "toWalletId" AS id FROM "Transfer"
      WHERE "ledgerId" = ${source} AND "createdById" IS DISTINCT FROM ${actorId}
        AND "toWalletId" = ANY(${ownedWalletIds}::text[])
  `;
  const retainedWalletIds = new Set(retainedReferences.map(({ id }) => id));
  for (const { id, copiedFromId, ownerId, historyOnly, archivedAt, ...config } of wallets) {
    const moving = ownerId === actorId && !historyOnly;
    if (moving) walletCopies.set(id, id);
    if (moving && !retainedWalletIds.has(id)) continue;
    const copy = await tx.wallet.create({
      data: {
        ...config,
        ownerId: moving ? ownerId : actorId,
        ledgerId: moving ? source : target,
        archivedAt: archivedAt ?? now,
        historyOnly: true,
        initialBalance: 0n,
        copiedFromId: copiedFromId ?? id,
      },
      select: { id: true },
    });
    (moving ? sourceCopies : walletCopies).set(id, copy.id);
  }
  for (const { id, copiedFromId, ...config } of categories) {
    const copy = await tx.category.create({
      data: { ...config, ownerId: actorId, ledgerId: target, copiedFromId: copiedFromId ?? id },
      select: { id: true },
    });
    categoryCopies.set(id, copy.id);
  }
  const walletMap = JSON.stringify(Object.fromEntries(walletCopies));
  const categoryMap = JSON.stringify(Object.fromEntries(categoryCopies));
  await deferFinancialReferences(tx);
  if (sourceCopies.size) {
    const retainedMap = JSON.stringify(Object.fromEntries(sourceCopies));
    const ids = [...sourceCopies.keys()];
    await tx.$executeRaw`
      UPDATE "Transaction" SET "walletId" = ${retainedMap}::jsonb ->> "walletId"
      WHERE "ledgerId" = ${source} AND "createdById" IS DISTINCT FROM ${actorId}
        AND "walletId" = ANY(${ids}::text[])
    `;
    await tx.$executeRaw`
      UPDATE "Transfer" SET
        "fromWalletId" = COALESCE(${retainedMap}::jsonb ->> "fromWalletId", "fromWalletId"),
        "toWalletId" = COALESCE(${retainedMap}::jsonb ->> "toWalletId", "toWalletId")
      WHERE "ledgerId" = ${source} AND "createdById" IS DISTINCT FROM ${actorId}
        AND ("fromWalletId" = ANY(${ids}::text[]) OR "toWalletId" = ANY(${ids}::text[]))
    `;
  }
  if (ownedWalletIds.length) {
    await tx.$executeRaw`
      UPDATE "IdempotencyRecord" SET "replayBlockedAt" = ${now}
      WHERE "ledgerId" = ${source} AND "ownerId" <> ${actorId}
        AND ("responseBody" ->> 'walletId' = ANY(${ownedWalletIds}::text[])
          OR "responseBody" ->> 'fromWalletId' = ANY(${ownedWalletIds}::text[])
          OR "responseBody" ->> 'toWalletId' = ANY(${ownedWalletIds}::text[]))
    `;
    await tx.wallet.updateMany({
      where: { ledgerId: source, id: { in: ownedWalletIds } },
      data: { ledgerId: target },
    });
  }
  await tx.$executeRaw`
    UPDATE "Transaction" SET "ledgerId" = ${target},
      "walletId" = ${walletMap}::jsonb ->> "walletId",
      "categoryId" = ${categoryMap}::jsonb ->> "categoryId"
    WHERE "ledgerId" = ${source} AND "createdById" = ${actorId}
  `;
  await tx.$executeRaw`
    UPDATE "Transfer" SET "ledgerId" = ${target},
      "fromWalletId" = ${walletMap}::jsonb ->> "fromWalletId",
      "toWalletId" = ${walletMap}::jsonb ->> "toWalletId"
    WHERE "ledgerId" = ${source} AND "createdById" = ${actorId}
  `;
  await tx.idempotencyRecord.updateMany({
    where: { ledgerId: source, ownerId: actorId },
    data: { ledgerId: target, replayBlockedAt: now },
  });
}

export const createLedgerRepo = (db: Database) => ({
  transaction<Result>(fn: (tx: Prisma.TransactionClient) => Promise<Result>) {
    return db.$transaction(fn);
  },
});
export type LedgerRepo = ReturnType<typeof createLedgerRepo>;

export function findInvitations(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationFindManyArgs,
) {
  return tx.ledgerInvitation.findMany(args);
}

export function findInvitation(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationFindFirstArgs,
) {
  return tx.ledgerInvitation.findFirst(args);
}

export function findInvitationByToken(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationFindUniqueArgs,
) {
  return tx.ledgerInvitation.findUnique(args);
}

export function loadInvitation(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationFindUniqueOrThrowArgs,
) {
  return tx.ledgerInvitation.findUniqueOrThrow({ ...args, include: { issuer: true } });
}

export function createInvitation(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationCreateArgs,
) {
  return tx.ledgerInvitation.create(args);
}

export function updateInvitations(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationUpdateManyArgs,
) {
  return tx.ledgerInvitation.updateMany(args);
}

export function updateInvitation(
  tx: Prisma.TransactionClient,
  args: Prisma.LedgerInvitationUpdateArgs,
) {
  return tx.ledgerInvitation.update(args);
}

export function findInvitedUser(tx: Prisma.TransactionClient, args: Prisma.UserFindFirstArgs) {
  return tx.user.findFirst(args);
}

export function loadInvitedUser(
  tx: Prisma.TransactionClient,
  args: Prisma.UserFindUniqueOrThrowArgs,
) {
  return tx.user.findUniqueOrThrow(args);
}

export function updateMembership(tx: Prisma.TransactionClient, args: Prisma.MembershipUpdateArgs) {
  return tx.membership.update(args);
}

export function createMembership(tx: Prisma.TransactionClient, args: Prisma.MembershipCreateArgs) {
  return tx.membership.create(args);
}

export function updateLedger(tx: Prisma.TransactionClient, args: Prisma.LedgerUpdateArgs) {
  return tx.ledger.update(args);
}

export function createLedger(tx: Prisma.TransactionClient, args: Prisma.LedgerCreateArgs) {
  return tx.ledger.create(args);
}
