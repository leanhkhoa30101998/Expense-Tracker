import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readPreviewEnv } from './env.js';
import { PreviewControlPlane } from './preview-api.js';
import { previewFailureDiagnostic } from './preview-diagnostics.js';
import {
  createPreviewOutput,
  inspectPreviewArtifact,
  packPreviewArtifact,
} from './preview-files.js';
import { previewMigrationFiles, verifyAppliedPreviewMigrations } from './preview-migrations.js';
import {
  previewFunctionConfig,
  publicPreviewConfiguration,
  verifyPreviewBranch,
  verifyPreviewDeployment,
  verifyPreviewManifest,
  verifyPreviewPR,
  verifyPreviewCommand,
} from './preview.js';

const base = {
  PREVIEW_ACTION: 'deploy',
  PREVIEW_PR_NUMBER: '42',
  PREVIEW_SHA: 'a'.repeat(40),
  PREVIEW_VERCEL_ORG_ID: 'team_Example',
  PREVIEW_API_PROJECT_ID: 'prj_PreviewApi',
  PREVIEW_WEB_PROJECT_ID: 'prj_PreviewWeb',
  PRODUCTION_API_PROJECT_ID: 'prj_ProductionApi',
  PRODUCTION_WEB_PROJECT_ID: 'prj_ProductionWeb',
  PRODUCTION_API_ORIGIN: 'https://production-api.vercel.app',
  PRODUCTION_WEB_ORIGIN: 'https://production-web.vercel.app',
  PREVIEW_WEB_HOST_PREFIX: 'expense-preview',
  NEON_PREVIEW_PROJECT_ID: 'preview-project',
  NEON_PREVIEW_PARENT_ID: 'br-parent',
  NEON_PRODUCTION_PROJECT_ID: 'production-project',
  NEON_PREVIEW_DATABASE: 'expense_tracker',
  NEON_PREVIEW_ROLE: 'expense_tracker_owner',
  PREVIEW_GOOGLE_CLIENT_IDS: 'public-client',
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_RUN_ID: '123',
  GITHUB_SHA: 'b'.repeat(40),
  GITHUB_REF: 'refs/heads/main',
  GITHUB_ACTIONS: 'true',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
};
const config = () => readPreviewEnv(base);
const branch = {
  id: 'br-pr42',
  project_id: 'preview-project',
  parent_id: 'br-parent',
  name: 'pr-42',
  default: false,
};
const pr = {
  number: 42,
  state: 'open',
  head: { sha: base.PREVIEW_SHA, repo: { full_name: 'owner/repo' } },
  base: { ref: 'main', repo: { full_name: 'owner/repo' } },
};
const deployment = {
  id: 'dpl_Example',
  url: 'preview-api-sha.vercel.app',
  target: null,
  projectId: 'prj_PreviewApi',
  readyState: 'READY',
  meta: {
    previewPr: '42',
    previewSha: base.PREVIEW_SHA,
    previewRepository: 'owner/repo',
    previewComponent: 'api',
  },
};
const functionConfig = {
  handler: 'apps/api/src/app.js',
  runtime: 'nodejs22.x',
  launcherType: 'Nodejs',
  environment: {},
};
const directories: string[] = [];
async function directory() {
  const path = await mkdtemp(join(tmpdir(), 'expense-preview-test-'));
  directories.push(path);
  return pathToFileURL(path + '/');
}
async function artifact() {
  const root = await directory();
  const files = {
    'manifest.json': JSON.stringify({ version: 1, pr: '42', sha: base.PREVIEW_SHA, run: '123' }),
    'api/functions/index.func/.vc-config.json': JSON.stringify(functionConfig),
    'api/functions/index.func/apps/api/src/app.js': 'export default function handler() {}',
    'web/index.html': '<html>preview</html>',
  };
  for (const [path, text] of Object.entries(files)) {
    const file = new URL(path, root);
    await mkdir(new URL('./', file), { recursive: true });
    await writeFile(file, text);
  }
  return root;
}
afterEach(async () => {
  for (const path of directories.splice(0)) {
    const child = relative(resolve(tmpdir()), resolve(path));
    if (
      child.startsWith('..') ||
      isAbsolute(child) ||
      !basename(path).startsWith('expense-preview-test-')
    )
      throw new Error('Unsafe test cleanup');
    await rm(path, { recursive: true, force: true });
  }
});

