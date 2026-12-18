import { appendFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

import { readReleaseEnv } from './config/env.js';
import { deploymentOutputSummary, parseDeploymentOutput } from './config/deployment-output.js';
import { previewFailureDiagnostic } from './config/preview-diagnostics.js';
import { safeReleaseWorkspace } from './config/release-workspace.js';
import {
  assertNoBuildSecrets,
  deploymentSchema,
  localProjectSettings,
  projectVerificationTokens,
  verifiedApiOrigin,
  verifyApiHealth,
  verifyReleaseProjects,
  verifyWebDeployment,
  webAliasDeploymentId,
  webBuildOutput,
} from './config/release.js';

const root = new URL('../../../', import.meta.url);
const output = new URL('.vercel/output/', root);
let stage = 'configuration';

async function main() {
  const config = readReleaseEnv();
  stage = 'workspace';
  await safeReleaseWorkspace(root);
  stage = 'project-link.read';
  const existing = await readFile(new URL('.vercel/project.json', root), 'utf8').catch(
    (error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    },
  );
  if (existing) {
    stage = 'project-link.parse';
    const link = JSON.parse(existing) as { orgId?: unknown; projectId?: unknown };
    stage = 'project-link.validate';
    if (
      link.orgId !== config.VERCEL_ORG_ID ||
      ![config.VERCEL_API_PROJECT_ID, config.VERCEL_WEB_PROJECT_ID].includes(String(link.projectId))
    )
      throw new Error('Existing project link does not belong to release');
  }
  const command = process.argv[2];
  if (command === 'read-api-output') {
    stage = 'deployment-output.read';
    const stdout = await readFile(new URL('node_modules/release-api-url.txt', root), 'utf8');
    console.error('Deployment output shape:', deploymentOutputSummary(stdout));
    stage = 'deployment-output.parse';
    const deployment = parseDeploymentOutput(stdout, 'production');
    stage = 'workflow-output.write';
    if (!process.env.GITHUB_ENV) throw new Error('Missing workflow environment output.');
    await appendFile(process.env.GITHUB_ENV, `API_DEPLOYMENT_URL=${deployment.url}\n`);
    return;
  }
  stage = 'release-operation';
  if (command === 'verify-projects') {
    const tokens = projectVerificationTokens(config);
    async function metadata(path: string, token: string): Promise<unknown> {
      const response = await fetch(`https://api.vercel.com${path}?teamId=${config.VERCEL_ORG_ID}`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error('Project metadata unavailable');
      return await response.json();
    }
    const api = await metadata(`/v9/projects/${config.VERCEL_API_PROJECT_ID}`, tokens.api);
    const web = await metadata(`/v9/projects/${config.VERCEL_WEB_PROJECT_ID}`, tokens.web);
    // The domain endpoint is scoped to this exact web project, not a global domain lookup.
    const domain = await metadata(
      `/v9/projects/${config.VERCEL_WEB_PROJECT_ID}/domains/${new URL(config.WEB_ORIGIN).hostname}`,
      tokens.web,
    );
    verifyReleaseProjects(config, api, web, domain);
    return;
  }
  if (command === 'prepare-api') {
    assertNoBuildSecrets(process.env);
    // This file contains public IDs/settings only. Never run vercel pull in the release job.
    await mkdir(new URL('.vercel/', root), { recursive: true });
    await writeFile(
      new URL('.vercel/project.json', root),
      JSON.stringify(localProjectSettings(config, 'api')),
    );
    return;
  }
  if (command === 'prepare-web') {
    assertNoBuildSecrets(process.env);
    const metadata = JSON.parse(
      await readFile(new URL('node_modules/release-api-metadata.json', root), 'utf8'),
    ) as unknown;
    const apiOrigin = verifiedApiOrigin(config, metadata);
    // The target is a fixed build-output directory inside this checkout, never user input.
    await rm(output, { recursive: true, force: true });
    await mkdir(output, { recursive: true });
    await cp(new URL('apps/web/dist/', root), new URL('static/', output), { recursive: true });
    await writeFile(new URL('config.json', output), JSON.stringify(webBuildOutput(apiOrigin)));
    await writeFile(
      new URL('.vercel/project.json', root),
      JSON.stringify(localProjectSettings(config, 'web')),
    );
    return;
  }
  if (command === 'verify-api') {
    if (!config.API_DEPLOYMENT_URL || !config.VERCEL_TOKEN)
      throw new Error('Missing API deployment verification credentials');
    const host = new URL(config.API_DEPLOYMENT_URL).hostname;
    if (!/^[a-z0-9-]+\.vercel\.app$/.test(host)) throw new Error('Invalid API deployment hostname');
    const response = await fetch(
      `https://api.vercel.com/v13/deployments/${host}?teamId=${config.VERCEL_ORG_ID}`,
      {
        headers: { Authorization: `Bearer ${config.VERCEL_TOKEN}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) throw new Error('API deployment metadata unavailable');
    const metadata = deploymentSchema.parse(await response.json());
    const origin = verifiedApiOrigin(config, metadata);
    await verifyApiHealth(origin);
    await writeFile(
      new URL('node_modules/release-api-metadata.json', root),
      JSON.stringify(metadata),
    );
    return;
  }
  if (command === 'verify-web') {
    if (!config.VERCEL_TOKEN) throw new Error('Missing deployment verification credentials');
    const host = new URL(config.WEB_ORIGIN).hostname;
    async function metadata(path: string): Promise<unknown> {
      const response = await fetch(`https://api.vercel.com${path}?teamId=${config.VERCEL_ORG_ID}`, {
        headers: { Authorization: `Bearer ${config.VERCEL_TOKEN}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error('Web deployment metadata unavailable');
      return response.json();
    }
    const deploymentId = webAliasDeploymentId(config, await metadata(`/v4/aliases/${host}`));
    verifyWebDeployment(config, await metadata(`/v13/deployments/${deploymentId}`), deploymentId);
    const home = await fetch(config.WEB_ORIGIN, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (!home.ok || !home.headers.get('content-type')?.includes('text/html'))
      throw new Error('Web smoke check failed');
    await verifyApiHealth(config.WEB_ORIGIN);
    const ledger = await fetch(`${config.WEB_ORIGIN}/api/v1/ledger`, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (ledger.status !== 401 || !ledger.headers.get('content-type')?.includes('application/json'))
      throw new Error('API authorization smoke check failed');
    return;
  }
  throw new Error('Unsupported release operation');
}

await main().catch((error: unknown) => {
  // CLI/API payloads and configuration values can contain secrets.
  console.error(
    'Release preparation failed; check trusted project, SHA, environment and build settings.',
  );
  console.error(
    previewFailureDiagnostic(
      stage,
      stage === 'deployment-output.parse' && error instanceof Error ? error.cause : error,
    ),
  );
  process.exitCode = 1;
});
