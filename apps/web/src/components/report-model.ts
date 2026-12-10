import type {
  CategoryReportResponse,
  MonthlyReportResponse,
  CategoryReportQuery,
} from '@expense-tracker/shared';
import { safeCategoryColor } from './category-icons';

export const REPORT_SCALE = 10000n;
export type ReportFilter = Pick<CategoryReportQuery, 'type' | 'year' | 'month'>;
export const reportColors = ['#8064b4', '#438568', '#ba784b', '#b76189', '#4e83b5', '#a19a52'];
/** Convert only a bounded, unitless integer ratio; never convert a raw monetary value. */
export function reportRatio(amount: string, maximum: string) {
  const max = BigInt(maximum);
  if (max <= 0n) return 0;
  const ratio = (BigInt(amount) * REPORT_SCALE) / max;
  return Number(ratio < 0n ? 0n : ratio > REPORT_SCALE ? REPORT_SCALE : ratio);
}
export function categoryChartData(report: CategoryReportResponse) {
  return report.categories.map((entry, index) => ({
    name: entry.category.name,
    amount: entry.amount,
    value: reportRatio(entry.amount, report.total),
    fill: safeCategoryColor(entry.category.color) ?? reportColors[index % reportColors.length]!,
    category: entry.category,
  }));
}
export function monthlyChartData(report: MonthlyReportResponse) {
  const max = report.months
    .reduce((value, month) => (BigInt(month.amount) > value ? BigInt(month.amount) : value), 0n)
    .toString();
  return {
    max,
    data: report.months.map((month) => ({ ...month, value: reportRatio(month.amount, max) })),
  };
}
export function reportTickAmount(tick: number, maximum: string) {
  return (BigInt(Math.max(0, Math.min(10000, Math.round(tick)))) * BigInt(maximum)) / REPORT_SCALE;
}
export function parseReportYear(value: string) {
  if (!/^\d{1,4}$/.test(value)) return undefined;
  const year = Number(value);
  return year >= 1 && year <= 9999 ? year : undefined;
}
export function sameReportFilter(first: ReportFilter, second: ReportFilter) {
  return first.type === second.type && first.year === second.year && first.month === second.month;
}