describe('preview identity and credential boundary', () => {
  it('retains refused control-plane status without reading or reflecting private response data', async () => {
    const credentialed = readPreviewEnv({ ...base, NEON_PREVIEW_API_KEY: 'private-key' });
    const response = new Response('private-response-body', { status: 409 });
    const body = vi.spyOn(response, 'json');
    const api = new PreviewControlPlane(
      credentialed,
      vi.fn<typeof fetch>().mockResolvedValue(response),
    );
    const error: unknown = await api
      .neon('/private/path', 'POST', { private: 'body' })
      .catch((e: unknown) => e);
    expect(previewFailureDiagnostic('api.branch-role', error)).toEqual({
      stage: 'api.branch-role',
      kind: 'http',
      service: 'neon',
      method: 'POST',
      status: 409,
    });
    expect(body).not.toHaveBeenCalled();
    expect(JSON.stringify(previewFailureDiagnostic('api.branch-role', error))).not.toContain(
      'private',
    );
  });
  it('refuses a deploy command in a cleanup lifecycle before any control-plane operation', () => {
    expect(() => verifyPreviewCommand(config(), 'deploy-api')).not.toThrow();
    expect(() => verifyPreviewCommand(config(), 'cleanup')).toThrow('lifecycle');
    expect(() =>
      verifyPreviewCommand(readPreviewEnv({ ...base, PREVIEW_ACTION: 'cleanup' }), 'deploy-api'),
    ).toThrow('lifecycle');
  });
  it('passes only public configuration to the uncredentialed build and rejects injected credentials', () => {
    const withSecrets = readPreviewEnv({
      ...base,
      VERCEL_PREVIEW_API_TOKEN: 'private-token',
      NEON_PREVIEW_API_KEY: 'private-key',
      GITHUB_TOKEN: 'private-github',
    });
    const serialized = publicPreviewConfiguration(withSecrets);
    expect(serialized).not.toContain('private-');
    expect(readPreviewEnv({ PREVIEW_CONFIGURATION: serialized })).toEqual(config());
    expect(() =>
      readPreviewEnv({
        PREVIEW_CONFIGURATION: JSON.stringify({
          ...base,
          VERCEL_PREVIEW_API_TOKEN: 'private-token',
        }),
      }),
    ).toThrow('PREVIEW_CONFIGURATION');
  });
  it.each([
    { PREVIEW_API_PROJECT_ID: 'prj_ProductionApi' },
    { PREVIEW_WEB_PROJECT_ID: 'prj_PreviewApi' },
    { NEON_PREVIEW_PROJECT_ID: 'production-project' },
    { GITHUB_REF: 'refs/heads/feature' },
    { GITHUB_EVENT_NAME: 'pull_request_target' },
    { PREVIEW_SHA: 'main' },
  ])('refuses unsafe configuration %j', (overrides) => {
    expect(() => readPreviewEnv({ ...base, ...overrides })).toThrow();
  });
  it('requires the approved same-repository open PR head; cleanup requires closed state', () => {
    expect(() => verifyPreviewPR(config(), pr)).not.toThrow();
    for (const bad of [
      { ...pr, state: 'closed' },
      { ...pr, head: { ...pr.head, sha: 'c'.repeat(40) } },
      { ...pr, head: { ...pr.head, repo: { full_name: 'fork/repo' } } },
    ])
      expect(() => verifyPreviewPR(config(), bad)).toThrow();
    expect(() =>
      verifyPreviewPR(
        readPreviewEnv({
          ...base,
          PREVIEW_ACTION: 'cleanup',
          GITHUB_EVENT_NAME: 'pull_request_target',
        }),
        { ...pr, state: 'closed' },
      ),
    ).not.toThrow();
  });
  it('rejects production/default/wrong-parent branches and unrelated deployment cleanup', () => {
    expect(verifyPreviewBranch(config(), branch).id).toBe('br-pr42');
    for (const bad of [
      { ...branch, default: true },
      { ...branch, project_id: 'production-project' },
      { ...branch, parent_id: 'br-production' },
      { ...branch, name: 'pr-43' },
    ])
      expect(() => verifyPreviewBranch(config(), bad)).toThrow();
    expect(verifyPreviewDeployment(config(), deployment, 'api').id).toBe('dpl_Example');
    for (const bad of [
      { ...deployment, target: 'production' },
      { ...deployment, projectId: 'prj_ProductionApi' },
      { ...deployment, meta: { ...deployment.meta, previewPr: '43' } },
    ])
      expect(() => verifyPreviewDeployment(config(), bad, 'api', false)).toThrow();
    expect(() =>
      verifyPreviewManifest(config(), {
        version: 1,
        pr: '42',
        sha: base.PREVIEW_SHA,
        run: 'other',
      }),
    ).toThrow();
  });
  it('rejects a working team token with cross-project access and fails closed on network ambiguity', async () => {
    const credentialed = readPreviewEnv({ ...base, VERCEL_PREVIEW_API_TOKEN: 'preview-only' });
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ id: 'prj_PreviewApi', accountId: 'team_Example', nodeVersion: '22.x' }),
      )
      .mockResolvedValueOnce(new Response('', { status: 403 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));
    await expect(
      new PreviewControlPlane(credentialed, request).checkVercelScope('api'),
    ).rejects.toThrow('another project');
    const isolated = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ id: 'prj_PreviewApi', accountId: 'team_Example', nodeVersion: '22.x' }),
      )
      .mockResolvedValue(new Response('', { status: 403 }));
    await expect(
      new PreviewControlPlane(credentialed, isolated).checkVercelScope('api'),
    ).resolves.toBeUndefined();
    expect(isolated).toHaveBeenCalledTimes(4);
  });
  it('creates branch-local PR credentials once, reuses them on retries, and rejects inherited roles', async () => {
    const api = new PreviewControlPlane(config());
    const role = 'expense_tracker_owner_pr_42';
    const request = vi
      .spyOn(api, 'neon')
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ role: { name: role } });
    await expect(api.branchRole('br-pr42')).resolves.toBe(role);
    expect(request.mock.calls[3]).toEqual([
      '/projects/preview-project/branches/br-pr42/roles',
      'POST',
      { role: { name: role } },
    ]);
    request
      .mockReset()
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [{ name: role }] });
    await expect(api.branchRole('br-pr42')).resolves.toBe(role);
    expect(request).toHaveBeenCalledTimes(3);
    request
      .mockReset()
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [{ name: role }] });
    await expect(api.branchRole('br-pr42')).rejects.toThrow('inherited');
    expect(request.mock.calls.every((call) => call[1] !== 'POST')).toBe(true);
  });
  it('transfers only the verified PR database to its branch-local role and skips writes on rerun', async () => {
    const role = 'expense_tracker_owner_pr_42';
    const database = {
      name: 'expense_tracker',
      branch_id: branch.id,
      owner_name: 'expense_tracker_owner',
    };
    const api = new PreviewControlPlane(config());
    const request = vi
      .spyOn(api, 'neon')
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [{ name: role }] })
      .mockResolvedValueOnce({ database })
      .mockResolvedValueOnce({ database: { ...database, owner_name: role } })
      .mockResolvedValueOnce({ database: { ...database, owner_name: role } });
    await expect(api.branchDatabaseOwner(branch.id)).resolves.toBeUndefined();
    expect(request.mock.calls[4]).toEqual([
      '/projects/preview-project/branches/br-pr42/databases/expense_tracker',
      'PATCH',
      { database: { owner_name: role } },
    ]);
    request
      .mockReset()
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [{ name: role }] })
      .mockResolvedValueOnce({ database: { ...database, owner_name: role } });
    await expect(api.branchDatabaseOwner(branch.id)).resolves.toBeUndefined();
    expect(request.mock.calls.every((call) => call[1] !== 'PATCH')).toBe(true);
  });
  it.each([
    { branch_id: 'br-parent' },
    { name: 'other_database' },
    { owner_name: 'foreign_owner' },
  ])('refuses a database mismatch before owner mutation %j', async (overrides) => {
    const api = new PreviewControlPlane(config());
    const request = vi
      .spyOn(api, 'neon')
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [{ name: 'expense_tracker_owner_pr_42' }] })
      .mockResolvedValueOnce({
        database: {
          name: 'expense_tracker',
          branch_id: branch.id,
          owner_name: 'expense_tracker_owner',
          ...overrides,
        },
      });
    await expect(api.branchDatabaseOwner(branch.id)).rejects.toThrow();
    expect(request.mock.calls.every((call) => call[1] !== 'PATCH')).toBe(true);
  });
  it.each([
    { id: 'br-other' },
    { project_id: 'production-project' },
    { parent_id: 'br-production' },
    { default: true },
    { protected: true },
    { name: 'pr-43' },
  ])('refuses owner changes outside the exact unprotected PR branch %j', async (overrides) => {
    const api = new PreviewControlPlane(config());
    const request = vi
      .spyOn(api, 'neon')
      .mockResolvedValue({ branch: { ...branch, ...overrides } });
    await expect(api.branchDatabaseOwner(branch.id)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])(
    'refuses inherited or missing PR owner role before mutation (%s)',
    async (inherited) => {
      const role = { name: 'expense_tracker_owner_pr_42' };
      const api = new PreviewControlPlane(config());
      const request = vi
        .spyOn(api, 'neon')
        .mockResolvedValueOnce({ branch })
        .mockResolvedValueOnce({ roles: inherited ? [role] : [] })
        .mockResolvedValueOnce({ roles: [] });
      await expect(api.branchDatabaseOwner(branch.id)).rejects.toThrow('branch-local');
      expect(request.mock.calls.every((call) => call[1] !== 'PATCH')).toBe(true);
    },
  );
  it.each(['patch', 'readback'])('rejects an unverified owner update at %s', async (failure) => {
    const role = 'expense_tracker_owner_pr_42';
    const database = {
      name: 'expense_tracker',
      branch_id: branch.id,
      owner_name: 'expense_tracker_owner',
    };
    const api = new PreviewControlPlane(config());
    vi.spyOn(api, 'neon')
      .mockResolvedValueOnce({ branch })
      .mockResolvedValueOnce({ roles: [] })
      .mockResolvedValueOnce({ roles: [{ name: role }] })
      .mockResolvedValueOnce({ database })
      .mockResolvedValueOnce({
        database: { ...database, owner_name: failure === 'patch' ? 'foreign' : role },
      })
      .mockResolvedValueOnce({ database });
    await expect(api.branchDatabaseOwner(branch.id)).rejects.toThrow('not verified');
  });
});

