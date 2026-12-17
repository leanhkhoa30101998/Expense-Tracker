import { z } from 'zod';

import { databaseDriver } from './connection.js';
import type { MigrationEnv } from './env.js';

const branchSchema = z.object({
  branch: z.object({
    id: z.string(),
    project_id: z.string(),
    name: z.string(),
    default: z.boolean(),
    protected: z.boolean().optional(),
  }),
});
const endpointSchema = z.object({
  endpoint: z.object({
    id: z.string(),
    project_id: z.string(),
    branch_id: z.string(),
    host: z.string(),
    type: z.literal('read_write'),
  }),
});
const pullRequestSchema = z.object({
  number: z.number(),
  state: z.literal('open'),
  base: z.object({ ref: z.literal('main'), repo: z.object({ full_name: z.string() }) }),
});

function refuse(): never {
  throw new Error(
    'Refusing API migration: trusted environment and Neon database identity must match.',
  );
}

/** Trust live control-plane identities, never a caller-supplied label or hostname prefix alone. */
export async function authorizeMigration(config: MigrationEnv, request: typeof fetch = fetch) {
  async function json(url: string, token: string): Promise<unknown> {
    try {
      const response = await request(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
      if (!response.ok) return refuse();
      return await response.json();
    } catch {
      return refuse();
    }
  }
  try {
    if (
      config.MIGRATION_TARGET === 'uat' &&
      (!config.NEON_PRODUCTION_PROJECT_ID ||
        config.NEON_PRODUCTION_PROJECT_ID === config.NEON_PROJECT_ID)
    )
      refuse();
    const base = `https://console.neon.tech/api/v2/projects/${config.NEON_PROJECT_ID}`;
    const { branch } = branchSchema.parse(
      await json(`${base}/branches/${config.NEON_BRANCH_ID}`, config.NEON_API_KEY),
    );
    const { endpoint } = endpointSchema.parse(
      await json(`${base}/endpoints/${config.NEON_ENDPOINT_ID}`, config.NEON_API_KEY),
    );
    if (
      branch.id !== config.NEON_BRANCH_ID ||
      branch.project_id !== config.NEON_PROJECT_ID ||
      endpoint.id !== config.NEON_ENDPOINT_ID ||
      endpoint.project_id !== config.NEON_PROJECT_ID ||
      endpoint.branch_id !== branch.id
    )
      refuse();

    if (config.MIGRATION_TARGET === 'production') {
      if (config.PR_NUMBER || branch.name !== 'main' || !branch.default) refuse();
    } else if (config.MIGRATION_TARGET === 'uat') {
      if (config.PR_NUMBER || branch.name !== 'uat' || branch.default) refuse();
    } else {
      if (
        !config.PR_NUMBER ||
        branch.name !== `pr-${config.PR_NUMBER}` ||
        branch.default ||
        branch.protected
      )
        refuse();
      const pr = pullRequestSchema.parse(
        await json(
          `https://api.github.com/repos/${config.GITHUB_REPOSITORY}/pulls/${config.PR_NUMBER}`,
          config.GITHUB_TOKEN,
        ),
      );
      if (
        pr.number !== Number(config.PR_NUMBER) ||
        pr.base.repo.full_name !== config.GITHUB_REPOSITORY
      )
        refuse();
    }

    const runtime = new URL(config.DATABASE_URL);
    const direct = new URL(config.DIRECT_URL);
    if (
      databaseDriver(config.DATABASE_URL) !== 'neon' ||
      direct.hostname !== endpoint.host ||
      runtime.hostname !== endpoint.host.replace(/^([^.]+)\./, '$1-pooler.') ||
      !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(endpoint.host) ||
      direct.username === '' ||
      direct.password === '' ||
      direct.pathname === '/' ||
      runtime.username !== direct.username ||
      runtime.password !== direct.password ||
      runtime.pathname !== direct.pathname
    )
      refuse();
    for (const url of [runtime, direct]) {
      if (
        url.hash ||
        (url.port && url.port !== '5432') ||
        url.searchParams.get('sslmode') !== 'require'
      )
        refuse();
      const allowed = new Map([
        ['sslmode', 'require'],
        ['schema', 'public'],
        ['channel_binding', 'require'],
      ]);
      for (const [key, value] of url.searchParams) {
        if (allowed.get(key) !== value || url.searchParams.getAll(key).length !== 1) refuse();
      }
    }
    return config.DIRECT_URL;
  } catch {
    // Never print control-plane payloads, connection strings or driver errors.
    return refuse();
  }
}
