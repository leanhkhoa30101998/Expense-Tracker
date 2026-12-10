import { ChartNoAxesCombined, LoaderCircle } from 'lucide-react';
import { formatVnd } from '@expense-tracker/shared';
import { useOverview } from '@/features/stats/api';
import { useDesktopViewport } from '@/platform/viewport';
import { CategoryIcon } from './category-icons';
import { AsyncState } from './AsyncState';
import { Button } from './ui/button';
import { vi } from '@/lib/i18n/vi';

export function previousOverviewMonth(month: string) {
  if (month === '0001-01') return undefined;
  const year = Number(month.slice(0, 4)),
    value = Number(month.slice(5, 7));
  return value === 1
    ? `${String(year - 1).padStart(4, '0')}-12`
    : `${String(year).padStart(4, '0')}-${String(value - 1).padStart(2, '0')}`;
}
function OverviewContent({ month }: { month: string }) {
  const query = useOverview(month),
    snapshot = query.data,
    data = snapshot?.overview;
  const shown = snapshot?.month ?? month,
    previous = previousOverviewMonth(shown),
    retained = shown !== month;
  return (
    <section className="workspace-panel overview-panel" aria-label={vi.overview}>
      <div className="panel-heading">
        <ChartNoAxesCombined aria-hidden="true" size={20} />
        <h2>{vi.overview}</h2>
      </div>
      <div className="overview-feedback" aria-live="polite">
        {query.isFetching && (
          <p role="status">
            <LoaderCircle aria-hidden="true" size={14} className="animate-spin" />
            {vi.overviewLoadingMonth(month)}
          </p>
        )}
        {retained && <p className="retained-month">{vi.overviewShowingMonth(shown)}</p>}
        {query.isError && data && (
          <div role="alert">
            <p>{vi.overviewErrorMonth(month)}</p>
            <Button
              variant="outline"
              onClick={() => {
                void query.refetch();
              }}
            >
              {vi.retry}
            </Button>
          </div>
        )}
      </div>
      {!data ? (
        query.isError ? (
          <AsyncState
            kind="error"
            title={vi.overviewErrorMonth(month)}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : (
          <AsyncState kind="loading" title={vi.overviewLoading} />
        )
      ) : (
        <>
          <section className="overview-month-summary" aria-label={vi.overviewMonthScope(shown)}>
            <h3>{vi.monthTitle(shown)}</h3>
            <div className="overview-totals">
              {(['expense', 'income'] as const).map((kind) => (
                <div key={kind}>
                  <p>{kind === 'expense' ? vi.expense : vi.income}</p>
                  <strong className={kind === 'expense' ? 'expense-amount' : 'income-amount'}>
                    {formatVnd(BigInt(data.totals[kind]))}
                  </strong>
                  <p className="overview-previous">
                    {previous ? vi.overviewPreviousMonth(previous) : vi.overviewBeforeFirstMonth}
                    <span>{formatVnd(BigInt(data.previousTotals[kind]))}</span>
                  </p>
                </div>
              ))}
            </div>
          </section>
          <section className="overview-categories" aria-label={vi.overviewTopCategories}>
            <h3>{vi.overviewTopCategories}</h3>
            {data.topCategories.length === 0 ? (
              <p className="overview-empty">{vi.overviewNoExpenses}</p>
            ) : (
              <ol>
                {data.topCategories.map((entry) => (
                  <li key={entry.category.id}>
                    <span className="overview-category-name">
                      <CategoryIcon
                        name={entry.category.icon}
                        color={entry.category.color}
                        size={17}
                      />
                      <span>
                        {entry.category.name}
                        {entry.category.archivedAt && <small>{vi.archivedSuffix}</small>}
                      </span>
                    </span>
                    <strong>{formatVnd(BigInt(entry.amount))}</strong>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="overview-wallets" aria-label={vi.overviewCurrentWallets}>
            <h3>{vi.overviewCurrentWallets}</h3>
            <p className="overview-wallet-scope">{vi.overviewWalletScope}</p>
            {(retained || query.isError) && (
              <p className="overview-wallet-scope">{vi.overviewWalletRetained}</p>
            )}
            <strong
              className={`overview-wallet-total${BigInt(data.total) < 0n ? ' negative-balance' : ''}`}
            >
              {formatVnd(BigInt(data.total))}
            </strong>
            {data.wallets.length === 0 ? (
              <p className="overview-empty">{vi.overviewNoWallets}</p>
            ) : (
              <ul>
                {data.wallets.map((wallet) => (
                  <li key={wallet.id}>
                    <span>{wallet.name}</span>
                    <strong className={BigInt(wallet.balance) < 0n ? 'negative-balance' : ''}>
                      {formatVnd(BigInt(wallet.balance))}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}
/** The hook is inside the desktop-only child: small screens never fetch overview data. */
export function OverviewPanel({ month }: { month: string }) {
  return useDesktopViewport() ? <OverviewContent month={month} /> : null;
}
