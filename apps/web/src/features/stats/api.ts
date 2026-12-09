import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { calendarResponseSchema } from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
import { useEffect, useState } from 'react';

export function useCalendar(month: string) {
  const query = useQuery({
    queryKey: ['stats', 'calendar', { month }],
    queryFn: async ({ signal }) => ({
      month,
      calendar: await apiClient.request(`/stats/calendar?month=${encodeURIComponent(month)}`, {
        signal,
        schema: calendarResponseSchema,
        notify: false,
      }),
    }),
    placeholderData: keepPreviousData,
  });
  const [retained, setRetained] = useState<typeof query.data>();
  useEffect(() => {
    if (query.data && !query.isPlaceholderData) setRetained(query.data);
  }, [query.data, query.isPlaceholderData]);
  return { ...query, data: query.data ?? retained };
}
