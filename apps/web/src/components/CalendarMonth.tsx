import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import { formatVnd, formatVndShort, type CalendarResponse } from '@expense-tracker/shared';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';
import { monthCells, shiftDate, shiftMonth } from './calendar-model';

interface Props {
  month: string;
  navigationMonth?: string;
  today: string;
  selectedDate: string;
  days: CalendarResponse['days'];
  onMonthChange: (month: string) => void;
  onSelectDate: (date: string) => void;
}
export function CalendarMonth({
  month,
  navigationMonth = month,
  today,
  selectedDate,
  days,
  onMonthChange,
  onSelectDate,
}: Props) {
  const headingId = useId();
  const dates = monthCells(month);
  const sums = new Map(days.map((day) => [day.date, day]));
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const focusAfterMonth = useRef<string | null>(null);
  const [focusDate, setFocusDate] = useState(
    selectedDate.slice(0, 7) === month ? selectedDate : `${month}-01`,
  );
  const currentFocus =
    focusDate.slice(0, 7) === month
      ? focusDate
      : selectedDate.slice(0, 7) === month
        ? selectedDate
        : `${month}-01`;
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => {
    const date = focusAfterMonth.current;
    if (date?.slice(0, 7) === month) {
      buttons.current.get(date)?.focus();
      focusAfterMonth.current = null;
    }
  }, [month]);
  function navigate(delta: number) {
    const next = shiftMonth(navigationMonth, delta);
    if (next) onMonthChange(next);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const delta =
      event.key === 'ArrowLeft'
        ? -1
        : event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowUp'
            ? -7
            : event.key === 'ArrowDown'
              ? 7
              : undefined;
    let target: string | undefined;
    if (delta !== undefined) target = shiftDate(date, delta);
    else if (event.key === 'Home')
      target =
        dates
          .slice(
            Math.floor(dates.indexOf(date) / 7) * 7,
            Math.floor(dates.indexOf(date) / 7) * 7 + 7,
          )
          .find((value) => value !== null) ?? undefined;
    else if (event.key === 'End')
      target =
        dates
          .slice(
            Math.floor(dates.indexOf(date) / 7) * 7,
            Math.floor(dates.indexOf(date) / 7) * 7 + 7,
          )
          .reverse()
          .find((value) => value !== null) ?? undefined;
    else return;
    event.preventDefault();
    if (!target) return;
    setFocusDate(target);
    onSelectDate(target);
    if (target.slice(0, 7) !== month) {
      focusAfterMonth.current = target;
      onMonthChange(target.slice(0, 7));
    } else buttons.current.get(target)?.focus();
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    pointer.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = pointer.current;
    pointer.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x,
      dy = event.clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      suppressClick.current = true;
      navigate(dx < 0 ? 1 : -1);
    }
  }
  return (
    <div className="calendar-month">
      <div className="calendar-toolbar">
        <div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={vi.previousYear}
            disabled={!shiftMonth(navigationMonth, -12)}
            onClick={() => navigate(-12)}
          >
            <ChevronsLeft aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={vi.previousMonth}
            disabled={!shiftMonth(navigationMonth, -1)}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        </div>
        <h3 id={headingId}>{vi.monthTitle(month)}</h3>
        <div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={vi.nextMonth}
            disabled={!shiftMonth(navigationMonth, 1)}
            onClick={() => navigate(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={vi.nextYear}
            disabled={!shiftMonth(navigationMonth, 12)}
            onClick={() => navigate(12)}
          >
            <ChevronsRight aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div
        className="calendar-grid"
        role="grid"
        aria-labelledby={headingId}
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          pointer.current = null;
        }}
        onClickCapture={(event) => {
          if (suppressClick.current && event.detail > 0) {
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <div role="row" className="calendar-weekdays">
          {vi.weekdays.map((weekday, index) => (
            <span role="columnheader" className={index >= 5 ? 'weekend' : ''} key={weekday}>
              {weekday}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_row, row) => (
          <div role="row" className="calendar-week" key={row}>
            {dates.slice(row * 7, row * 7 + 7).map((date, column) => (
              <div
                role="gridcell"
                aria-selected={date === selectedDate}
                key={date ?? `blank-${column}`}
              >
                {date && (
                  <button
                    type="button"
                    ref={(node) => {
                      if (node) buttons.current.set(date, node);
                      else buttons.current.delete(date);
                    }}
                    tabIndex={date === currentFocus ? 0 : -1}
                    aria-current={date === today ? 'date' : undefined}
                    aria-label={vi.calendarDate(
                      date,
                      sums.get(date)?.expense ?? '0',
                      sums.get(date)?.income ?? '0',
                    )}
                    className={`calendar-day${column >= 5 ? ' weekend' : ''}${date === today ? ' is-today' : ''}${date === selectedDate ? ' is-selected' : ''}`}
                    onFocus={() => setFocusDate(date)}
                    onKeyDown={(event) => keyboard(event, date)}
                    onClick={() => {
                      setFocusDate(date);
                      onSelectDate(date);
                    }}
                  >
                    <span className="calendar-day-number">{Number(date.slice(8, 10))}</span>
                    <span className="calendar-day-amounts">
                      {sums.has(date) && (
                        <>
                          {BigInt(sums.get(date)!.expense) > 0n && (
                            <span
                              className="expense-amount"
                              title={formatVnd(BigInt(sums.get(date)!.expense))}
                            >
                              −{formatVndShort(BigInt(sums.get(date)!.expense))}
                            </span>
                          )}
                          {BigInt(sums.get(date)!.income) > 0n && (
                            <span
                              className="income-amount"
                              title={formatVnd(BigInt(sums.get(date)!.income))}
                            >
                              +{formatVndShort(BigInt(sums.get(date)!.income))}
                            </span>
                          )}
                        </>
                      )}
                    </span>
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="calendar-legend">
        <span className="expense-amount">− {vi.expense}</span>
        <span className="income-amount">+ {vi.income}</span>
        <span className="today-legend">{vi.today}</span>
      </div>
    </div>
  );
}
