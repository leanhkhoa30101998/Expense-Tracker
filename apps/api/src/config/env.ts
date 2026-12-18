import { z } from 'zod';

import { databaseDriver } from './connection.js';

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

const googleClientIdsSchema = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  )
  .pipe(
    z
      .array(
        z
          .string()
          .max(256)
          .regex(/^[^\s]+$/),
      )
      .max(10),
  );

const bankConnectionSchema = z
  .string()
  .transform((value, ctx): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Expected a JSON object' });
      return z.NEVER;
    }
  })
  .pipe(
    z.strictObject({
      id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
      bank: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .transform((value) => value.toUpperCase()),
      accountNumber: z.string().min(1).max(128),
      secret: z.string().min(32).max(500),
      actorId: z.string().min(1).max(128),
      ledgerId: z.string().min(1).max(128),
      walletId: z.string().min(1).max(128),
      categoryId: z.string().min(1).max(128),
    }),
  )
  .optional();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    WEB_ORIGIN: webOriginSchema.default('http://localhost:5173'),
    DATABASE_URL: databaseUrlSchema.refine((value) => {
      try {
        databaseDriver(value);
        return true;
      } catch {
        return false;
      }
    }, 'Neon runtime requires a pooled TLS connection'),
    DIRECT_URL: databaseUrlSchema.optional(),
    TEST_DATABASE_URL: databaseUrlSchema.optional(),
    // HS256 key for access JWTs; never logged or included in configuration errors.
    JWT_SECRET: z.string().min(32),
    // Comma-separated Google OAuth client IDs (web/iOS/Android) accepted as ID token audience.
    GOOGLE_CLIENT_IDS: googleClientIdsSchema,
    APP_ENV: z.literal('uat').optional(),
    SEPAY_LOCAL_CONNECTION: bankConnectionSchema,
    SEPAY_UAT_CONNECTION: bankConnectionSchema,
  })
  .refine((value) => value.NODE_ENV !== 'production' || value.GOOGLE_CLIENT_IDS.length > 0, {
    path: ['GOOGLE_CLIENT_IDS'],
    message: 'Required in production',
  });

export class ConfigurationError extends Error {
  constructor(readonly fields: string[]) {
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

const migrationEnvSchema = z.object({
  MIGRATION_TARGET: z.enum(['production', 'preview', 'uat']),
  DATABASE_URL: databaseUrlSchema,
  DIRECT_URL: databaseUrlSchema,
  NEON_API_KEY: z.string().min(1),
  NEON_PROJECT_ID: z.string().regex(/^[a-z0-9-]+$/),
  NEON_PRODUCTION_PROJECT_ID: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  NEON_BRANCH_ID: z.string().regex(/^br-[a-z0-9-]+$/),
  NEON_ENDPOINT_ID: z.string().regex(/^ep-[a-z0-9-]+$/),
  PR_NUMBER: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .optional(),
  ),
  GITHUB_ACTIONS: z.literal('true'),
  GITHUB_EVENT_NAME: z.literal('workflow_dispatch'),
  GITHUB_REF: z.literal('refs/heads/main'),
  GITHUB_REPOSITORY: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  GITHUB_TOKEN: z.string().min(1),
});

/** Deployment configuration never reads a local .env or falls back to another DB. */
export function readMigrationEnv(environment: Record<string, string | undefined> = process.env) {
  const result = migrationEnvSchema.safeParse(environment);
  if (!result.success) {
    throw new ConfigurationError(result.error.issues.map((issue) => issue.path.join('.')));
  }
  return result.data;
}

export type MigrationEnv = ReturnType<typeof readMigrationEnv>;

const releaseEnvSchema = z.object({
  RELEASE_TARGET: z.enum(['production', 'uat']),
  RELEASE_SHA: z.string().regex(/^[a-f0-9]{40}$/),
  VERCEL_ORG_ID: z.string().regex(/^(team_|user_)[A-Za-z0-9]+$/),
  VERCEL_API_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  VERCEL_WEB_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  PRODUCTION_API_PROJECT_ID: z
    .string()
    .regex(/^prj_[A-Za-z0-9]+$/)
    .optional(),
  PRODUCTION_WEB_PROJECT_ID: z
    .string()
    .regex(/^prj_[A-Za-z0-9]+$/)
    .optional(),
  PRODUCTION_WEB_ORIGIN: webOriginSchema.optional(),
  WEB_ORIGIN: webOriginSchema.refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && /^[a-z0-9-]+\.vercel\.app$/.test(url.hostname);
  }, 'Expected the literal HTTPS production web origin'),
  API_DEPLOYMENT_URL: webOriginSchema.optional(),
  VERCEL_TOKEN: z.string().min(1).optional(),
  VERCEL_UAT_API_TOKEN: z.string().min(1).optional(),
  VERCEL_UAT_WEB_TOKEN: z.string().min(1).optional(),
});

