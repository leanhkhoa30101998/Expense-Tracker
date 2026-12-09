import { dateOnlyToUtc, type MonthlyReportResponse } from '@expense-tracker/shared';
import { Prisma, type Category } from '../../generated/prisma/client.js';
import type { Database } from '../../plugins/prisma.js';

export type CategoryReportRow = Category & { amount: string; total: string };
export function createReportsRepo(db: Database) {
  return {
    byCategory(ownerId: string, type: Category['type'], range: { from: string; to: string }) {
      return db.$queryRaw<CategoryReportRow[]>(Prisma.sql`
        SELECT c.*, SUM(t.amount::numeric)::text AS amount,
          SUM(SUM(t.amount::numeric)) OVER ()::text AS total
        FROM "Transaction" t JOIN "Category" c ON c."ownerId"=t."ownerId" AND c.id=t."categoryId"
        WHERE t."ownerId"=${ownerId} AND t.type=${type}::"TxType" AND t."deletedAt" IS NULL
          AND t."occurredOn">=${dateOnlyToUtc(range.from)} AND t."occurredOn"<=${dateOnlyToUtc(range.to)}
        GROUP BY c.id ORDER BY SUM(t.amount::numeric) DESC,c.id ASC
      `);
    },
    monthly(ownerId: string, type: Category['type'], range: { from: string; to: string }) {
      return db
        .$queryRaw<MonthlyReportResponse[]>(
          Prisma.sql`
        WITH monthly AS (
          SELECT EXTRACT(MONTH FROM "occurredOn")::int AS month,SUM(amount::numeric) AS amount
          FROM "Transaction"
          WHERE "ownerId"=${ownerId} AND type=${type}::"TxType" AND "deletedAt" IS NULL
            AND "occurredOn">=${dateOnlyToUtc(range.from)} AND "occurredOn"<=${dateOnlyToUtc(range.to)}
          GROUP BY EXTRACT(MONTH FROM "occurredOn")
        ), filled AS (
          SELECT m.month, COALESCE(t.amount,0) AS amount FROM generate_series(1,12) AS m(month)
          LEFT JOIN monthly t ON t.month=m.month
        )
        SELECT jsonb_agg(jsonb_build_object('month',month,'amount',amount::text) ORDER BY month) AS months,
          SUM(amount)::text AS total FROM filled
      `,
        )
        .then((rows) => rows[0]!);
    },
  };
}
export type ReportsRepo = ReturnType<typeof createReportsRepo>;
