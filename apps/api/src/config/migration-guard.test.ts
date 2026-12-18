import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { readMigrationEnv } from './env.js';
import { authorizeMigration } from './migration-guard.js';

const base = {
  MIGRATION_TARGET: 'preview',
  DATABASE_URL:
    'postgresql://user:private-password@ep-preview-pooler.ap-southeast-1.aws.neon.tech/app?sslmode=require',
  DIRECT_URL:
    'postgresql://user:private-password@ep-preview.ap-southeast-1.aws.neon.tech/app?sslmode=require',
  NEON_API_KEY: 'private-api-key',
  NEON_PROJECT_ID: 'project-one',
  NEON_BRANCH_ID: 'br-preview',
  NEON_ENDPOINT_ID: 'ep-preview',
  PR_NUMBER: '42',
  GITHUB_ACTIONS: 'true',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_TOKEN: 'private-github-token',
};

function controlPlane(branchOverrides = {}, endpointOverrides = {}, prOverrides = {}) {
  const responses = [
    {
      branch: {
        id: 'br-preview',
        project_id: 'project-one',
        name: 'pr-42',
        default: false,
        ...branchOverrides,
      },
    },
    {
      endpoint: {
        id: 'ep-preview',
        project_id: 'project-one',
        branch_id: 'br-preview',
        host: 'ep-preview.ap-southeast-1.aws.neon.tech',
        type: 'read_write',
        ...endpointOverrides,
      },
    },
    {
      number: 42,
      state: 'open',
      base: { ref: 'main', repo: { full_name: 'owner/repo' } },
      ...prOverrides,
    },
  ];
  return vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(Response.json(responses.shift())));
}

describe('API migration isolation', () => {
  it('accepts only the live PR branch and its own pooled/direct endpoint', async () => {
    const request = controlPlane();
    await expect(authorizeMigration(readMigrationEnv(base), request)).resolves.toBe(
      base.DIRECT_URL,
    );
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[0]?.[0]).toBe(
      'https://console.neon.tech/api/v2/projects/project-one/branches/br-preview',
    );
    expect(request.mock.calls[2]?.[0]).toBe('https://api.github.com/repos/owner/repo/pulls/42');
  });

  it('allows production only for the live default main branch without a PR', async () => {
    const config = readMigrationEnv({ ...base, MIGRATION_TARGET: 'production', PR_NUMBER: '' });
    const request = controlPlane({ name: 'main', default: true });
    await expect(authorizeMigration(config, request)).resolves.toBe(base.DIRECT_URL);
    expect(request).toHaveBeenCalledTimes(2);
    await expect(authorizeMigration(config, controlPlane())).rejects.toThrow(
      'Refusing API migration',
    );
  });

  it('allows UAT only in a separate project on the live uat branch', async () => {
    const raw = {
      ...base,
      MIGRATION_TARGET: 'uat',
      NEON_PRODUCTION_PROJECT_ID: 'project-production',
      PR_NUMBER: '',
    };
    const config = readMigrationEnv(raw);
    const request = controlPlane({ name: 'uat' });
    await expect(authorizeMigration(config, request)).resolves.toBe(base.DIRECT_URL);
    expect(request).toHaveBeenCalledTimes(2);
    await expect(
      authorizeMigration(config, controlPlane({ name: 'main', default: true })),
    ).rejects.toThrow('Refusing API migration');
    const productionProject = controlPlane({ name: 'uat' });
    await expect(
      authorizeMigration(
        readMigrationEnv({ ...raw, NEON_PRODUCTION_PROJECT_ID: base.NEON_PROJECT_ID }),
        productionProject,
      ),
    ).rejects.toThrow('Refusing API migration');
    expect(productionProject).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'main', default: true },
    { name: 'pr-43' },
    { protected: true },
    { id: 'br-other' },
    { project_id: 'project-other' },
  ])('blocks a mislabeled/production preview branch %j', async (branch) => {
    await expect(authorizeMigration(readMigrationEnv(base), controlPlane(branch))).rejects.toThrow(
      'Refusing API migration',
    );
  });

  it.each([
    { branch_id: 'br-production' },
    { host: 'ep-production.ap-southeast-1.aws.neon.tech' },
    { type: 'read_only' },
  ])('blocks an endpoint mismatch %j', async (endpoint) => {
    await expect(
      authorizeMigration(readMigrationEnv(base), controlPlane({}, endpoint)),
    ).rejects.toThrow('Refusing API migration');
  });

  it.each([
    { state: 'closed' },
    { number: 43 },
    { base: { ref: 'main', repo: { full_name: 'other/repo' } } },
  ])('blocks invalid PR control-plane metadata %j', async (pr) => {
    await expect(
      authorizeMigration(readMigrationEnv(base), controlPlane({}, {}, pr)),
    ).rejects.toThrow('Refusing API migration');
  });

  it.each([
    { DIRECT_URL: base.DIRECT_URL + '&host=production.example' },
    { DIRECT_URL: base.DIRECT_URL + '&sslmode=disable' },
    { DIRECT_URL: base.DIRECT_URL.replace('/app?', '/other?') },
    { DATABASE_URL: base.DATABASE_URL.replace('ep-preview-pooler', 'ep-production-pooler') },
    { DATABASE_URL: base.DATABASE_URL.replace('-pooler', '') },
    { DIRECT_URL: base.DIRECT_URL.replace('sslmode=require', 'sslmode=disable') },
  ])('rejects unsafe connection routing %j', async (overrides) => {
    await expect(
      authorizeMigration(readMigrationEnv({ ...base, ...overrides }), controlPlane()),
    ).rejects.toThrow('Refusing API migration');
  });

  it('fails closed for missing metadata or unavailable control planes without exposing credentials', async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error(base.DIRECT_URL));
    await expect(authorizeMigration(readMigrationEnv(base), request)).rejects.toThrow(
      /^Refusing API migration:/,
    );
    await expect(
      authorizeMigration(
        readMigrationEnv(base),
        vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 403 })),
      ),
    ).rejects.toThrow('Refusing API migration');
    expect(() => readMigrationEnv({ ...base, NEON_API_KEY: '' })).toThrow('NEON_API_KEY');
  });

  it.each([
    { GITHUB_REF: 'refs/heads/feature' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_ACTIONS: 'false' },
  ])('blocks non-release execution %j', (overrides) => {
    expect(() => readMigrationEnv({ ...base, ...overrides })).toThrow('Cấu hình môi trường');
  });

  it('keeps migration outside web builds, normal CI and Vercel builds', () => {
    for (const path of [
      '../../../../apps/web/package.json',
      '../../../../apps/api/vercel.json',
      '../../../../.github/workflows/ci.yml',
    ]) {
      const text = readFileSync(new URL(path, import.meta.url), 'utf8');
      expect(text).not.toMatch(/db:deploy|prisma migrate deploy/);
    }
    const workflow = readFileSync(
      new URL('../../../../.github/workflows/api-migrate.yml', import.meta.url),
      'utf8',
    );
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toContain('ref: ${{ needs.authorize.outputs.sha }}');
    expect(workflow).not.toContain('pull_request:');
    expect(workflow).toContain('cancel-in-progress: false');
  });
});
