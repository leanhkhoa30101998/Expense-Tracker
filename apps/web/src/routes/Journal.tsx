import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BookOpen, CalendarDays, LoaderCircle, Search } from 'lucide-react';
import { OverviewPanel } from '@/components/OverviewPanel';
import { DayTransactions } from '@/components/DayTransactions';
import { AsyncState } from '@/components/AsyncState';
import { CalendarMonth } from '@/components/CalendarMonth';
import { MonthTotalsBar } from '@/components/MonthTotalsBar';
import { dateInMonth } from '@/components/calendar-model';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/api';
import { useCalendar } from '@/features/stats/api';
import { useToday } from '@/platform/today';
import { useLedgerContext } from '@/features/ledger/context';
import { ledgerVi, searchVi, vi } from '@/lib/i18n/vi';

export function Journal() {
  const { data: user } = useMe();
  const activeLedger = useLedgerContext()?.ledger;
  const [author, setAuthor] = useState('');
  const authorFilter = activeLedger?.members.some((member) => member.userId === author)
    ? author
    : '';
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
            <Button asChild variant="ghost" className="ml-auto min-h-11">
              <Link to="/search">
                <Search aria-hidden="true" size={18} />
                {searchVi.open}
              </Link>
            </Button>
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
          {activeLedger && activeLedger.members.length > 1 && (
            <label className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-2 text-sm">
              <span className="font-medium text-muted-foreground">{ledgerVi.filter}</span>
              <select
                className="min-h-11 min-w-28 max-w-full rounded-lg border border-border bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                value={authorFilter}
                onChange={(event) => setAuthor(event.target.value)}
              >
                <option value="">{ledgerVi.all}</option>
                {activeLedger.members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.userId === activeLedger.viewerId ? ledgerVi.me : member.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DayTransactions
            key={authorFilter}
            {...(authorFilter ? { createdById: authorFilter } : {})}
            date={selectedDate}
            {...(!authorFilter && calendar && displayedMonth === selectedDate.slice(0, 7)
              ? { totals: { expense: selected?.expense ?? '0', income: selected?.income ?? '0' } }
              : {})}
          />
        </section>
        <OverviewPanel month={month} />
      </div>
    </>
  );
}
