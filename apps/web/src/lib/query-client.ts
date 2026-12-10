import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      mutations: { networkMode: 'always', retry: false },
      queries: {
        staleTime: 30_000,
        retry: (count, error) =>
          !(error instanceof ApiError && (error.status === 401 || error.code === 'ABORTED')) &&
          count < 1,
      },
    },
  });
}
