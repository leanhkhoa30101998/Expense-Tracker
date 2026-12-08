import { z } from 'zod';

const databaseUrlSchema = z.url().refine((value) => {
  return URL.canParse(value) && ['postgres:', 'postgresql:'].includes(new URL(value).protocol);
}, 'Expected a PostgreSQL connection URL');

const webOriginSchema = z
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.hostname.includes('*') &&
      url.username === '' &&
      url.password === '' &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === ''
    );
  }, 'Expected one HTTP(S) origin without a path or credentials')
  .transform((value) => new URL(value).origin);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  WEB_ORIGIN: webOriginSchema.default('http://localhost:5173'),
  DATABASE_URL: databaseUrlSchema,
  DIRECT_URL: databaseUrlSchema.optional(),
  TEST_DATABASE_URL: databaseUrlSchema.optional(),
});

export class ConfigurationError extends Error {
  constructor(fields: string[]) {
    // Report field names only; invalid values may contain database credentials.
    super(`Cấu hình môi trường không hợp lệ: ${[...new Set(fields)].join(', ')}.`);
    this.name = 'ConfigurationError';
  }
}

export function readEnv(environment: Record<string, string | undefined> = process.env) {
  const result = envSchema.safeParse(environment);
  if (!result.success) {
    throw new ConfigurationError(result.error.issues.map((issue) => issue.path.join('.')));
  }

  return {
    ...result.data,
    DIRECT_URL: result.data.DIRECT_URL ?? result.data.DATABASE_URL,
  };
}

export type Env = ReturnType<typeof readEnv>;
