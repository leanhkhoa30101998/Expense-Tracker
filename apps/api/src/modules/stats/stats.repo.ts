import { dateOnlyToUtc, type CalendarResponse } from '@expense-tracker/shared';
import { Prisma, type Category } from '../../generated/prisma/client.js';
import { walletBalances } from '../wallets/wallets.repo.js';

type Reader = Pick<Prisma.TransactionClient, '$queryRaw'>;
export interface MonthRange {
  from: string;
  to: string;
}
export type CategoryTotal = Category & { amount: string };

function calendar(db: Reader, ledgerId: string, range: MonthRange) {
  return db
    .$queryRaw<CalendarResponse[]>(
      Prisma.sql`
    WITH daily AS (
      SELECT "occurredOn", COALESCE(SUM(amount::numeric) FILTER (WHERE type='EXPENSE'),0) AS expense,
        COALESCE(SUM(amount::numeric) FILTER (WHERE type='INCOME'),0) AS income
      FROM "Transaction"
      WHERE "ledgerId"=${ledgerId} AND "deletedAt" IS NULL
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
export function createStatsRepo(db: Prisma.TransactionClient) {
  return {
    calendar(ledgerId: string, range: MonthRange) {
      return calendar(db, ledgerId, range);
    },
    async overview(ledgerId: string, range: MonthRange, previous?: MonthRange) {
      const current = await calendar(db, ledgerId, range);
      const previousTotals = previous
        ? (await calendar(db, ledgerId, previous)).totals
        : { expense: '0', income: '0' };
      const topCategories = await db.$queryRaw<CategoryTotal[]>(Prisma.sql`
          SELECT c.*, SUM(t.amount::numeric)::text AS amount
          FROM "Transaction" t JOIN "Category" c ON c."ledgerId"=t."ledgerId" AND c.id=t."categoryId"
          WHERE t."ledgerId"=${ledgerId} AND t."deletedAt" IS NULL AND t.type='EXPENSE'
            AND t."occurredOn">=${dateOnlyToUtc(range.from)} AND t."occurredOn"<=${dateOnlyToUtc(range.to)}
          GROUP BY c.id ORDER BY SUM(t.amount::numeric) DESC,c.id ASC LIMIT 5
        `);
      return {
        totals: current.totals,
        previousTotals,
        topCategories,
        wallets: await walletBalances(db, ledgerId),
      };
    },
  };
}
export type StatsRepo = ReturnType<typeof createStatsRepo>;
