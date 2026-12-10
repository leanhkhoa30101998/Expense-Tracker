import { expect, it } from 'vitest';
import {
  categoryChartData,
  monthlyChartData,
  reportRatio,
  reportTickAmount,
  parseReportYear,
  sameReportFilter,
} from './report-model';

const category = {
  id: 'c',
  name: 'Danh mục đã ẩn',
  type: 'EXPENSE' as const,
  icon: 'unknown',
  color: 'url(https://example.test)',
  sortOrder: 0,
  archivedAt: '2026-12-09T00:00:00Z',
};
it('normalizes only bounded bigint ratios and retains exact original amounts above safe integer and BIGINT limits', () => {
  const amount = '18446744073709551614';
  const report = {
    categories: [
      { category, amount },
      { category: { ...category, id: 'small' }, amount: '1' },
    ],
    total: '18446744073709551615',
  };
  const data = categoryChartData(report);
  expect(data.map((row) => row.amount)).toEqual([amount, '1']);
  expect(data.map((row) => row.value)).toEqual([9999, 0]);
  expect(data[0]?.fill).toBe('#8064b4');
  expect(data[0]?.category.archivedAt).toBe(category.archivedAt);
  expect(reportRatio('9007199254740993', '18014398509481986')).toBe(5000);
  expect(reportRatio('0', '0')).toBe(0);
  expect(reportRatio('999', '1')).toBe(10000);
  expect(reportTickAmount(2500, '18446744073709551616')).toBe(4611686018427387904n);
});
it('retains all 12 original monthly values while scaling to the largest month', () => {
  const months = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    amount: index === 11 ? '18446744073709551616' : index === 0 ? '9223372036854775808' : '0',
  }));
  const result = monthlyChartData({ months, total: '27670116110564327424' });
  expect(result.max).toBe('18446744073709551616');
  expect(result.data).toHaveLength(12);
  expect(result.data[0]).toEqual({ month: 1, amount: '9223372036854775808', value: 5000 });
  expect(result.data[11]?.value).toBe(10000);
});
it('validates committed years and distinguishes all-year snapshots from individual months', () => {
  expect(parseReportYear('1')).toBe(1);
  expect(parseReportYear('0001')).toBe(1);
  expect(parseReportYear('9999')).toBe(9999);
  for (const value of ['0', '0000', '10000', '2a', '-1', ''])
    expect(parseReportYear(value)).toBeUndefined();
  expect(
    sameReportFilter({ type: 'EXPENSE', year: 2026 }, { type: 'EXPENSE', year: 2026, month: 12 }),
  ).toBe(false);
  expect(sameReportFilter({ type: 'INCOME', year: 1 }, { type: 'INCOME', year: 1 })).toBe(true);
});
