import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import {
  formatVnd,
  formatVndShort,
  type CategoryReportResponse,
  type MonthlyReportResponse,
} from '@expense-tracker/shared';
import { ChartContainer, type ChartConfig } from './ui/chart';
import { categoryChartData, monthlyChartData, reportTickAmount } from './report-model';
import { vi } from '@/lib/i18n/vi';

const config = { value: { label: vi.reportAmount, color: '#8064b4' } } satisfies ChartConfig;
function ExactTooltip({
  active,
  payload,
}: {
  active?: boolean | undefined;
  payload?: readonly { payload?: unknown }[] | undefined;
}) {
  const row = payload?.[0]?.payload;
  if (
    !active ||
    !row ||
    typeof row !== 'object' ||
    !('amount' in row) ||
    typeof row.amount !== 'string'
  )
    return null;
  const title =
    'name' in row && typeof row.name === 'string'
      ? row.name
      : 'month' in row && typeof row.month === 'number'
        ? vi.reportMonth(row.month)
        : '';
  return (
    <div className="report-tooltip" role="status" aria-live="polite" aria-atomic="true">
      <p>{title}</p>
      <strong>{formatVnd(BigInt(row.amount))}</strong>
    </div>
  );
}
export function CategoryReportChart({ report }: { report: CategoryReportResponse }) {
  const data = categoryChartData(report);
  return (
    <ChartContainer
      role="group"
      config={config}
      className="report-chart-container"
      aria-label={vi.reportPieChart}
    >
      <PieChart accessibilityLayer>
        <Tooltip content={<ExactTooltip />} />
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="58%"
          outerRadius="85%"
          paddingAngle={data.length > 1 ? 2 : 0}
          isAnimationActive={false}
          strokeWidth={2}
        >
          {data.map((row, index) => (
            <Cell key={index} fill={row.fill} />
          ))}
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}
export function MonthlyReportChart({
  report,
  selectedMonth,
}: {
  report: MonthlyReportResponse;
  selectedMonth?: number | undefined;
}) {
  const { max, data } = monthlyChartData(report);
  return (
    <ChartContainer
      config={config}
      className="report-chart-container report-bar-chart"
      role="group"
      aria-label={vi.reportBarChart}
    >
      <BarChart accessibilityLayer data={data} margin={{ left: 0, right: 12, top: 20, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          minTickGap={0}
          tickMargin={10}
          tick={{ fill: 'var(--page-muted)', fontSize: 11 }}
        />
        <YAxis
          domain={[0, 10000]}
          ticks={[0, 2500, 5000, 7500, 10000]}
          tickFormatter={(tick) =>
            formatVndShort(reportTickAmount(typeof tick === 'number' ? tick : 0, max))
          }
          tickLine={false}
          axisLine={false}
          width={78}
          tick={{ fill: 'var(--page-muted)', fontSize: 11 }}
        />
        <Tooltip content={<ExactTooltip />} />
        <Bar dataKey="value" radius={[5, 5, 0, 0]} isAnimationActive={false}>
          {data.map((row) => (
            <Cell
              key={row.month}
              fill={selectedMonth === row.month ? '#438568' : '#8064b4'}
              fillOpacity={selectedMonth === undefined || selectedMonth === row.month ? 1 : 0.65}
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
