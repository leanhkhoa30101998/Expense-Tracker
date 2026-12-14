import { z } from 'zod';

/** Explicit --json output, including native/agent CLI mode; never parse a bare stdout URL. */
export function parseDeploymentOutput(stdout: string, target: 'production' | 'preview') {
  try {
    const result = z
      .object({
        status: z.literal('ok'),
        deployment: z.object({
          id: z.string().regex(/^dpl_[A-Za-z0-9]+$/),
          url: z.string().regex(/^https:\/\/[a-z0-9-]+\.vercel\.app$/),
          readyState: z.literal('READY'),
          target: target === 'production' ? z.literal('production') : z.literal(null),
        }),
      })
      .parse(JSON.parse(stdout));
    return result.deployment;
  } catch {
    throw new Error(
      'Vercel did not return one successful READY deployment with the expected target and HTTPS origin.',
    );
  }
}
