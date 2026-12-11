// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import { formatVnd } from '@expense-tracker/shared';
import { CalendarMonth } from './CalendarMonth';
import { MonthTotalsBar } from './MonthTotalsBar';
import { dateInMonth, monthCells, shiftMonth } from './calendar-model';
import { vi } from '@/lib/i18n/vi';

afterEach(() => {
  cleanup();
  vitest.unstubAllGlobals();
});
beforeEach(() => {
  vitest.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, init: PointerEventInit) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? 'touch';
      }
    },
  );
});
function Harness({
  initial = '2026-12',
  selection = '2026-12-09',
}: {
  initial?: string;
  selection?: string;
}) {
  const [month, setMonth] = useState(initial),
    [selected, setSelected] = useState(selection);
  return (
    <CalendarMonth
      month={month}
      today="2026-12-09"
      selectedDate={selected}
      days={[{ date: '2026-12-09', expense: '566000', income: '1200000' }]}
      onMonthChange={setMonth}
      onSelectDate={setSelected}
    />
  );
}
describe('CalendarMonth', () => {
  it('aligns Monday first, keeps six rows, and respects leap years and supported year bounds', () => {
    expect(monthCells('2026-06')[0]).toBe('2026-06-01');
    expect(monthCells('2024-02').slice(0, 3)).toEqual([null, null, null]);
    expect(monthCells('2024-02').filter(Boolean)).toHaveLength(29);
    expect(monthCells('2023-02').filter(Boolean)).toHaveLength(28);
    expect(monthCells('0001-01')[0]).toBe('0001-01-01');
    expect(monthCells('9999-12')).toHaveLength(42);
    expect(shiftMonth('0001-01', -1)).toBeUndefined();
    expect(shiftMonth('9999-12', 1)).toBeUndefined();
    expect(dateInMonth('2025-02', '2024-02-29')).toBe('2025-02-28');
  });
  it('labels weekdays, marks today, shows signed compact sums and selects dates', async () => {
    render(<Harness />);
    expect(screen.getAllByRole('columnheader').map((node) => node.textContent)).toEqual([
      ...vi.weekdays,
    ]);
    expect(screen.getByRole('columnheader', { name: 'T7' }).className).toContain('weekend');
    const today = screen.getByRole('button', {
      name: vi.calendarDate('2026-12-09', '566000', '1200000'),
    });
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(today.textContent).toContain('−566k');
    expect(today.textContent).toContain('+1,2tr');
    expect(today.getAttribute('aria-label')).toContain('9 −566k +1,2tr');
    expect(today.getAttribute('aria-label')).toContain('566.000 ₫');
    expect(today.getAttribute('aria-label')).toContain('1.200.000 ₫');
    const next = screen.getByRole('button', { name: vi.calendarDate('2026-12-10', '0', '0') });
    await userEvent.setup().click(next);
    expect(next.parentElement?.getAttribute('aria-selected')).toBe('true');
  });
  it('supports month/year buttons, bounds and keyboard navigation across a year', async () => {
    const view = render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: vi.nextMonth }));
    expect(screen.getByRole('heading', { name: vi.monthTitle('2027-01') })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: vi.previousYear }));
    expect(screen.getByRole('heading', { name: vi.monthTitle('2026-01') })).toBeTruthy();
    view.unmount();
    render(<Harness selection="2026-12-31" />);
    screen.getByRole('button', { name: vi.calendarDate('2026-12-31', '0', '0') }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: vi.monthTitle('2027-01') })).toBeTruthy();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      vi.calendarDate('2027-01-01', '0', '0'),
    );
    cleanup();
    render(<Harness initial="0001-01" selection="0001-01-01" />);
    expect(screen.getByRole('button', { name: vi.previousMonth }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: vi.previousYear }).hasAttribute('disabled')).toBe(
      true,
    );
    cleanup();
    render(<Harness initial="9999-12" selection="9999-12-31" />);
    expect(screen.getByRole('button', { name: vi.nextMonth }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: vi.nextYear }).hasAttribute('disabled')).toBe(true);
  });
  it('swipes horizontally, ignores vertical scrolling, and does not block subsequent keyboard selection', () => {
    const onMonthChange = vitest.fn(),
      onSelectDate = vitest.fn();
    render(
      <CalendarMonth
        month="2026-12"
        today="2026-12-09"
        selectedDate="2026-12-09"
        days={[]}
        onMonthChange={onMonthChange}
        onSelectDate={onSelectDate}
      />,
    );
    const grid = screen.getByRole('grid');
    fireEvent.pointerDown(grid, { pointerType: 'touch', pointerId: 1, clientX: 250, clientY: 100 });
    fireEvent.pointerUp(grid, { pointerType: 'touch', pointerId: 1, clientX: 240, clientY: 250 });
    expect(onMonthChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(grid, { pointerType: 'touch', pointerId: 2, clientX: 250, clientY: 100 });
    fireEvent.pointerUp(grid, { pointerType: 'touch', pointerId: 2, clientX: 120, clientY: 105 });
    expect(onMonthChange).toHaveBeenCalledWith('2027-01');
    const day = screen.getByRole('button', { name: vi.calendarDate('2026-12-10', '0', '0') });
    fireEvent.click(day, { detail: 1 });
    expect(onSelectDate).not.toHaveBeenCalled();
    fireEvent.pointerDown(grid, { pointerType: 'touch', pointerId: 3, clientX: 250, clientY: 100 });
    fireEvent.pointerUp(grid, { pointerType: 'touch', pointerId: 3, clientX: 120, clientY: 105 });
    fireEvent.click(day, { detail: 0 });
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-10');
  });
  it('formats zero and very large monthly totals without floating point conversion', () => {
    render(
      <MonthTotalsBar month="2026-12" totals={{ expense: '18446744073709551614', income: '0' }} />,
    );
    expect(
      screen.getByRole('region', { name: vi.totalsForMonth('2026-12') }).textContent,
    ).toContain(formatVnd(18446744073709551614n));
    expect(screen.getByText('0 ₫')).toBeTruthy();
    expect(screen.queryByText('+0 ₫')).toBeNull();
  });
});
