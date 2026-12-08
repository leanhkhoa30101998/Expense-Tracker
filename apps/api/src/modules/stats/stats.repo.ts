import { dateOnlyToUtc, type CalendarResponse } from '@expense-tracker/shared';
import { Prisma, type Category } from '../../generated/prisma/client.js';
import type { Database } from '../../plugins/prisma.js';
import { walletBalances } from '../wallets/wallets.repo.js';

type Reader = Pick<Database, '$queryRaw'>;
export interface MonthRange {
  from: string;
  to: string;
}
export type CategoryTotal = Category & { amount: string };

function calendar(db: Reader, ownerId: string, range: MonthRange) {
  return db
    .$queryRaw<CalendarResponse[]>(
      Prisma.sql`
    WITH daily AS (
      SELECT "occurredOn", COALESCE(SUM(amount::numeric) FILTER (WHERE type='EXPENSE'),0) AS expense,
        COALESCE(SUM(amount::numeric) FILTER (WHERE type='INCOME'),0) AS income
      FROM "Transaction"
      WHERE "ownerId"=${ownerId} AND "deletedAt" IS NULL
        AND "occurredOn">=${dateOnlyToUtc(range.from)} AND "occurredOn"<=${dateOnlyToUtc(range.to)}
      GROUP BY "occurredOn"
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('date',to_char("occurredOn",'YYYY-MM-DD'),
      'expense',expense::text,'income',income::text) ORDER BY "occurredOn"),'[]'::jsonb) AS days,
      jsonb_build_object('expense',COALESCE(SUM(expense),0)::text,
        'income',COALESCE(SUM(income),0)::text) AS totals
    FROM daily
  `,
    )
    .then((rows) => rows[0]!);
}
export function createStatsRepo(db: Database) {
  return {
    calendar(ownerId: string, range: MonthRange) {
      return calendar(db, ownerId, range);
    },
    overview(ownerId: string, range: MonthRange, previous?: MonthRange) {
      return db.$transaction(
        async (tx) => {
          const current = await calendar(tx, ownerId, range);
          const previousTotals = previous
            ? (await calendar(tx, ownerId, previous)).totals
            : { expense: '0', income: '0' };
          const topCategories = await tx.$queryRaw<CategoryTotal[]>(Prisma.sql`
          SELECT c.*, SUM(t.amount::numeric)::text AS amount
          FROM "Transaction" t JOIN "Category" c ON c."ownerId"=t."ownerId" AND c.id=t."categoryId"
          WHERE t."ownerId"=${ownerId} AND t."deletedAt" IS NULL AND t.type='EXPENSE'
            AND t."occurredOn">=${dateOnlyToUtc(range.from)} AND t."occurredOn"<=${dateOnlyToUtc(range.to)}
          GROUP BY c.id ORDER BY SUM(t.amount::numeric) DESC,c.id ASC LIMIT 5
        `);
          return {
            totals: current.totals,
            previousTotals,
            topCategories,
            wallets: await walletBalances(tx, ownerId),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    },
  };
}
export type StatsRepo = ReturnType<typeof createStatsRepo>;
