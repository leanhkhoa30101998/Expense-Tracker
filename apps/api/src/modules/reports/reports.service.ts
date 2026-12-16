import {
  monthBounds,
  type CategoryReportQuery,
  type CategoryReportResponse,
  type MonthlyReportQuery,
} from '@expense-tracker/shared';
import type { ReportsRepo } from './reports.repo.js';

function range(year: number, month?: number) {
  const y = String(year).padStart(4, '0');
  return month === undefined
    ? { from: `${y}-01-01`, to: `${y}-12-31` }
    : monthBounds(`${y}-${String(month).padStart(2, '0')}`);
}
export function createReportsService(repo: ReportsRepo) {
  return {
    async byCategory(
      ledgerId: string,
      query: CategoryReportQuery,
    ): Promise<CategoryReportResponse> {
      const rows = await repo.byCategory(ledgerId, query.type, range(query.year, query.month));
      return {
        categories: rows.map((c) => ({
          amount: c.amount,
          category: {
            id: c.id,
            type: c.type,
            name: c.name,
            icon: c.icon,
            color: c.color,
            sortOrder: c.sortOrder,
            archivedAt: c.archivedAt?.toISOString() ?? null,
          },
        })),
        total: rows[0]?.total ?? '0',
      };
    },
    monthly(ledgerId: string, query: MonthlyReportQuery) {
      return repo.monthly(ledgerId, query.type, range(query.year));
    },
  };
}
export type ReportsService = ReturnType<typeof createReportsService>;
