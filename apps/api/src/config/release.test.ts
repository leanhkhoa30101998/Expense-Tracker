import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { readReleaseEnv } from './env.js';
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
} from './release.js';

const base = {
  RELEASE_TARGET: 'production',
  RELEASE_SHA: 'a'.repeat(40),
  VERCEL_ORG_ID: 'team_Example',
  VERCEL_API_PROJECT_ID: 'prj_Api',
  VERCEL_WEB_PROJECT_ID: 'prj_Web',
  WEB_ORIGIN: 'https://expense-web.vercel.app',
  API_DEPLOYMENT_URL: 'https://expense-api-sha.vercel.app',
};
const metadata = {
  id: 'dpl_Example',
  url: 'expense-api-sha.vercel.app',
  projectId: 'prj_Api',
  readyState: 'READY',
  target: 'production',
  meta: { releaseSha: base.RELEASE_SHA, releaseComponent: 'api' },
};

describe('production release guards and routing', () => {
  it('requires accepted evidence for the exact UAT candidate before production credentials', () => {
    const uat = readFileSync(
      new URL('../../../../.github/workflows/uat.yml', import.meta.url),
      'utf8',
    );
    const production = readFileSync(
      new URL('../../../../.github/workflows/api-migrate.yml', import.meta.url),
      'utf8',
    );
    expect(uat).toContain('environment: uat');
    expect(uat).toContain('MIGRATION_TARGET: uat');
    expect(uat).toContain('head_sha=$GITHUB_SHA');
    expect(uat).toContain('UAT deployment and smoke checks passed');
    expect(uat).not.toContain('secrets.VERCEL_TOKEN');
    expect(uat.match(/secrets\.VERCEL_UAT_API_TOKEN/g)).toHaveLength(3);
    expect(uat.match(/secrets\.VERCEL_UAT_WEB_TOKEN/g)).toHaveLength(3);
    expect(production).toContain('[[ "$UAT_ACCEPTED" == true');
    expect(production).toContain('actions/workflows/uat.yml');
    expect(production).toContain('.head_sha == $sha');
    expect(production).toContain('.name == "UAT deployment and smoke checks passed"');
    expect(production).toMatch(/release:\s+needs: authorize[\s\S]*?environment: api-production/);
  });

  it('uses separate verification credentials in UAT and retains the production token', () => {
    const config = readReleaseEnv({
      ...base,
      RELEASE_TARGET: 'uat',
      PRODUCTION_API_PROJECT_ID: 'prj_ProdApi',
      PRODUCTION_WEB_PROJECT_ID: 'prj_ProdWeb',
      PRODUCTION_WEB_ORIGIN: 'https://production-web.vercel.app',
      VERCEL_TOKEN: 'shared',
      VERCEL_UAT_API_TOKEN: 'api-only',
      VERCEL_UAT_WEB_TOKEN: 'web-only',
    });
    expect(projectVerificationTokens(config)).toEqual({ api: 'api-only', web: 'web-only' });
    expect(() =>
      projectVerificationTokens({ ...config, VERCEL_UAT_WEB_TOKEN: undefined }),
    ).toThrow();
    expect(() =>
      projectVerificationTokens({ ...config, VERCEL_UAT_WEB_TOKEN: 'api-only' }),
    ).toThrow();
    expect(projectVerificationTokens(readReleaseEnv({ ...base, VERCEL_TOKEN: 'prod' }))).toEqual({
      api: 'prod',
      web: 'prod',
    });
  });

  it('requires UAT projects and hostname to be separate from production', () => {
    const uat = {
      ...base,
      RELEASE_TARGET: 'uat',
      PRODUCTION_API_PROJECT_ID: 'prj_ProdApi',
      PRODUCTION_WEB_PROJECT_ID: 'prj_ProdWeb',
      PRODUCTION_WEB_ORIGIN: 'https://production-web.vercel.app',
    };
    expect(readReleaseEnv(uat).RELEASE_TARGET).toBe('uat');
    expect(() => readReleaseEnv({ ...uat, VERCEL_API_PROJECT_ID: 'prj_ProdWeb' })).toThrow();
    expect(() => readReleaseEnv({ ...uat, VERCEL_WEB_PROJECT_ID: 'prj_ProdApi' })).toThrow();
    expect(() => readReleaseEnv({ ...uat, WEB_ORIGIN: uat.PRODUCTION_WEB_ORIGIN })).toThrow();
    expect(() => readReleaseEnv({ ...uat, PRODUCTION_WEB_ORIGIN: undefined })).toThrow();
  });

  it('requires a ready web deployment for the expected project and commit', () => {
    const config = readReleaseEnv(base);
    const web = {
      ...metadata,
      projectId: config.VERCEL_WEB_PROJECT_ID,
      meta: { releaseSha: config.RELEASE_SHA, releaseComponent: 'web' },
    };
    const alias = {
      alias: new URL(base.WEB_ORIGIN).hostname,
      projectId: config.VERCEL_WEB_PROJECT_ID,
      deploymentId: web.id,
    };
    const id = webAliasDeploymentId(config, alias);
    expect(() => webAliasDeploymentId(config, { ...alias, projectId: 'prj_Other' })).toThrow();
    expect(() => webAliasDeploymentId(config, { ...alias, alias: 'another.vercel.app' })).toThrow();
    expect(() => webAliasDeploymentId(config, { ...alias, deploymentId: '../invalid' })).toThrow();
    expect(() => verifyWebDeployment(config, web, id)).not.toThrow();
    expect(() => verifyWebDeployment(config, { ...web, id: 'dpl_Other' }, id)).toThrow();
    expect(() => verifyWebDeployment(config, { ...web, projectId: 'prj_Other' }, id)).toThrow();
    expect(() => verifyWebDeployment(config, { ...web, readyState: 'ERROR' }, id)).toThrow();
    expect(() =>
      verifyWebDeployment(
        config,
        { ...web, meta: { ...web.meta, releaseSha: 'b'.repeat(40) } },
        id,
      ),
    ).toThrow();
  });

  it('requires both live projects in the intended org and the verified web project domain', () => {
    const config = readReleaseEnv(base);
    const api = {
      id: 'prj_Api',
      accountId: 'team_Example',
      rootDirectory: 'apps/api',
      nodeVersion: '22.x',
      framework: 'fastify',
    };
    const web = {
      id: 'prj_Web',
      accountId: 'team_Example',
      rootDirectory: 'apps/web',
      nodeVersion: '22.x',
      framework: 'vite',
    };
    const domain = { name: 'expense-web.vercel.app', verified: true };
    expect(() => verifyReleaseProjects(config, api, web, domain)).not.toThrow();
    expect(() => verifyReleaseProjects(config, api, { ...web, id: 'prj_Other' }, domain)).toThrow();
    expect(() =>
      verifyReleaseProjects(config, { ...api, accountId: 'team_Other' }, web, domain),
    ).toThrow();
    expect(() =>
      verifyReleaseProjects(config, api, web, { ...domain, name: 'other-web.vercel.app' }),
    ).toThrow();
    expect(() => verifyReleaseProjects(config, api, web, { ...domain, verified: false })).toThrow();
    expect(() =>
      verifyReleaseProjects(config, { ...api, nodeVersion: '24.x' }, web, domain),
    ).toThrow();
  });
  it('checks the actual API HTTP health before allowing web publish', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ status: 'ok' }));
    await expect(verifyApiHealth(base.API_DEPLOYMENT_URL, request)).resolves.toBeUndefined();
    expect(request.mock.calls[0]?.[0]).toBe(`${base.API_DEPLOYMENT_URL}/api/v1/health`);
    expect(request.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
    for (const response of [
      Response.json({ status: 'ok' }, { status: 500 }),
      Response.json({ status: 'broken' }),
      new Response('<html>private-token</html>'),
    ]) {
      await expect(
        verifyApiHealth(base.API_DEPLOYMENT_URL, vi.fn<typeof fetch>().mockResolvedValue(response)),
      ).rejects.toThrow(/^API health verification failed before web publish\.$/);
    }
    await expect(
      verifyApiHealth(
        base.API_DEPLOYMENT_URL,
        vi.fn<typeof fetch>().mockRejectedValue(new Error('private-token')),
      ),
    ).rejects.toThrow(/^API health verification failed before web publish\.$/);
  });
  it('binds static web to the ready API deployment from the same immutable SHA/project', () => {
    const config = readReleaseEnv(base);
    expect(verifiedApiOrigin(config, metadata)).toBe(base.API_DEPLOYMENT_URL);
    const output = webBuildOutput(verifiedApiOrigin(config, metadata));
    const route = output.routes[0];
    if (!route || !('src' in route) || !route.src || !('dest' in route))
      throw new Error('Missing API route');
    expect('/api/v1/auth/refresh'.replace(new RegExp(route.src), route.dest)).toBe(
      `${base.API_DEPLOYMENT_URL}/api/v1/auth/refresh`,
    );
    expect(output.routes[1]).toEqual({ handle: 'filesystem' });
    expect(output.routes[2]).toEqual({ src: '/.*', dest: '/index.html' });
  });
  it.each([
    { projectId: 'prj_ProductionOther' },
    { readyState: 'ERROR' },
    { target: 'preview' },
    { meta: { releaseSha: 'b'.repeat(40), releaseComponent: 'api' } },
    { meta: { releaseSha: base.RELEASE_SHA, releaseComponent: 'web' } },
    { url: 'expense-api-other.vercel.app' },
    { url: 'evil.example/path' },
  ])('refuses inconsistent API metadata %j', (overrides) => {
    expect(() => verifiedApiOrigin(readReleaseEnv(base), { ...metadata, ...overrides })).toThrow();
  });
  it('persists only allowlisted public metadata, even when the API returns runtime/build secrets', () => {
    expect(
      deploymentSchema.parse({
        ...metadata,
        env: { JWT_SECRET: 'private' },
        build: { env: { DATABASE_URL: 'private' } },
        meta: { ...metadata.meta, secret: 'private' },
      }),
    ).toEqual(metadata);
  });
  it.each(['DATABASE_URL', 'DIRECT_URL', 'NEON_API_KEY', 'JWT_SECRET', 'VERCEL_TOKEN'])(
    'refuses %s in any build process',
    (key) => {
      expect(() => assertNoBuildSecrets({ [key]: 'private-secret' })).toThrow('Refusing build');
    },
  );
  it('generates separate project settings without environment values or automatic pulls', () => {
    const config = readReleaseEnv(base);
    expect(localProjectSettings(config, 'api')).toMatchObject({
      projectId: 'prj_Api',
      settings: { rootDirectory: 'apps/api', framework: 'fastify' },
    });
    expect(localProjectSettings(config, 'web')).toMatchObject({
      projectId: 'prj_Web',
      settings: { rootDirectory: 'apps/web', framework: 'vite' },
    });
    expect(JSON.stringify(localProjectSettings(config, 'api'))).not.toContain('DATABASE_URL');
    expect(() => assertNoBuildSecrets({ VITE_API_URL: `${base.WEB_ORIGIN}/api/v1` })).not.toThrow();
  });
  it.each([
    { RELEASE_TARGET: 'preview' },
    { RELEASE_SHA: 'main' },
    { VERCEL_WEB_PROJECT_ID: 'prj_Api' },
    { WEB_ORIGIN: 'https://*.vercel.app' },
    { WEB_ORIGIN: 'http://expense-web.vercel.app' },
    { WEB_ORIGIN: 'https://expense-web.vercel.app/path' },
  ])('rejects unsafe release configuration %j', (overrides) => {
    expect(() => readReleaseEnv({ ...base, ...overrides })).toThrow();
  });
  it('disables Git auto-deployment and keeps frontend build free of API generation/migration', () => {
    for (const component of ['api', 'web']) {
      const config = JSON.parse(
        readFileSync(new URL(`../../../../apps/${component}/vercel.json`, import.meta.url), 'utf8'),
      ) as { git: { deploymentEnabled: boolean }; buildCommand: string };
      expect(config.git.deploymentEnabled).toBe(false);
      expect(config.buildCommand).not.toMatch(/migrat|db:deploy/);
      if (component === 'web')
        expect(config.buildCommand).not.toMatch(/prisma|--filter api|db:generate/);
    }
  });
  it('orders one immutable release as build, migration, API publish, verification and web publish', () => {
    const workflow = readFileSync(
      new URL('../../../../.github/workflows/api-migrate.yml', import.meta.url),
      'utf8',
    );
    const commands = [
      'build --prod --standalone',
      'run: pnpm --filter api db:deploy',
      'Deploy prebuilt API',
      'verify-api',
      'Build frontend only',
      'prepare-web',
      'Publish prebuilt web',
    ];
    let previous = -1;
    for (const command of commands) {
      const index = workflow.indexOf(command);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
    expect(workflow).toContain('ref: ${{ needs.authorize.outputs.sha }}');
    expect(workflow).toContain('group: production-release');
    expect(workflow).not.toContain('pull_request:');
    expect(workflow).not.toContain('vercel pull');
  });
  it('binds each production CLI publish to its component project alongside the organization', () => {
    const workflow = readFileSync(
      new URL('../../../../.github/workflows/api-migrate.yml', import.meta.url),
      'utf8',
    );
    expect(workflow).toContain('VERCEL_ORG_ID: ${{ vars.VERCEL_ORG_ID }}');
    const steps = workflow.split(/^ {6}- /m);
    for (const [name, project] of [
      ['Deploy prebuilt API', 'VERCEL_API_PROJECT_ID'],
      ['Publish prebuilt web', 'VERCEL_WEB_PROJECT_ID'],
    ]) {
      const step = steps.find((value) => value.startsWith(`name: ${name}`));
      expect(step).toBeDefined();
      expect(step).toContain('deploy --prebuilt --prod');
      expect(step).toContain(`VERCEL_PROJECT_ID: \${{ vars.${project} }}`);
      expect(step?.match(/VERCEL_PROJECT_ID:/g)).toHaveLength(1);
    }
  });
});
