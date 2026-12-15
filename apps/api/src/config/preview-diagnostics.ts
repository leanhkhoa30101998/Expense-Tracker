import { ZodError } from 'zod';

import { ConfigurationError } from './env.js';

export class PreviewControlPlaneError extends Error {
  constructor(
    readonly service: 'neon' | 'vercel' | 'github',
    readonly method: string,
    readonly status: number,
  ) {
    super('Preview control-plane operation refused.');
  }
}

const prismaConfigStages = [
  'configuration',
  'pr',
  'neon-scope',
  'state',
  'branch',
  'identity',
  'definition',
] as const;

/** Store only bounded codes/enums, never the vendor output used to derive them. */
export class PreviewPrismaError extends Error {
  readonly diagnostic;
  constructor(stderr: string, exitCode: number | null) {
    super('Preview Prisma command failed.');
    const codes = [...new Set(stderr.match(/\bP[0-9]{4}\b/g) ?? [])].slice(0, 10);
    const configStage = prismaConfigStages.find((phase) =>
      stderr.includes(`PREVIEW_PRISMA_CONFIG_FAILURE:${phase}:`),
    );
    const category = configStage
      ? 'config'
      : codes.some((code) => ['P1010', 'P3014'].includes(code))
        ? 'permission'
        : codes.includes('P1012')
          ? 'validation'
          : codes.some((code) => /^P10[0-9]{2}$/.test(code))
            ? 'connect'
            : codes.some((code) => /^P3[0-9]{3}$/.test(code))
              ? 'migration'
              : 'unknown';
    this.diagnostic = {
      exitCode:
        Number.isInteger(exitCode) && exitCode !== null && exitCode >= 0 && exitCode <= 255
          ? exitCode
          : null,
      codes,
      category,
      ...(configStage ? { configStage } : {}),
    };
  }
}

function field(value: unknown) {
  return typeof value === 'string' &&
    /^[A-Za-z_][A-Za-z0-9_.-]{0,79}$/.test(value) &&
    !/^(?:vcp_|npg_)/i.test(value)
    ? value
    : '[field]';
}

/** Never include error messages, received values, connection strings, stack or filesystem paths. */
export function previewFailureDiagnostic(stage: string, error: unknown) {
  const phase = /^[a-z-]+(?:\.[a-z-]+)?$/.test(stage) ? stage : 'operation';
  if (error instanceof PreviewPrismaError)
    return { stage: phase, kind: 'tool', tool: 'prisma', ...error.diagnostic };
  if (
    error instanceof PreviewControlPlaneError &&
    ['neon', 'vercel', 'github'].includes(error.service) &&
    ['GET', 'POST', 'PATCH', 'DELETE'].includes(error.method) &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
  )
    return {
      stage: phase,
      kind: 'http',
      service: error.service,
      method: error.method,
      status: error.status,
    };
  if (error instanceof ConfigurationError)
    return { stage: phase, kind: 'configuration', fields: error.fields.map(field) };
  if (error instanceof ZodError)
    return {
      stage: phase,
      kind: 'schema',
      issues: error.issues.map((issue) => ({
        code: issue.code,
        path: issue.path.map((segment) => (typeof segment === 'number' ? '[]' : field(segment))),
        ...(issue.code === 'unrecognized_keys' ? { keys: issue.keys.map(field) } : {}),
      })),
    };
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    [
      'ENOENT',
      'EEXIST',
      'ELOOP',
      'EPERM',
      'EACCES',
      'ENOTDIR',
      'EINVAL',
      'ERR_FS_CP_EINVAL',
      'ERR_FS_CP_DIR_TO_NON_DIR',
      'ERR_FS_CP_NON_DIR_TO_DIR',
    ].includes(error.code)
  )
    return { stage: phase, kind: 'filesystem', code: error.code };
  return { stage: phase, kind: 'operation' };
}

/** Limited public shape information for the no-secret CI build, without logging arbitrary values. */
export function previewFunctionSummary(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { shape: 'non-object' };
  const config = value as Record<string, unknown>;
  const known = (key: string, allowed: string[]) =>
    typeof config[key] === 'string' && allowed.includes(config[key]) ? config[key] : '[unexpected]';
  return {
    keys: Object.keys(config).map(field).sort(),
    runtime: known('runtime', ['nodejs22.x']),
    handler: known('handler', ['apps/api/src/app.js']),
    launcherType: known('launcherType', ['Nodejs']),
    architecture: known('architecture', ['x86_64', 'arm64']),
    environmentKeys:
      config.environment && typeof config.environment === 'object'
        ? Object.keys(config.environment).map(field).sort()
        : [],
  };
}
