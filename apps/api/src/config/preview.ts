import { z } from 'zod';

import type { PreviewEnv } from './env.js';

export const previewManifestSchema = z
  .object({
    version: z.literal(1),
    pr: z.string(),
    sha: z.string(),
    run: z.string(),
  })
  .strict();

export function publicPreviewConfiguration(config: PreviewEnv) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(config).filter(
        ([key, value]) =>
          value !== undefined && !/(?:TOKEN|KEY|SECRET|DATABASE_URL|DIRECT_URL)/.test(key),
      ),
    ),
  );
}

export function previewWebOrigin(config: PreviewEnv) {
  return `https://${config.PREVIEW_WEB_HOST_PREFIX}-pr-${config.PREVIEW_PR_NUMBER}.vercel.app`;
}

export function verifyPreviewCommand(config: PreviewEnv, command: string | undefined) {
  if (command === 'resolve') return;
  if (
    command === 'cleanup'
      ? config.PREVIEW_ACTION === 'cleanup'
      : ['prepare-build', 'pack', 'deploy-api', 'deploy-web'].includes(command ?? '') &&
        config.PREVIEW_ACTION === 'deploy'
  )
    return;
  throw new Error('Preview command does not match the approved lifecycle action.');
}

export function verifyPreviewPR(config: PreviewEnv, metadata: unknown) {
  const pr = z
    .object({
      number: z.number(),
      state: z.enum(['open', 'closed']),
      head: z.object({ sha: z.string(), repo: z.object({ full_name: z.string() }).nullable() }),
      base: z.object({ ref: z.literal('main'), repo: z.object({ full_name: z.string() }) }),
    })
    .parse(metadata);
  if (
    pr.number !== Number(config.PREVIEW_PR_NUMBER) ||
    pr.head.sha !== config.PREVIEW_SHA ||
    pr.base.repo.full_name !== config.GITHUB_REPOSITORY ||
    pr.head.repo?.full_name !== config.GITHUB_REPOSITORY ||
    pr.state !== (config.PREVIEW_ACTION === 'deploy' ? 'open' : 'closed')
  ) {
    throw new Error('PR state, repository and immutable head must match the approved preview.');
  }
}

export function verifyPreviewManifest(config: PreviewEnv, value: unknown) {
  const manifest = previewManifestSchema.parse(value);
  if (
    manifest.pr !== config.PREVIEW_PR_NUMBER ||
    manifest.sha !== config.PREVIEW_SHA ||
    manifest.run !== config.GITHUB_RUN_ID
  )
    throw new Error('Preview artifact belongs to another PR, SHA or workflow run.');
}

export function previewMetadata(config: PreviewEnv, component: 'api' | 'web') {
  return {
    previewPr: config.PREVIEW_PR_NUMBER,
    previewSha: config.PREVIEW_SHA,
    previewRepository: config.GITHUB_REPOSITORY,
    previewComponent: component,
  };
}

export function verifyPreviewDeployment(
  config: PreviewEnv,
  value: unknown,
  component: 'api' | 'web',
  exactSha = true,
) {
  const deployment = z
    .object({
      id: z.string().regex(/^dpl_[A-Za-z0-9]+$/),
      url: z.string().regex(/^[a-z0-9-]+\.vercel\.app$/),
      projectId: z.string(),
      target: z.literal(null),
      readyState: z.string(),
      meta: z.object({
        previewPr: z.string(),
        previewSha: z.string().regex(/^[a-f0-9]{40}$/),
        previewRepository: z.string(),
        previewComponent: z.enum(['api', 'web']),
      }),
    })
    .parse(value);
  if (
    deployment.projectId !==
      (component === 'api' ? config.PREVIEW_API_PROJECT_ID : config.PREVIEW_WEB_PROJECT_ID) ||
    deployment.meta.previewPr !== config.PREVIEW_PR_NUMBER ||
    deployment.meta.previewRepository !== config.GITHUB_REPOSITORY ||
    deployment.meta.previewComponent !== component ||
    (exactSha &&
      (deployment.meta.previewSha !== config.PREVIEW_SHA || deployment.readyState !== 'READY'))
  )
    throw new Error('Deployment is outside the approved preview boundary.');
  return deployment;
}

export function verifyPreviewBranch(config: PreviewEnv, value: unknown) {
  const branch = z
    .object({
      id: z.string().regex(/^br-[a-z0-9-]+$/),
      project_id: z.string(),
      name: z.string(),
      parent_id: z.string(),
      default: z.literal(false),
      protected: z.boolean().optional(),
    })
    .parse(value);
  if (
    branch.project_id !== config.NEON_PREVIEW_PROJECT_ID ||
    branch.parent_id !== config.NEON_PREVIEW_PARENT_ID ||
    branch.name !== `pr-${config.PREVIEW_PR_NUMBER}` ||
    branch.protected
  )
    throw new Error('Branch is outside the isolated preview project/parent.');
  return branch;
}

export function migrationDataPath(path: string) {
  return (
    path === 'apps/api/prisma/schema.prisma' ||
    path === 'apps/api/prisma/migrations/migration_lock.toml' ||
    /^apps\/api\/prisma\/migrations\/[0-9]{14}_[a-z0-9_]+\/migration\.sql$/.test(path)
  );
}

/** No provider-supplied routing or function environment is trusted in a PR artifact. */
export function previewFunctionConfig(value: unknown) {
  const config = z
    .object({
      handler: z.literal('apps/api/src/app.js'),
      runtime: z.literal('nodejs22.x'),
      launcherType: z.literal('Nodejs'),
      environment: z.record(z.string(), z.string()).optional(),
      regions: z.array(z.string()).optional(),
      architecture: z.literal('x86_64').optional(),
      framework: z.object({ slug: z.literal('fastify'), version: z.string() }).optional(),
      shouldDisableAutomaticFetchInstrumentation: z.boolean().optional(),
      shouldAddHelpers: z.boolean().optional(),
      shouldAddSourcemapSupport: z.boolean().optional(),
      awsLambdaHandler: z.literal('').optional(),
    })
    .strict()
    .parse(value);
  if (Object.keys(config.environment ?? {}).length)
    throw new Error('PR function must not embed environment variables.');
  return { ...config, environment: {}, regions: ['sin1'] };
}
