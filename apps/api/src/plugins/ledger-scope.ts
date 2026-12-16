import type { FastifyRequest } from 'fastify';

import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from './auth.js';
import type { Database } from './prisma.js';

export type ScopedService<Service> = {
  db: Database;
  build: (tx: Prisma.TransactionClient) => Service;
};

/** Membership changes must take exclusive locks in lexical ledger ID order. */
export async function lockLedger(
  tx: Prisma.TransactionClient,
  ledgerId: string,
  exclusive = false,
) {
  if (exclusive) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('ledger:' || ${ledgerId}, 0))`;
  } else {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended('ledger:' || ${ledgerId}, 0))`;
  }
}

function scopeChanged() {
  return new AppError('LEDGER_SCOPE_CHANGED', 409, 'Sổ đang dùng đã thay đổi. Vui lòng tải lại.');
}

export function scopedService<Service>({ db, build }: ScopedService<Service>) {
  return async <Result>(
    request: FastifyRequest,
    action: (service: Service, ledgerId: string, actorId: string) => Promise<Result>,
    isolationLevel?: Prisma.TransactionIsolationLevel,
  ) => {
    const actorId = requireAuth(request).userId;
    return db
      .$transaction(
        async (tx) => {
          const membership = await tx.membership.findFirst({
            where: { userId: actorId, leftAt: null },
          });
          if (!membership) throw scopeChanged();
          const expectedLedger = request.headers['x-ledger-id'];
          if (expectedLedger !== undefined && expectedLedger !== membership.ledgerId) {
            throw scopeChanged();
          }
          await lockLedger(tx, membership.ledgerId);
          const [active] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "Membership"
            WHERE id = ${membership.id} AND "ledgerId" = ${membership.ledgerId} AND "leftAt" IS NULL
            FOR SHARE
          `;
          if (!active) throw scopeChanged();
          if (
            expectedLedger === undefined &&
            request.method !== 'GET' &&
            request.method !== 'HEAD'
          ) {
            const ledger = await tx.ledger.findUniqueOrThrow({
              where: { id: membership.ledgerId },
              select: { requiresWriteScope: true },
            });
            if (ledger.requiresWriteScope) throw scopeChanged();
          }
          return action(build(tx), membership.ledgerId, actorId);
        },
        isolationLevel ? { isolationLevel } : undefined,
      )
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' || (error.code === 'P2010' && error.meta?.code === '40001'))
        ) {
          throw scopeChanged();
        }
        throw error;
      });
  };
}
