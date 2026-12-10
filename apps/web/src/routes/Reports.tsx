import { useState } from 'react';
import { ChartPie, ChartNoAxesColumn, LoaderCircle } from 'lucide-react';
import { formatVnd, type CategoryReportQuery } from '@expense-tracker/shared';
import { useCategoryReport, useMonthlyReport } from '@/features/reports/api';
import { useMe } from '@/features/auth/api';
import { useToday } from '@/platform/today';
import { useDesktopViewport } from '@/platform/viewport';
import { CategoryReportChart, MonthlyReportChart } from '@/components/ReportChart';
import { CategoryIcon } from '@/components/category-icons';
import { categoryChartData, parseReportYear } from '@/components/report-model';
import { AsyncState } from '@/components/AsyncState';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';

function Feedback({
  fetching,
  error,
  requested,
  displayed,
  onRetry,
}: {
  fetching: boolean;
  error: boolean;
  requested: string;
  displayed?: string | undefined;
  onRetry: () => void;
}) {
  return (
    <div className="report-feedback" aria-live="polite">
      {fetching && (
        <p role="status">
          <LoaderCircle aria-hidden="true" size={14} className="animate-spin" />
          {vi.loadingReportScope(requested)}
        </p>
      )}
      {displayed && displayed !== requested && (
        <p className="retained-month">{vi.showingReportScope(displayed)}</p>
      )}
      {error && displayed && (
        <div role="alert">
          <p>{vi.reportFailedScope(requested)}</p>
          <Button variant="outline" onClick={onRetry}>
            {vi.retry}
          </Button>
        </div>
      )}
    </div>
  );
}
export function Reports() {
  const me = useMe(),
    today = useToday(me.data?.timezone),
    desktop = useDesktopViewport();
  const [type, setType] = useState<CategoryReportQuery['type']>('EXPENSE'),
    [year, setYear] = useState(() => Number(today.slice(0, 4))),
    [yearDraft, setYearDraft] = useState(() => today.slice(0, 4)),
    [month, setMonth] = useState<number | undefined>(() => Number(today.slice(5, 7))),
    [mode, setMode] = useState<'category' | 'monthly'>('category'),
    [yearError, setYearError] = useState(false);
  const filter = { type, year, ...(month === undefined ? {} : { month }) };
  const category = useCategoryReport(filter),
    monthly = useMonthlyReport(type, year);
  const categoryScope = vi.reportScope(type, year, month),
    monthlyScope = vi.reportScope(type, year);
  const displayedCategory =
      category.data &&
      vi.reportScope(
        category.data.filter.type,
        category.data.filter.year,
        category.data.filter.month,
      ),
    displayedMonthly =
      monthly.data && vi.reportScope(monthly.data.filter.type, monthly.data.filter.year);
  return (
    <div className="reports-page">
      <section className="reports-intro">
        <p className="section-eyebrow">{vi.reports}</p>
        <h2>{vi.reportsIntroduction}</h2>
        <p>{vi.reportsDescription}</p>
      </section>
      <section className="report-filters" aria-label={vi.reportFilters}>
        <div className="report-type-tabs" role="group" aria-label={vi.transactionType}>
          {(['EXPENSE', 'INCOME'] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={type === value}
              onClick={() => setType(value)}
            >
              {value === 'EXPENSE' ? vi.expense : vi.income}
            </button>
          ))}
        </div>
        <form
          className="report-year"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = parseReportYear(yearDraft);
            if (parsed === undefined) {
              setYearError(true);
              return;
            }
            setYearError(false);
            setYear(parsed);
            setYearDraft(String(parsed).padStart(4, '0'));
          }}
        >
          <label htmlFor="report-year">{vi.reportYear}</label>
          <div>
            <input
              id="report-year"
              inputMode="numeric"
              value={yearDraft}
              maxLength={4}
              onChange={(event) => setYearDraft(event.target.value)}
              aria-invalid={yearError}
              aria-describedby={yearError ? 'report-year-error' : undefined}
            />
            <Button type="submit" variant="outline">
              {vi.applyReportYear}
            </Button>
          </div>
          {yearError && (
            <p role="alert" id="report-year-error" className="field-error">
              {vi.invalidReportYear}
            </p>
          )}
        </form>
        <div className="report-month">
          <label htmlFor="report-month">{vi.reportPeriod}</label>
          <select
            id="report-month"
            value={month ?? ''}
            onChange={(event) =>
              setMonth(event.target.value === '' ? undefined : Number(event.target.value))
            }
          >
            <option value="">{vi.reportAllYear}</option>
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index} value={index + 1}>
                {vi.reportMonth(index + 1)}
              </option>
            ))}
          </select>
        </div>
      </section>
      {!desktop && (
        <div className="report-mode-tabs" role="group" aria-label={vi.reportChartMode}>
          <button
            type="button"
            aria-pressed={mode === 'category'}
            onClick={() => setMode('category')}
          >
            <ChartPie aria-hidden="true" size={17} />
            {vi.reportByCategory}
          </button>
          <button
            type="button"
            aria-pressed={mode === 'monthly'}
            onClick={() => setMode('monthly')}
          >
            <ChartNoAxesColumn aria-hidden="true" size={17} />
            {vi.reportByMonth}
          </button>
        </div>
      )}
      <div className="reports-workspace">
        {(desktop || mode === 'category') && (
          <section className="report-panel" aria-label={vi.reportByCategory}>
            <div className="report-panel-heading">
              <h2>{vi.reportByCategory}</h2>
              <p>{displayedCategory ?? categoryScope}</p>
              {category.data && <strong>{formatVnd(BigInt(category.data.report.total))}</strong>}
            </div>
            <Feedback
              fetching={category.isFetching}
              error={category.isError}
              requested={categoryScope}
              displayed={displayedCategory}
              onRetry={() => {
                void category.refetch();
              }}
            />
            {!category.data ? (
              category.isError ? (
                <AsyncState
                  kind="error"
                  title={vi.reportFailedScope(categoryScope)}
                  onRetry={() => {
                    void category.refetch();
                  }}
                />
              ) : (
                <AsyncState kind="loading" title={vi.loadingReport} />
              )
            ) : BigInt(category.data.report.total) === 0n ? (
              <AsyncState
                kind="empty"
                title={vi.emptyReport}
                description={vi.emptyReportDescription}
              />
            ) : (
              <div className="report-content">
                <div className="report-figure">
                  <CategoryReportChart report={category.data.report} />
                  <p>{vi.reportCategoryChartDescription}</p>
                </div>
                <div className="report-table-wrap">
                  <table className="report-table">
                    <caption>{vi.reportCategoryTable(displayedCategory!)}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{vi.category}</th>
                        <th scope="col">{vi.reportAmount}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categoryChartData(category.data.report).map((entry) => (
                        <tr key={entry.category.id}>
                          <th scope="row">
                            <span className="report-category-cell">
                              <CategoryIcon
                                name={entry.category.icon}
                                color={entry.fill}
                                size={18}
                              />
                              <span>
                                {entry.category.name}
                                {entry.category.archivedAt && <small>{vi.archivedSuffix}</small>}
                              </span>
                            </span>
                          </th>
                          <td>{formatVnd(BigInt(entry.amount))}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{vi.reportTotal}</th>
                        <td>{formatVnd(BigInt(category.data.report.total))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
        {(desktop || mode === 'monthly') && (
          <section className="report-panel" aria-label={vi.reportByMonth}>
            <div className="report-panel-heading">
              <h2>{vi.reportByMonth}</h2>
              <p>{displayedMonthly ?? monthlyScope}</p>
              {monthly.data && <strong>{formatVnd(BigInt(monthly.data.report.total))}</strong>}
            </div>
            <Feedback
              fetching={monthly.isFetching}
              error={monthly.isError}
              requested={monthlyScope}
              displayed={displayedMonthly}
              onRetry={() => {
                void monthly.refetch();
              }}
            />
            {!monthly.data ? (
              monthly.isError ? (
                <AsyncState
                  kind="error"
                  title={vi.reportFailedScope(monthlyScope)}
                  onRetry={() => {
                    void monthly.refetch();
                  }}
                />
              ) : (
                <AsyncState kind="loading" title={vi.loadingReport} />
              )
            ) : (
              <div className="report-content">
                <div className="report-figure">
                  {BigInt(monthly.data.report.total) === 0n ? (
                    <AsyncState
                      kind="empty"
                      title={vi.emptyReport}
                      description={vi.emptyReportDescription}
                    />
                  ) : (
                    <MonthlyReportChart
                      report={monthly.data.report}
                      selectedMonth={
                        monthly.data.filter.type === type && monthly.data.filter.year === year
                          ? month
                          : undefined
                      }
                    />
                  )}
                  <p>{vi.reportMonthlyChartDescription(monthly.data.filter.year)}</p>
                </div>
                <div className="report-table-wrap">
                  <table className="report-table">
                    <caption>{vi.reportMonthlyTable(displayedMonthly!)}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{vi.reportMonthLabel}</th>
                        <th scope="col">{vi.reportAmount}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthly.data.report.months.map((entry) => (
                        <tr key={entry.month}>
                          <th scope="row">{vi.reportMonth(entry.month)}</th>
                          <td>{formatVnd(BigInt(entry.amount))}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{vi.reportTotal}</th>
                        <td>{formatVnd(BigInt(monthly.data.report.total))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
