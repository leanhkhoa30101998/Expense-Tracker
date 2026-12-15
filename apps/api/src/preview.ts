import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { Client } from 'pg';

import { readPreviewEnv } from './config/env.js';
import { parseDeploymentOutput } from './config/deployment-output.js';
import { PreviewPrismaError, previewFailureDiagnostic } from './config/preview-diagnostics.js';
import { authorizeMigration } from './config/migration-guard.js';
import { readMigrationEnv } from './config/env.js';
import { PreviewControlPlane } from './config/preview-api.js';
import {
  createPreviewOutput,
  packPreviewArtifact,
  previewArtifactRoot,
} from './config/preview-files.js';
import {
  previewMigrationFiles,
  verifyAppliedPreviewMigrations,
  type AppliedPreviewMigration,
} from './config/preview-migrations.js';
import {
  previewMetadata,
  previewWebOrigin,
  publicPreviewConfiguration,
  verifyPreviewDeployment,
  verifyPreviewCommand,
} from './config/preview.js';
import { safeReleaseWorkspace } from './config/release-workspace.js';
import { assertNoBuildSecrets, verifyApiHealth } from './config/release.js';

const root = new URL('../../../', import.meta.url);
let stage = 'configuration';

async function main() {
  const config = readPreviewEnv();
  const api = new PreviewControlPlane(config);
  stage = 'command';
  const command = process.argv[2];
  verifyPreviewCommand(config, command);
  async function output(key: string, value: string) {
    if (!process.env.GITHUB_OUTPUT || /[\r\n]/.test(value))
      throw new Error('Expected a workflow output destination.');
    await appendFile(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
  async function cli(args: string[], additions: Record<string, string> = {}, prisma = false) {
    const environment = { ...process.env };
    for (const key of Object.keys(environment))
      if (/(?:TOKEN|KEY|SECRET|DATABASE_URL|DIRECT_URL)/.test(key)) delete environment[key];
    const result = await new Promise<string>((done, reject) => {
      const child = spawn('pnpm', args, {
        cwd: fileURLToPath(root),
        env: { ...environment, ...additions },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (data: Buffer) => {
        stdout += data.toString();
        if (stdout.length > 1_000_000) child.kill();
      });
      child.stderr.on('data', (data: Buffer) => {
        if (prisma) stderr = (stderr + data.toString()).slice(-65_536);
      });
      child.once('error', reject);
      child.once('exit', (code) =>
        code === 0
          ? done(stdout.trim())
          : reject(
              prisma ? new PreviewPrismaError(stderr, code) : new Error('Preview tool failed.'),
            ),
      );
    });
    return result;
  }
  if (command === 'resolve') {
    await api.checkPR();
    await api.checkVercelScope('api');
    await api.checkVercelScope('web');
    await api.checkNeonScope();
    await output('configuration', publicPreviewConfiguration(config));
    await output('web_origin', previewWebOrigin(config));
    await output('google_client_id', process.env.VITE_GOOGLE_CLIENT_ID ?? '');
    return;
  }
  if (command === 'prepare-build' || command === 'pack') {
    stage = 'build-environment';
    assertNoBuildSecrets(process.env);
    if (
      config.VERCEL_PREVIEW_API_TOKEN ||
      config.VERCEL_PREVIEW_WEB_TOKEN ||
      config.NEON_PREVIEW_API_KEY ||
      process.env.DATABASE_URL ||
      process.env.DIRECT_URL ||
      process.env.JWT_SECRET ||
      process.env.VERCEL_TOKEN
    )
      throw new Error('PR build must not receive deployment/database credentials.');
    const source = pathToFileURL(resolve(process.argv[3] ?? '.') + sep);
    stage = 'build-workspace';
    await safeReleaseWorkspace(source);
    if (command === 'pack') {
      await packPreviewArtifact(config, source, previewArtifactRoot(source), (phase) => {
        stage = phase;
      });
      console.log(
        'Preview artifact packed and inspected from standalone API and static web output; no cloud operation.',
      );
      return;
    }
    await mkdir(new URL('.vercel/', source), { recursive: true });
    await writeFile(
      new URL('.vercel/project.json', source),
      JSON.stringify({
        orgId: config.PREVIEW_VERCEL_ORG_ID,
        projectId: config.PREVIEW_API_PROJECT_ID,
        settings: {
          rootDirectory: 'apps/api',
          framework: 'fastify',
          nodeVersion: '22.x',
          installCommand: '',
          sourceFilesOutsideRootDirectory: true,
        },
      }),
      { flag: 'wx' },
    );
    return;
  }
  stage = 'runtime-workspace';
  await safeReleaseWorkspace(root);
  stage = 'runtime-pr';
  await api.checkPR();
  if (command === 'deploy-api') {
    stage = 'api.vercel-scope';
    await api.checkVercelScope('api');
    stage = 'api.neon-scope';
    await api.checkNeonScope();
    stage = 'api.artifact';
    await createPreviewOutput(config, root, previewArtifactRoot(root), 'api');
    stage = 'api.branch';
    const branch = await api.branch(true);
    if (!branch) throw new Error('Missing preview branch.');
    const neonBase = `/projects/${config.NEON_PREVIEW_PROJECT_ID}`;
    // New branch-local credentials; reruns reuse the same role without invalidating the old API.
    stage = 'api.branch-role';
    const role = await api.branchRole(branch.id);
    stage = 'api.database-owner';
    await api.branchDatabaseOwner(branch.id);
    stage = 'api.endpoints';
    const endpoints = z
      .object({
        endpoints: z.array(z.object({ id: z.string(), branch_id: z.string(), type: z.string() })),
      })
      .parse(await api.neon(`${neonBase}/branches/${branch.id}/endpoints`));
    const endpoint = endpoints.endpoints.find(
      (item) => item.type === 'read_write' && item.branch_id === branch.id,
    );
    if (!endpoint) throw new Error('Missing preview write endpoint.');
    const query = new URLSearchParams({
      branch_id: branch.id,
      endpoint_id: endpoint.id,
      database_name: config.NEON_PREVIEW_DATABASE,
      role_name: role,
    });
    async function connection(pooled: boolean) {
      const result = z
        .object({ uri: z.string() })
        .parse(await api.neon(`${neonBase}/connection_uri?${query.toString()}&pooled=${pooled}`));
      const url = new URL(result.uri);
      url.searchParams.set('sslmode', 'require');
      return url.toString();
    }
    stage = 'api.connection-pooled';
    const database = await connection(true);
    stage = 'api.connection-direct';
    const direct = await connection(false);
    stage = 'api.migration-identity';
    await authorizeMigration(
      readMigrationEnv({
        ...process.env,
        DATABASE_URL: database,
        DIRECT_URL: direct,
        MIGRATION_TARGET: 'preview',
        PR_NUMBER: config.PREVIEW_PR_NUMBER,
        NEON_API_KEY: config.NEON_PREVIEW_API_KEY,
        NEON_PROJECT_ID: config.NEON_PREVIEW_PROJECT_ID,
        NEON_BRANCH_ID: branch.id,
        NEON_ENDPOINT_ID: endpoint.id,
      }),
    );
    stage = 'api.migration-files';
    const files = await previewMigrationFiles(api);
    const history = new Client({
      connectionString: direct,
      connectionTimeoutMillis: 15_000,
      statement_timeout: 15_000,
    });
    try {
      stage = 'api.database-connect';
      await history.connect();
      stage = 'api.database-history';
      const identity = await history.query<{
        name: string;
        role: string;
        canCreate: boolean;
        migrations: string | null;
      }>(
        `SELECT current_database()::text AS name, current_user::text AS role,
         has_schema_privilege(current_user, 'public', 'CREATE') AS "canCreate",
         to_regclass('public._prisma_migrations')::text AS migrations`,
      );
      if (
        identity.rows[0]?.name !== config.NEON_PREVIEW_DATABASE ||
        identity.rows[0].role !== role ||
        !identity.rows[0].canCreate
      )
        throw new Error('Wrong preview database role or schema permission.');
      if (identity.rows[0].migrations) {
        const applied = await history.query<AppliedPreviewMigration>(
          'SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS "rolledBack" FROM public._prisma_migrations',
        );
        verifyAppliedPreviewMigrations(files, applied.rows);
      }
    } finally {
      await history.end();
    }
    stage = 'api.schema-write';
    const directory = new URL('node_modules/preview-schema/', root);
    await mkdir(directory);
    for (const [path, bytes] of files) {
      const destination = new URL(path, directory);
      await mkdir(dirname(fileURLToPath(destination)), { recursive: true });
      await writeFile(destination, bytes);
    }
    await writeFile(
      new URL('node_modules/preview-state.json', root),
      JSON.stringify({ branch: branch.id, endpoint: endpoint.id }),
    );
    stage = 'api.migrate';
    await cli(
      [
        '--filter',
        'api',
        'exec',
        'prisma',
        'migrate',
        'deploy',
        '--config',
        'src/config/prisma-preview.config.ts',
      ],
      {
        DATABASE_URL: database,
        DIRECT_URL: direct,
        NEON_PREVIEW_API_KEY: config.NEON_PREVIEW_API_KEY ?? '',
        GITHUB_TOKEN: config.GITHUB_TOKEN ?? '',
      },
      true,
    );
    stage = 'api.prepublish-pr';
    await api.checkPR();
    stage = 'api.publish';
    const result = await cli(
      [
        'dlx',
        'vercel@65.0.0',
        'deploy',
        '--prebuilt',
        '--yes',
        '--json',
        '--project',
        config.PREVIEW_API_PROJECT_ID,
        '--regions',
        'sin1',
        ...Object.entries(previewMetadata(config, 'api')).flatMap(([key, value]) => [
          '--meta',
          `${key}=${value}`,
        ]),
        ...['DATABASE_URL', 'JWT_SECRET', 'GOOGLE_CLIENT_IDS', 'WEB_ORIGIN', 'NODE_ENV'].flatMap(
          (key) => ['--env', key],
        ),
      ],
      {
        VERCEL_TOKEN: config.VERCEL_PREVIEW_API_TOKEN ?? '',
        DATABASE_URL: database,
        JWT_SECRET: randomBytes(48).toString('base64url'),
        GOOGLE_CLIENT_IDS: config.PREVIEW_GOOGLE_CLIENT_IDS,
        WEB_ORIGIN: previewWebOrigin(config),
        NODE_ENV: 'production',
      },
    );
    stage = 'api.output-parse';
    const emitted = parseDeploymentOutput(result, 'preview');
    stage = 'api.deployment-identity';
    const deployment = verifyPreviewDeployment(
      config,
      await api.vercel('api', `/v13/deployments/${emitted.id}`),
      'api',
    );
    if (deployment.id !== emitted.id || `https://${deployment.url}` !== emitted.url)
      throw new Error('Preview CLI/API deployment identity mismatch.');
    stage = 'api.health';
    await verifyApiHealth(`https://${deployment.url}`);
    stage = 'api.workflow-output';
    await output('api_origin', emitted.url);
    return;
  }
  if (command === 'deploy-web') {
    await api.checkVercelScope('web');
    await api.checkVercelScope('api');
    const apiOrigin = config.PREVIEW_API_DEPLOYMENT_URL;
    if (!apiOrigin) throw new Error('Missing preview API URL.');
    // API-only token is used for its own immutable deployment verification, never for web publish.
    const deployment = verifyPreviewDeployment(
      config,
      await api.vercel('api', `/v13/deployments/${new URL(apiOrigin).hostname}`),
      'api',
    );
    if (`https://${deployment.url}` !== apiOrigin) throw new Error('Preview API origin mismatch.');
    await verifyApiHealth(apiOrigin);
    await createPreviewOutput(config, root, previewArtifactRoot(root), 'web', apiOrigin);
    const result = await cli(
      [
        'dlx',
        'vercel@65.0.0',
        'deploy',
        '--prebuilt',
        '--yes',
        '--json',
        '--project',
        config.PREVIEW_WEB_PROJECT_ID,
        ...Object.entries(previewMetadata(config, 'web')).flatMap(([key, value]) => [
          '--meta',
          `${key}=${value}`,
        ]),
      ],
      { VERCEL_TOKEN: config.VERCEL_PREVIEW_WEB_TOKEN ?? '' },
    );
    const emitted = parseDeploymentOutput(result, 'preview');
    const web = verifyPreviewDeployment(
      config,
      await api.vercel('web', `/v13/deployments/${emitted.id}`),
      'web',
    );
    if (web.id !== emitted.id || `https://${web.url}` !== emitted.url)
      throw new Error('Preview CLI/API deployment identity mismatch.');
    await api.checkPR();
    await api.vercel('web', `/v2/deployments/${web.id}/aliases`, 'POST', {
      alias: new URL(previewWebOrigin(config)).hostname,
    });
    await output('web_origin', previewWebOrigin(config));
    return;
  }
  if (command === 'cleanup') {
    if (config.PREVIEW_ACTION !== 'cleanup') throw new Error('Cleanup requires a closed PR.');
    for (const component of ['api', 'web'] as const) {
      await api.checkVercelScope(component);
      const project =
        component === 'api' ? config.PREVIEW_API_PROJECT_ID : config.PREVIEW_WEB_PROJECT_ID;
      let until = '';
      for (let page = 0; page < 20; page++) {
        const listing = z
          .object({
            deployments: z.array(z.object({ uid: z.string() })),
            pagination: z.object({ next: z.number().nullable() }),
          })
          .parse(
            await api.vercel(component, `/v6/deployments?projectId=${project}&limit=100${until}`),
          );
        for (const item of listing.deployments) {
          const value: unknown = await api.vercel(component, `/v13/deployments/${item.uid}`);
          const marker = z
            .object({
              meta: z
                .object({
                  previewPr: z.string().optional(),
                  previewRepository: z.string().optional(),
                })
                .optional(),
            })
            .parse(value);
          if (
            marker.meta?.previewPr !== config.PREVIEW_PR_NUMBER ||
            marker.meta.previewRepository !== config.GITHUB_REPOSITORY
          )
            continue;
          const owned = verifyPreviewDeployment(config, value, component, false);
          await api.checkPR();
          if (component === 'web') {
            const aliases = z.object({ alias: z.array(z.string()).optional() }).parse(value);
            const host = new URL(previewWebOrigin(config)).hostname;
            if (aliases.alias?.includes(host)) {
              const alias = z
                .object({ uid: z.string(), projectId: z.string(), deploymentId: z.string() })
                .parse(await api.vercel('web', `/v4/aliases/${host}`));
              if (
                alias.projectId !== config.PREVIEW_WEB_PROJECT_ID ||
                alias.deploymentId !== owned.id
              )
                throw new Error('Alias ownership mismatch.');
              await api.vercel('web', `/v2/aliases/${alias.uid}`, 'DELETE');
            }
          }
          await api.vercel(component, `/v13/deployments/${owned.id}`, 'DELETE');
        }
        if (!listing.pagination.next) break;
        if (page === 19)
          throw new Error('Cleanup pagination limit reached; retry with owner review.');
        until = `&until=${listing.pagination.next}`;
      }
    }
    await api.checkNeonScope();
    const branch = await api.branch(false);
    await api.checkPR();
    if (branch)
      await api.neon(`/projects/${config.NEON_PREVIEW_PROJECT_ID}/branches/${branch.id}`, 'DELETE');
    return;
  }
  throw new Error('Unknown preview command.');
}

await main().catch((error: unknown) => {
  console.error(JSON.stringify(previewFailureDiagnostic(stage, error)));
  console.error(
    'Preview operation stopped: verify approval, immutable PR, artifact, scope and free quota.',
  );
  process.exitCode = 1;
});
