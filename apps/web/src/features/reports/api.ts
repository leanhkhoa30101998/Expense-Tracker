import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  categoryReportResponseSchema,
  monthlyReportResponseSchema,
  type CategoryReportQuery,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';

export function useCategoryReport(filter: CategoryReportQuery) {
  const query = useQuery({
    queryKey: ['reports', 'by-category', filter],
    queryFn: async ({ signal }) => ({
      filter: { ...filter },
      report: await apiClient.request(
        `/reports/by-category?type=${filter.type}&year=${String(filter.year).padStart(4, '0')}${filter.month === undefined ? '' : `&month=${filter.month}`}`,
        { schema: categoryReportResponseSchema, signal, notify: false },
      ),
    }),
    placeholderData: keepPreviousData,
  });
  const [retained, setRetained] = useState<typeof query.data>();
  useEffect(() => {
    if (query.data && !query.isPlaceholderData) setRetained(query.data);
  }, [query.data, query.isPlaceholderData]);
  return { ...query, data: query.data ?? retained };
}
export function useMonthlyReport(type: CategoryReportQuery['type'], year: number) {
  const query = useQuery({
    queryKey: ['reports', 'monthly', { type, year }],
    queryFn: async ({ signal }) => ({
      filter: { type, year },
      report: await apiClient.request(
        `/reports/monthly?type=${type}&year=${String(year).padStart(4, '0')}`,
        { schema: monthlyReportResponseSchema, signal, notify: false },
      ),
    }),
    placeholderData: keepPreviousData,
  });
  const [retained, setRetained] = useState<typeof query.data>();
  useEffect(() => {
    if (query.data && !query.isPlaceholderData) setRetained(query.data);
  }, [query.data, query.isPlaceholderData]);
  return { ...query, data: query.data ?? retained };
}
