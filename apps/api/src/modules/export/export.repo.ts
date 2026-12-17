import type { ExportTransactionsQuery } from '@expense-tracker/shared';
import type { Prisma } from '../../generated/prisma/client.js';

interface ExportRow {
  date: string;
  type: 'INCOME' | 'EXPENSE';
  amount: bigint;
  wallet: string;
  category: string;
  note: string | null;
  author: string | null;
}

export function createExportRepo(db: Prisma.TransactionClient) {
  return {
    list(ledgerId: string, { from, to }: ExportTransactionsQuery, limit: number) {
      return db.$queryRaw<ExportRow[]>`
        SELECT to_char(t."occurredOn", 'YYYY-MM-DD') AS date,
          t.type, t.amount, w.name AS wallet, c.name AS category, t.note, u.name AS author
        FROM "Transaction" t
        JOIN "Wallet" w ON w."ledgerId" = t."ledgerId" AND w.id = t."walletId"
        JOIN "Category" c ON c."ledgerId" = t."ledgerId" AND c.id = t."categoryId" AND c.type = t.type
        LEFT JOIN "User" u ON u.id = t."createdById"
        WHERE t."ledgerId" = ${ledgerId}
          AND t."deletedAt" IS NULL
          AND t."occurredOn" BETWEEN ${from}::date AND ${to}::date
        ORDER BY t."occurredOn", t.id
        LIMIT ${limit}
      `;
    },
  };
}
export type ExportRepo = ReturnType<typeof createExportRepo>;
