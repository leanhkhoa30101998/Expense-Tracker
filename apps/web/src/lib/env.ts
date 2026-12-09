import { z } from 'zod';

const absoluteApiUrl = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, 'Expected an absolute HTTP(S) API URL without credentials, query or fragment.')
  .transform((value) => value.replace(/\/+$/, ''));
export const webEnvSchema = z.object({
  VITE_API_URL: absoluteApiUrl,
  VITE_GOOGLE_CLIENT_ID: z.string().trim().default(''),
});
export function readWebEnv(source: Record<string, unknown>, production = false) {
  return webEnvSchema.parse({
    VITE_API_URL: source.VITE_API_URL ?? (production ? undefined : 'http://localhost:3001/api/v1'),
    VITE_GOOGLE_CLIENT_ID: source.VITE_GOOGLE_CLIENT_ID,
  });
}
export function getWebEnv() {
  return readWebEnv(import.meta.env, import.meta.env.PROD);
}
