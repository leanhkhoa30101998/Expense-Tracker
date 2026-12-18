import { z } from 'zod';

import type { ReleaseEnv } from './env.js';

export function verifyReleaseProjects(
  config: ReleaseEnv,
  api: unknown,
  web: unknown,
  domain: unknown,
) {
  const projectSchema = z.object({
    id: z.string(),
    accountId: z.string(),
    rootDirectory: z.string(),
    nodeVersion: z.literal('22.x'),
    framework: z.string(),
  });
  const apiProject = projectSchema.parse(api);
  const webProject = projectSchema.parse(web);
  const webDomain = z.object({ name: z.string(), verified: z.literal(true) }).parse(domain);
  if (
    apiProject.id !== config.VERCEL_API_PROJECT_ID ||
    webProject.id !== config.VERCEL_WEB_PROJECT_ID ||
    apiProject.accountId !== config.VERCEL_ORG_ID ||
    webProject.accountId !== config.VERCEL_ORG_ID ||
    apiProject.rootDirectory !== 'apps/api' ||
    webProject.rootDirectory !== 'apps/web' ||
    apiProject.framework !== 'fastify' ||
    webProject.framework !== 'vite' ||
    webDomain.name !== new URL(config.WEB_ORIGIN).hostname
  ) {
    throw new Error(
      'Release projects and verified web domain must match the trusted configuration.',
    );
  }
}

export function localProjectSettings(config: ReleaseEnv, component: 'api' | 'web') {
  return {
    orgId: config.VERCEL_ORG_ID,
    projectId: component === 'api' ? config.VERCEL_API_PROJECT_ID : config.VERCEL_WEB_PROJECT_ID,
    settings: {
      rootDirectory: `apps/${component}`,
      framework: component === 'api' ? 'fastify' : 'vite',
      nodeVersion: '22.x',
      installCommand: '',
      sourceFilesOutsideRootDirectory: true,
    },
  };
}

export const deploymentSchema = z.object({
  id: z.string(),
  url: z.string(),
  projectId: z.string(),
  readyState: z.literal('READY'),
  target: z.literal('production'),
  meta: z.object({ releaseSha: z.string(), releaseComponent: z.literal('api') }),
});

export function verifiedApiOrigin(config: ReleaseEnv, metadata: unknown) {
  const deployment = deploymentSchema.parse(metadata);
  const origin = `https://${deployment.url}`;
  if (
    deployment.projectId !== config.VERCEL_API_PROJECT_ID ||
    deployment.meta.releaseSha !== config.RELEASE_SHA ||
    !/^[a-z0-9-]+\.vercel\.app$/.test(deployment.url) ||
    origin !== config.API_DEPLOYMENT_URL ||
    origin === config.WEB_ORIGIN
  )
    throw new Error('Refusing web release: API project, immutable SHA and deployment must match.');
  return origin;
}

export function webAliasDeploymentId(config: ReleaseEnv, metadata: unknown) {
  const alias = z
    .object({
      alias: z.string(),
      projectId: z.string(),
      deploymentId: z.string().regex(/^dpl_[a-zA-Z0-9]+$/),
    })
    .parse(metadata);
  if (
    alias.alias !== new URL(config.WEB_ORIGIN).hostname ||
    alias.projectId !== config.VERCEL_WEB_PROJECT_ID
  )
    throw new Error('Web alias does not belong to the release project.');
  return alias.deploymentId;
}

export function verifyWebDeployment(config: ReleaseEnv, metadata: unknown, deploymentId: string) {
  const deployment = deploymentSchema
    .extend({ meta: z.object({ releaseSha: z.string(), releaseComponent: z.literal('web') }) })
    .parse(metadata);
  if (
    deployment.id !== deploymentId ||
    deployment.projectId !== config.VERCEL_WEB_PROJECT_ID ||
    deployment.meta.releaseSha !== config.RELEASE_SHA
  ) {
    throw new Error('Web alias does not point at the expected project and candidate SHA.');
  }
}

/** Build Output API routes preserve /api/v1 paths before the SPA fallback. */
export function webBuildOutput(apiOrigin: string) {
  const url = new URL(apiOrigin);
  if (
    url.origin !== apiOrigin ||
    url.protocol !== 'https:' ||
    !/^[a-z0-9-]+\.vercel\.app$/.test(url.hostname)
  ) {
    throw new Error('Expected a verified API deployment origin.');
  }
  return {
    version: 3,
    routes: [
      { src: '^/api/(.*)$', dest: `${apiOrigin}/api/$1` },
      { handle: 'filesystem' },
      { src: '/.*', dest: '/index.html' },
    ],
  };
}

export function projectVerificationTokens(config: ReleaseEnv) {
  if (config.RELEASE_TARGET === 'uat') {
    const api = config.VERCEL_UAT_API_TOKEN;
    const web = config.VERCEL_UAT_WEB_TOKEN;
    if (!api || !web || api === web)
      throw new Error('Expected separate UAT deployment verification credentials');
    return { api, web };
  }
  if (!config.VERCEL_TOKEN) throw new Error('Missing deployment verification credentials');
  return { api: config.VERCEL_TOKEN, web: config.VERCEL_TOKEN };
}

export function assertNoBuildSecrets(environment: Record<string, string | undefined>) {
  const forbidden = [
    'DATABASE_URL',
    'DIRECT_URL',
    'TEST_DATABASE_URL',
    'NEON_API_KEY',
    'JWT_SECRET',
    'VERCEL_TOKEN',
    'VERCEL_UAT_API_TOKEN',
    'VERCEL_UAT_WEB_TOKEN',
    'SEPAY_UAT_CONNECTION',
  ];
  if (forbidden.some((key) => environment[key])) {
    throw new Error('Refusing build with database, authentication or deployment secrets.');
  }
}

export async function verifyApiHealth(origin: string, request: typeof fetch = fetch) {
  try {
    const response = await request(`${origin}/api/v1/health`, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (
      !response.ok ||
      !z.object({ status: z.literal('ok') }).safeParse(await response.json()).success
    ) {
      throw new Error('Unhealthy API');
    }
  } catch {
    throw new Error('API health verification failed before web publish.');
  }
}
