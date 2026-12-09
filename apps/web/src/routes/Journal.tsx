import { useState } from 'react';
import { BookOpen, CalendarDays, ChartNoAxesCombined, LoaderCircle } from 'lucide-react';
import { formatVnd } from '@expense-tracker/shared';
import { AsyncState } from '@/components/AsyncState';
import { CalendarMonth } from '@/components/CalendarMonth';
import { MonthTotalsBar } from '@/components/MonthTotalsBar';
import { dateInMonth } from '@/components/calendar-model';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/api';
import { useCalendar } from '@/features/stats/api';
import { useToday } from '@/platform/today';
import { vi } from '@/lib/i18n/vi';

export function Journal() {
  const { data: user } = useMe();
  const today = useToday(user?.timezone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(today);
  const query = useCalendar(month);
  const displayedMonth = query.data?.month ?? month;
  const calendar = query.data?.calendar;
  const selected = calendar?.days.find((day) => day.date === selectedDate);
  const changeMonth = (next: string) => {
    setMonth(next);
    setSelectedDate((date) => dateInMonth(next, date));
  };
  const selectDate = (date: string) => {
    setMonth(date.slice(0, 7));
    setSelectedDate(date);
  };
  return (
    <>
      <section className="journal-greeting">
        <p className="eyebrow">
          <span />
          {vi.smallSteps}
        </p>
        <h2>{vi.journalGreeting}</h2>
        <p>{vi.journalIntro}</p>
      </section>
      <div className="journal-workspace">
        <section className="workspace-panel calendar-panel">
          <div className="panel-heading">
            <CalendarDays aria-hidden="true" size={20} />
            <h2>{vi.yourCalendar}</h2>
          </div>
          <div className="calendar-feedback" aria-live="polite">
            {query.isFetching && (
              <p role="status">
                <LoaderCircle aria-hidden="true" size={14} className="animate-spin" />
                {vi.updatingCalendar(month)}
              </p>
            )}
            {calendar && displayedMonth !== month && (
              <p className="retained-month">{vi.showingCalendar(displayedMonth)}</p>
            )}
            {query.isError && calendar && (
              <div role="alert">
                <p>{vi.calendarLoadErrorFor(month)}</p>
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
          {!calendar ? (
            query.isError ? (
              <AsyncState
                kind="error"
                title={vi.calendarLoadErrorFor(month)}
                onRetry={() => {
                  void query.refetch();
                }}
              />
            ) : (
              <AsyncState kind="loading" title={vi.loadingCalendar} />
            )
          ) : (
            <>
              <CalendarMonth
                month={displayedMonth}
                navigationMonth={month}
                today={today}
                selectedDate={selectedDate}
                days={calendar?.days ?? []}
                onMonthChange={changeMonth}
                onSelectDate={selectDate}
              />
              {calendar && <MonthTotalsBar totals={calendar.totals} month={displayedMonth} />}
              {calendar?.days.length === 0 && (
                <p className="calendar-empty-note">{vi.noActivityInMonth}</p>
              )}
            </>
          )}
        </section>
        <section className="workspace-panel day-panel">
          <div className="panel-heading">
            <BookOpen aria-hidden="true" size={20} />
            <h2>{vi.dailyEntries}</h2>
          </div>
          <div className="selected-day-summary">
            <h3>{vi.selectedDayTitle(selectedDate)}</h3>
            <p>{vi.selectDayGuidance}</p>
            {calendar && displayedMonth === selectedDate.slice(0, 7) && (
              <dl aria-label={vi.selectedDayTotals}>
                <div>
                  <dt>{vi.expense}</dt>
                  <dd className="expense-amount">
                    {BigInt(selected?.expense ?? '0') > 0n ? '−' : ''}
                    {formatVnd(BigInt(selected?.expense ?? '0'))}
                  </dd>
                </div>
                <div>
                  <dt>{vi.income}</dt>
                  <dd className="income-amount">
                    {BigInt(selected?.income ?? '0') > 0n ? '+' : ''}
                    {formatVnd(BigInt(selected?.income ?? '0'))}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </section>
        <section className="workspace-panel overview-panel">
          <div className="panel-heading">
            <ChartNoAxesCombined aria-hidden="true" size={20} />
            <h2>{vi.overview}</h2>
          </div>
          <AsyncState
            kind="empty"
            title={vi.overviewGuidanceTitle}
            description={vi.overviewGuidanceDescription}
          />
        </section>
      </div>
    </>
  );
}