export function readReleaseEnv(environment: Record<string, string | undefined> = process.env) {
  const result = releaseEnvSchema.safeParse(environment);
  if (!result.success) {
    throw new ConfigurationError(result.error.issues.map((issue) => issue.path.join('.')));
  }
  if (result.data.VERCEL_API_PROJECT_ID === result.data.VERCEL_WEB_PROJECT_ID) {
    throw new ConfigurationError(['VERCEL_API_PROJECT_ID', 'VERCEL_WEB_PROJECT_ID']);
  }
  const config = result.data;
  if (config.RELEASE_TARGET === 'uat') {
    const { PRODUCTION_API_PROJECT_ID, PRODUCTION_WEB_PROJECT_ID, PRODUCTION_WEB_ORIGIN } = config;
    const productionIds = [PRODUCTION_API_PROJECT_ID, PRODUCTION_WEB_PROJECT_ID];
    if (
      !PRODUCTION_API_PROJECT_ID ||
      !PRODUCTION_WEB_PROJECT_ID ||
      !PRODUCTION_WEB_ORIGIN ||
      PRODUCTION_API_PROJECT_ID === PRODUCTION_WEB_PROJECT_ID ||
      productionIds.includes(config.VERCEL_API_PROJECT_ID) ||
      productionIds.includes(config.VERCEL_WEB_PROJECT_ID) ||
      PRODUCTION_WEB_ORIGIN === config.WEB_ORIGIN
    ) {
      throw new ConfigurationError(['UAT and production Vercel resources']);
    }
  }
  return result.data;
}

export type ReleaseEnv = ReturnType<typeof readReleaseEnv>;

const previewEnvSchema = z.object({
  PREVIEW_PR_NUMBER: z.string().regex(/^[1-9][0-9]{0,9}$/),
  PREVIEW_SHA: z.string().regex(/^[a-f0-9]{40}$/),
  PREVIEW_ACTION: z.enum(['deploy', 'cleanup']),
  PREVIEW_VERCEL_ORG_ID: z.string().regex(/^team_[A-Za-z0-9]+$/),
  PREVIEW_API_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  PREVIEW_WEB_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  PRODUCTION_API_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  PRODUCTION_WEB_PROJECT_ID: z.string().regex(/^prj_[A-Za-z0-9]+$/),
  PRODUCTION_WEB_ORIGIN: webOriginSchema,
  PRODUCTION_API_ORIGIN: webOriginSchema,
  PREVIEW_WEB_HOST_PREFIX: z.string().regex(/^[a-z0-9][a-z0-9-]{1,35}$/),
  NEON_PREVIEW_PROJECT_ID: z.string().regex(/^[a-z0-9-]+$/),
  NEON_PREVIEW_PARENT_ID: z.string().regex(/^br-[a-z0-9-]+$/),
  NEON_PRODUCTION_PROJECT_ID: z.string().regex(/^[a-z0-9-]+$/),
  NEON_PREVIEW_DATABASE: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
  NEON_PREVIEW_ROLE: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
  NEON_PREVIEW_API_KEY: z.string().min(1).optional(),
  VERCEL_PREVIEW_API_TOKEN: z.string().min(1).optional(),
  VERCEL_PREVIEW_WEB_TOKEN: z.string().min(1).optional(),
  PREVIEW_GOOGLE_CLIENT_IDS: z.string().min(1),
  PREVIEW_API_DEPLOYMENT_URL: webOriginSchema.optional(),
  GITHUB_TOKEN: z.string().min(1).optional(),
  GITHUB_REPOSITORY: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  GITHUB_RUN_ID: z.string().regex(/^[1-9][0-9]*$/),
  GITHUB_SHA: z.string().regex(/^[a-f0-9]{40}$/),
  GITHUB_ACTIONS: z.literal('true'),
  GITHUB_REF: z.literal('refs/heads/main'),
  GITHUB_EVENT_NAME: z.enum(['workflow_dispatch', 'pull_request_target']),
});

export function readPreviewEnv(environment: Record<string, string | undefined> = process.env) {
  let inherited: Record<string, string> = {};
  if (environment.PREVIEW_CONFIGURATION) {
    const decoded: unknown = JSON.parse(environment.PREVIEW_CONFIGURATION);
    inherited = z.record(z.string(), z.string()).parse(decoded);
    if (
      Object.keys(inherited).some((key) => /(?:TOKEN|KEY|SECRET|DATABASE_URL|DIRECT_URL)/.test(key))
    )
      throw new ConfigurationError(['PREVIEW_CONFIGURATION']);
  }
  const result = previewEnvSchema.safeParse({ ...inherited, ...environment });
  if (!result.success)
    throw new ConfigurationError(result.error.issues.map((issue) => issue.path.join('.')));
  const config = result.data;
  if (
    new Set([
      config.PREVIEW_API_PROJECT_ID,
      config.PREVIEW_WEB_PROJECT_ID,
      config.PRODUCTION_API_PROJECT_ID,
      config.PRODUCTION_WEB_PROJECT_ID,
    ]).size !== 4 ||
    config.NEON_PREVIEW_PROJECT_ID === config.NEON_PRODUCTION_PROJECT_ID ||
    (config.GITHUB_EVENT_NAME === 'pull_request_target' && config.PREVIEW_ACTION !== 'cleanup')
  ) {
    throw new ConfigurationError(['preview isolation']);
  }
  return config;
}

export type PreviewEnv = ReturnType<typeof readPreviewEnv>;
