import { formatVnd, type CalendarResponse } from '@expense-tracker/shared';
import { vi } from '@/lib/i18n/vi';

export function MonthTotalsBar({
  totals,
  month,
}: {
  totals: CalendarResponse['totals'];
  month: string;
}) {
  return (
    <section className="month-totals" aria-label={vi.totalsForMonth(month)}>
      <div>
        <span>{vi.totalExpense}</span>
        <strong className="expense-amount">
          {BigInt(totals.expense) > 0n ? '−' : ''}
          {formatVnd(BigInt(totals.expense))}
        </strong>
      </div>
      <div>
        <span>{vi.totalIncome}</span>
        <strong className="income-amount">
          {BigInt(totals.income) > 0n ? '+' : ''}
          {formatVnd(BigInt(totals.income))}
        </strong>
      </div>
    </section>
  );
}
