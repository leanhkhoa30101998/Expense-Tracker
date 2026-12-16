import { monthBounds, type OverviewResponse } from '@expense-tracker/shared';
import { walletDto } from '../wallets/wallets.service.js';
import type { StatsRepo } from './stats.repo.js';

function previousMonth(month: string) {
  const year = Number(month.slice(0, 4)),
    current = Number(month.slice(5, 7));
  if (year === 1 && current === 1) return undefined;
  return `${String(current === 1 ? year - 1 : year).padStart(4, '0')}-${String(current === 1 ? 12 : current - 1).padStart(2, '0')}`;
}
export function createStatsService(repo: StatsRepo) {
  return {
    calendar(ledgerId: string, month: string) {
      return repo.calendar(ledgerId, monthBounds(month));
    },
    async overview(ledgerId: string, month: string): Promise<OverviewResponse> {
      const previous = previousMonth(month);
      const result = await repo.overview(
        ledgerId,
        monthBounds(month),
        previous === undefined ? undefined : monthBounds(previous),
      );
      return {
        totals: result.totals,
        previousTotals: result.previousTotals,
        topCategories: result.topCategories.map((c) => ({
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
        wallets: result.wallets.map(walletDto),
        total: result.wallets[0]?.total ?? '0',
      };
    },
  };
}
export type StatsService = ReturnType<typeof createStatsService>;
