import { z } from 'zod';

import type { PreviewEnv } from './env.js';
import { PreviewControlPlaneError } from './preview-diagnostics.js';
import { verifyPreviewBranch, verifyPreviewPR } from './preview.js';

export class PreviewControlPlane {
  constructor(
    readonly config: PreviewEnv,
    private readonly request: typeof fetch = fetch,
  ) {}

  private async response(
    origin: string,
    path: string,
    token: string | undefined,
    method = 'GET',
    body?: unknown,
  ) {
    if (!token) throw new Error('Missing preview-only control-plane credential.');
    return await this.request(`${origin}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  }

  async vercel(
    component: 'api' | 'web',
    path: string,
    method = 'GET',
    body?: unknown,
  ): Promise<unknown> {
    const token =
      component === 'api'
        ? this.config.VERCEL_PREVIEW_API_TOKEN
        : this.config.VERCEL_PREVIEW_WEB_TOKEN;
    const response = await this.response('https://api.vercel.com', path, token, method, body);
    if (!response.ok) throw new PreviewControlPlaneError('vercel', method, response.status);
    return response.status === 204 ? undefined : await response.json();
  }

  async neon(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    const response = await this.response(
      'https://console.neon.tech/api/v2',
      path,
      this.config.NEON_PREVIEW_API_KEY,
      method,
      body,
    );
    if (!response.ok) throw new PreviewControlPlaneError('neon', method, response.status);
    return response.status === 204 ? undefined : await response.json();
  }

  async github(path: string): Promise<unknown> {
    const response = await this.response(
      'https://api.github.com',
      `/repos/${this.config.GITHUB_REPOSITORY}${path}`,
      this.config.GITHUB_TOKEN,
    );
    if (!response.ok) throw new PreviewControlPlaneError('github', 'GET', response.status);
    return await response.json();
  }

  async checkPR() {
    verifyPreviewPR(this.config, await this.github(`/pulls/${this.config.PREVIEW_PR_NUMBER}`));
  }

  /** Positive access plus negative cross-project probes reject working but over-broad tokens. */
  async checkVercelScope(component: 'api' | 'web') {
    const c = this.config;
    const own = component === 'api' ? c.PREVIEW_API_PROJECT_ID : c.PREVIEW_WEB_PROJECT_ID;
    const other = component === 'api' ? c.PREVIEW_WEB_PROJECT_ID : c.PREVIEW_API_PROJECT_ID;
    const project = z
      .object({ id: z.string(), accountId: z.string(), nodeVersion: z.literal('22.x') })
      .parse(await this.vercel(component, `/v9/projects/${own}`));
    if (project.id !== own || project.accountId !== c.PREVIEW_VERCEL_ORG_ID)
      throw new Error('Wrong preview project ownership.');
    const token = component === 'api' ? c.VERCEL_PREVIEW_API_TOKEN : c.VERCEL_PREVIEW_WEB_TOKEN;
    for (const forbidden of [other, c.PRODUCTION_API_PROJECT_ID, c.PRODUCTION_WEB_PROJECT_ID]) {
      const response = await this.response(
        'https://api.vercel.com',
        `/v9/projects/${forbidden}`,
        token,
      );
      if (![403, 404].includes(response.status))
        throw new Error('Preview token can access another project or scope cannot be verified.');
    }
  }

  async checkNeonScope() {
    const c = this.config;
    const project = z
      .object({ project: z.object({ id: z.string() }) })
      .parse(await this.neon(`/projects/${c.NEON_PREVIEW_PROJECT_ID}`));
    if (project.project.id !== c.NEON_PREVIEW_PROJECT_ID)
      throw new Error('Wrong preview Neon project.');
    const denied = await this.response(
      'https://console.neon.tech/api/v2',
      `/projects/${c.NEON_PRODUCTION_PROJECT_ID}`,
      c.NEON_PREVIEW_API_KEY,
    );
    if (![403, 404].includes(denied.status))
      throw new Error('Neon preview key has production access or scope cannot be verified.');
    const parent = z
      .object({ branch: z.object({ id: z.string(), project_id: z.string() }) })
      .parse(
        await this.neon(
          `/projects/${c.NEON_PREVIEW_PROJECT_ID}/branches/${c.NEON_PREVIEW_PARENT_ID}`,
        ),
      );
    if (
      parent.branch.id !== c.NEON_PREVIEW_PARENT_ID ||
      parent.branch.project_id !== c.NEON_PREVIEW_PROJECT_ID
    )
      throw new Error('Preview parent must belong to the separate preview project.');
  }

  async branch(create: boolean) {
    const c = this.config;
    const base = `/projects/${c.NEON_PREVIEW_PROJECT_ID}`;
    const listing = z
      .object({
        branches: z.array(z.object({ id: z.string(), name: z.string() })),
        pagination: z.object({ next: z.string().nullable().optional() }).optional(),
      })
      .parse(await this.neon(`${base}/branches?limit=100`));
    if (listing.pagination?.next)
      throw new Error('Branch listing truncated; refuse ambiguous provisioning or cleanup.');
    const matches = listing.branches.filter(
      (branch) => branch.name === `pr-${c.PREVIEW_PR_NUMBER}`,
    );
    if (matches.length > 1) throw new Error('Ambiguous preview branch.');
    if (matches[0]) {
      const details = z
        .object({ branch: z.unknown() })
        .parse(await this.neon(`${base}/branches/${matches[0].id}`));
      return verifyPreviewBranch(c, details.branch);
    }
    if (!create) return undefined;
    const result = z.object({ branch: z.unknown() }).parse(
      await this.neon(`${base}/branches`, 'POST', {
        branch: { name: `pr-${c.PREVIEW_PR_NUMBER}`, parent_id: c.NEON_PREVIEW_PARENT_ID },
        endpoints: [
          { type: 'read_write', autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 0.25 },
        ],
      }),
    );
    return verifyPreviewBranch(c, result.branch);
  }

  async branchRole(branchId: string) {
    const c = this.config;
    const base = `/projects/${c.NEON_PREVIEW_PROJECT_ID}`;
    const details = z
      .object({ branch: z.unknown() })
      .parse(await this.neon(`${base}/branches/${branchId}`));
    verifyPreviewBranch(c, details.branch);
    const role = `${c.NEON_PREVIEW_ROLE}_pr_${c.PREVIEW_PR_NUMBER}`;
    const schema = z.object({ roles: z.array(z.object({ name: z.string() })) });
    const parent = schema.parse(
      await this.neon(`${base}/branches/${c.NEON_PREVIEW_PARENT_ID}/roles`),
    );
    if (parent.roles.some((item) => item.name === role))
      throw new Error('PR role must not be inherited from the parent.');
    const existing = schema.parse(await this.neon(`${base}/branches/${branchId}/roles`));
    if (!existing.roles.some((item) => item.name === role))
      await this.neon(`${base}/branches/${branchId}/roles`, 'POST', { role: { name: role } });
    return role;
  }
}