describe('PR artifacts remain data in credentialed jobs', () => {
  it('regenerates routing without importing the PR handler and binds web to its own API', async () => {
    const input = await artifact();
    await writeFile(
      new URL('api/functions/index.func/apps/api/src/app.js', input),
      'throw new Error("must-not-execute-in-deploy-job");',
    );
    const apiRoot = await directory();
    await createPreviewOutput(config(), apiRoot, input, 'api');
    expect(
      JSON.parse(await readFile(new URL('.vercel/output/config.json', apiRoot), 'utf8')),
    ).toEqual({ version: 3, routes: [{ src: '/.*', dest: '/index' }] });
    const webRoot = await directory();
    await createPreviewOutput(
      config(),
      webRoot,
      input,
      'web',
      'https://preview-api-sha.vercel.app',
    );
    const output = JSON.parse(
      await readFile(new URL('.vercel/output/config.json', webRoot), 'utf8'),
    ) as { routes: { dest?: string }[] };
    expect(output.routes[0]?.dest).toBe('https://preview-api-sha.vercel.app/api/$1');
    expect(output.routes[2]?.dest).toBe('/index.html');
  });
  it('refuses amended/removed/failed migrations already present in the preview DB', () => {
    const bytes = Buffer.from('CREATE TABLE example(id INT);');
    const name = '20261208082204_init';
    const files = new Map([[`migrations/${name}/migration.sql`, bytes]]);
    const row = {
      name,
      checksum: createHash('sha256').update(bytes).digest('hex'),
      finished: true,
      rolledBack: false,
    };
    expect(() => verifyAppliedPreviewMigrations(files, [row])).not.toThrow();
    expect(() => verifyAppliedPreviewMigrations(new Map(), [row])).toThrow('recreate');
    expect(() =>
      verifyAppliedPreviewMigrations(
        new Map([[`migrations/${name}/migration.sql`, Buffer.from('changed SQL')]]),
        [row],
      ),
    ).toThrow('changed');
    expect(() => verifyAppliedPreviewMigrations(files, [{ ...row, finished: false }])).toThrow(
      'failed',
    );
  });
  it('accepts the expected function, strips provider routing and pins Singapore', async () => {
    const root = await artifact();
    expect(await inspectPreviewArtifact(config(), root)).toMatchObject({
      regions: ['sin1'],
      environment: {},
    });
    expect(() =>
      previewFunctionConfig({ ...functionConfig, environment: { DATABASE_URL: 'private' } }),
    ).toThrow();
    expect(() =>
      previewFunctionConfig({ ...functionConfig, customRuntime: 'execute me' }),
    ).toThrow();
  });
  it.each(['web/.env', 'api/functions/extra.func/index.js', 'api/config.json'])(
    'rejects extra configuration/function/environment file %s',
    async (path) => {
      const root = await artifact();
      const file = new URL(path, root);
      await mkdir(new URL('./', file), { recursive: true });
      await writeFile(file, '{}');
      await expect(inspectPreviewArtifact(config(), root)).rejects.toThrow();
    },
  );
  it('rejects embedded production targets, apparent credentials and filesystem links', async () => {
    const root = await artifact();
    await writeFile(new URL('web/index.html', root), base.PRODUCTION_API_ORIGIN);
    await expect(inspectPreviewArtifact(config(), root)).rejects.toThrow('production origin');
    await writeFile(new URL('web/index.html', root), 'vcp_' + 'a'.repeat(25));
    await expect(inspectPreviewArtifact(config(), root)).rejects.toThrow('credential');
    await writeFile(new URL('web/index.html', root), '<html>safe</html>');
    await symlink(await directory(), new URL('web/escape', root), 'junction');
    await expect(inspectPreviewArtifact(config(), root)).rejects.toThrow('path/link');
  });
  it('refuses to pack a web dist link outside the PR checkout', async () => {
    const source = await directory();
    await mkdir(new URL('.vercel/output/functions/index.func/', source), { recursive: true });
    await mkdir(new URL('apps/web/', source), { recursive: true });
    await symlink(await directory(), new URL('apps/web/dist', source), 'junction');
    await expect(
      packPreviewArtifact(config(), source, new URL('artifact/', source)),
    ).rejects.toThrow('escapes source');
  });
  it('fetches schema/SQL by immutable Git blob and rejects edited historical migrations or symlinks', async () => {
    const schema = Buffer.from('datasource db { provider = "postgresql" }');
    const sql = Buffer.from('CREATE TABLE example(id INT);');
    const blob = (bytes: Buffer) => ({
      sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),
      size: bytes.length,
      encoding: 'base64',
      content: bytes.toString('base64'),
    });
    const schemaBlob = blob(schema),
      sqlBlob = blob(sql);
    const entries = [
      { path: 'apps/api/prisma/schema.prisma', sha: schemaBlob.sha, type: 'blob', mode: '100644' },
      {
        path: 'apps/api/prisma/migrations/20261208082204_init/migration.sql',
        sha: sqlBlob.sha,
        type: 'blob',
        mode: '100644',
      },
    ];
    const api = new PreviewControlPlane(config());
    const request = vi
      .spyOn(api, 'github')
      .mockResolvedValueOnce({ truncated: false, tree: entries })
      .mockResolvedValueOnce({ truncated: false, tree: entries })
      .mockResolvedValueOnce(schemaBlob)
      .mockResolvedValueOnce(sqlBlob);
    const files = await previewMigrationFiles(api);
    expect(files.get('migrations/20261208082204_init/migration.sql')).toEqual(sql);
    request
      .mockReset()
      .mockResolvedValueOnce({ truncated: false, tree: entries })
      .mockResolvedValueOnce({ truncated: false, tree: [{ ...entries[1], sha: 'different' }] });
    await expect(previewMigrationFiles(api)).rejects.toThrow('preserve');
    request
      .mockReset()
      .mockResolvedValueOnce({ truncated: false, tree: [{ ...entries[0], mode: '120000' }] })
      .mockResolvedValueOnce({ truncated: false, tree: [] });
    await expect(previewMigrationFiles(api)).rejects.toThrow('regular');
  });
  it('keeps PR checkout in the no-environment build job and cleanup restricted to main/closed events', () => {
    const text = readFileSync(
      new URL('../../../../.github/workflows/preview.yml', import.meta.url),
      'utf8',
    );
    const build = text.slice(text.indexOf('  build:'), text.indexOf('  api:'));
    expect(build).not.toContain('secrets.');
    expect(build).not.toContain('environment: api-preview');
    expect(build).toContain('path: source');
    expect(text).toContain('types: [closed]');
    expect(text).toContain("if: github.ref == 'refs/heads/main'");
    expect(text).not.toContain('api-production');
    expect(text).not.toContain('--prod');
    expect(text.match(/ref: \$\{\{ inputs.sha \}\}/g)).toHaveLength(1);
  });
  it('sets synthetic GitHub context on the no-secret pack child instead of reserved step env', () => {
    const text = readFileSync(
      new URL('../../../../.github/workflows/ci.yml', import.meta.url),
      'utf8',
    );
    const pack = text.slice(
      text.indexOf('      - name: Pack and inspect real standalone output'),
      text.indexOf('      - run: pnpm exec tsx apps/api/src/release.ts prepare-web'),
    );
    expect(pack).toMatch(
      /env GITHUB_REF=refs\/heads\/main GITHUB_EVENT_NAME=workflow_dispatch\s+pnpm exec tsx apps\/api\/src\/preview.ts pack \./,
    );
    expect(pack).not.toMatch(/^\s+GITHUB_(?:REF|EVENT_NAME):/m);
    expect(pack).not.toContain('secrets.');
    // The actual cloud path still refuses a PR or push context.
    expect(() =>
      readPreviewEnv({
        ...base,
        GITHUB_REF: 'refs/pull/13/merge',
        GITHUB_EVENT_NAME: 'pull_request',
      }),
    ).toThrow();
  });
});
