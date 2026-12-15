import { z } from 'zod';

/** Report only known field presence/types; CLI payload values and unknown keys stay private. */
export function deploymentOutputSummary(stdout: string) {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { shape: 'invalid-json' };
  }
  function shape(input: unknown): Record<string, string> {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      return { shape: input === null ? 'null' : Array.isArray(input) ? 'array' : typeof input };
    const record = input as Record<string, unknown>;
    return Object.fromEntries(
      ['status', 'deployment', 'id', 'url', 'readyState', 'target']
        .filter((key) => Object.hasOwn(record, key))
        .map((key) => [key, record[key] === null ? 'null' : typeof record[key]]),
    );
  }
  return {
    fields: shape(value),
    deploymentFields: shape(
      value && typeof value === 'object' && 'deployment' in value ? value.deployment : undefined,
    ),
  };
}

/** CLI 65 emits a raw deployment or an agent wrapper; never parse a bare stdout URL. */
export function parseDeploymentOutput(stdout: string, target: 'production' | 'preview') {
  try {
    const deployment = z.object({
      id: z.string().regex(/^dpl_[A-Za-z0-9]+$/),
      url: z.string().regex(/^https:\/\/[a-z0-9-]+\.vercel\.app$/),
      readyState: z.literal('READY'),
      target: target === 'production' ? z.literal('production') : z.literal(null),
    });
    const value: unknown = JSON.parse(stdout);
    // Any wrapper marker requires its success envelope, even if raw fields are also present.
    if (value && typeof value === 'object' && ('status' in value || 'deployment' in value))
      return z.object({ status: z.literal('ok'), deployment }).parse(value).deployment;
    return deployment.parse(value);
  } catch (cause) {
    throw new Error(
      'Vercel did not return one successful READY deployment with the expected target and HTTPS origin.',
      { cause },
    );
  }
}
