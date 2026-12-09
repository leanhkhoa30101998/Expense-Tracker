import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  userSchema,
  webAuthResponseSchema,
  type GoogleLoginInput,
  type User,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
import { authSession } from '@/lib/auth-session';

export const authQueryKey = ['auth', 'me'] as const;
export function useMe(enabled = true) {
  return useQuery({
    queryKey: authQueryKey,
    queryFn: ({ signal }) =>
      apiClient.request('/me', { signal, schema: userSchema, notify: false }),
    enabled,
    staleTime: 30_000,
  });
}
export function useGoogleLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoogleLoginInput) =>
      apiClient.request('/auth/google', {
        method: 'POST',
        body: input,
        schema: webAuthResponseSchema,
        notify: false,
      }),
    onSuccess: async ({ user }) => {
      await client.cancelQueries();
      client.clear();
      client.setQueryData<User>(authQueryKey, user);
      authSession.restore();
    },
  });
}
export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiClient.request('/auth/logout', { method: 'POST', body: {}, notify: false }),
    onSuccess: async () => {
      await client.cancelQueries();
      client.clear();
      authSession.expire();
    },
  });
}
