import { apiErrorResponseSchema } from '@expense-tracker/shared';
import type { z } from 'zod';
import { platform, type AuthCoordinator } from '@/platform';
import { getWebEnv, webEnvSchema } from './env';
import { authSession } from './auth-session';
import { toast } from './toast';
import { vi } from './i18n/vi';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  schema?: z.ZodType<T>;
  responseType?: 'blob';
  notify?: boolean;
}
interface ClientOptions {
  baseUrl: string;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  coordinator?: AuthCoordinator;
  createKey?: () => string;
  timeoutMs?: number;
}
function aborted() {
  return new ApiError('ABORTED', 0, vi.requestAborted);
}
function expired() {
  return new ApiError('SESSION_EXPIRED', 401, vi.sessionExpired);
}
function waitFor<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(aborted());
    };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error ? error : new ApiError('NETWORK_ERROR', 0, vi.networkError));
      },
    );
  });
}
export function createApiClient(options: ClientOptions) {
  const base = webEnvSchema.shape.VITE_API_URL.parse(options.baseUrl);
  const basePath = new URL(base).pathname.replace(/\/$/, '');
  const transport = options.fetch ?? platform.fetch;
  const coordinator = options.coordinator ?? platform.authCoordinator;
  const timeoutMs = options.timeoutMs ?? 15_000;
  let recovering: Promise<void> | undefined;
  function urlFor(path: string) {
    if (
      !path.startsWith('/') ||
      path.startsWith('//') ||
      path.includes('\\') ||
      /^[a-z][a-z\d+.-]*:/i.test(path)
    )
      throw new ApiError('INVALID_API_PATH', 0, vi.invalidRequest);
    const url = new URL(path.slice(1), `${base}/`);
    const prefix = new URL(`${base}/`);
    if (url.origin !== prefix.origin || !url.pathname.startsWith(prefix.pathname) || url.hash)
      throw new ApiError('INVALID_API_PATH', 0, vi.invalidRequest);
    return url;
  }
  async function send(url: URL, init: RequestInit, signal?: AbortSignal) {
    if (signal?.aborted) throw aborted();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await waitFor(
        transport(url.toString(), { ...init, signal: controller.signal }),
        controller.signal,
      );
      const bytes = await waitFor(response.arrayBuffer(), controller.signal);
      return new Response(response.status === 204 ? null : bytes, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch {
      if (signal?.aborted) throw aborted();
      if (timedOut) throw new ApiError('REQUEST_TIMEOUT', 0, vi.requestTimeout);
      throw new ApiError('NETWORK_ERROR', 0, vi.networkError);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  async function responseError(response: Response): Promise<ApiError> {
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      return new ApiError('HTTP_ERROR', response.status, vi.serverError);
    }
    const parsed = apiErrorResponseSchema.safeParse(value);
    return parsed.success
      ? new ApiError(
          parsed.data.error.code,
          response.status,
          parsed.data.error.message,
          parsed.data.error.details,
        )
      : new ApiError('HTTP_ERROR', response.status, vi.serverError);
  }
  function recover() {
    if (recovering) return recovering;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs * 3);
    const work = waitFor(
      coordinator.runExclusive(async () => {
        if (controller.signal.aborted) throw new ApiError('REQUEST_TIMEOUT', 0, vi.requestTimeout);
        const headers = { 'X-Client': 'web' };
        const probe = await send(
          urlFor('/me'),
          { credentials: 'include', cache: 'no-store', headers },
          controller.signal,
        );
        if (probe.ok) return;
        if (probe.status !== 401) throw await responseError(probe);
        const refresh = await send(
          urlFor('/auth/refresh'),
          {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: '{}',
          },
          controller.signal,
        );
        if (!refresh.ok) {
          if (refresh.status === 401) {
            authSession.expire();
            throw expired();
          }
          throw await responseError(refresh);
        }
      }, controller.signal),
      controller.signal,
    )
      .catch((error: unknown) => {
        if (controller.signal.aborted) throw new ApiError('REQUEST_TIMEOUT', 0, vi.requestTimeout);
        if (error instanceof ApiError) throw error;
        throw new ApiError('AUTH_RECOVERY_UNAVAILABLE', 0, vi.authRecoveryUnavailable);
      })
      .finally(() => {
        clearTimeout(timer);
        recovering = undefined;
      });
    recovering = work;
    return work;
  }
  return {
    async request<T = unknown>(path: string, request: RequestOptions<T> = {}): Promise<T> {
      try {
        const url = urlFor(path);
        const authEndpoint = url.pathname.startsWith(`${basePath}/auth/`);
        if (!authEndpoint && authSession.getSnapshot()) throw expired();
        const headers = new Headers(request.headers);
        headers.set('X-Client', 'web');
        const method = request.method ?? 'GET';
        const body =
          request.body === undefined
            ? undefined
            : typeof request.body === 'string'
              ? request.body
              : JSON.stringify(request.body);
        if (body !== undefined) headers.set('Content-Type', 'application/json');
        if (
          method === 'POST' &&
          ['/transactions', '/transfers'].includes(url.pathname.slice(basePath.length)) &&
          !headers.has('Idempotency-Key')
        )
          headers.set('Idempotency-Key', (options.createKey ?? platform.createIdempotencyKey)());
        const init: RequestInit = {
          method,
          headers,
          credentials: 'include',
          cache: 'no-store',
          ...(body === undefined ? {} : { body }),
        };
        let response = await send(url, init, request.signal);
        if (response.status === 401 && !authEndpoint) {
          await waitFor(recover(), request.signal);
          response = await send(url, init, request.signal);
        }
        if (!response.ok) {
          if (response.status === 401 && !authEndpoint) {
            authSession.expire();
            throw expired();
          }
          throw await responseError(response);
        }
        if (authEndpoint && /\/(google|dev-login)$/.test(url.pathname)) authSession.restore();
        if (response.status === 204) return undefined as T;
        const value: unknown =
          request.responseType === 'blob' ? await response.blob() : await response.json();
        if (request.schema) {
          const parsed = request.schema.safeParse(value);
          if (!parsed.success) throw new ApiError('INVALID_RESPONSE', 0, vi.serverError);
          return parsed.data;
        }
        return value as T;
      } catch (error) {
        const failure =
          error instanceof ApiError ? error : new ApiError('INVALID_RESPONSE', 0, vi.serverError);
        if (request.notify !== false && failure.code !== 'ABORTED') toast.error(failure.message);
        throw failure;
      }
    },
  };
}
let singleton: ReturnType<typeof createApiClient> | undefined;
export const apiClient = {
  request<T = unknown>(path: string, options?: RequestOptions<T>) {
    singleton ??= createApiClient({ baseUrl: getWebEnv().VITE_API_URL });
    return singleton.request(path, options);
  },
};
