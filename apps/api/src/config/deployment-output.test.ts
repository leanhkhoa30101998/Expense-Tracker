import { describe, expect, it } from 'vitest';

import { deploymentOutputSummary, parseDeploymentOutput } from './deployment-output.js';
import { previewFailureDiagnostic } from './preview-diagnostics.js';

const deployment = {
  id: 'dpl_Example',
  url: 'https://preview-api-sha.vercel.app',
  readyState: 'READY',
  target: null,
};

describe('explicit Vercel JSON deployment output', () => {
  it('reads CLI 65 non-agent raw JSON using the same validated deployment core', () => {
    expect(parseDeploymentOutput(JSON.stringify(deployment), 'preview')).toEqual(deployment);
    const production = { ...deployment, target: 'production' };
    expect(parseDeploymentOutput(JSON.stringify(production), 'production')).toEqual(production);
  });
  it('summarizes only recognized field names and types without values or arbitrary keys', () => {
    const stdout = JSON.stringify({
      status: 'private-status',
      deployment: { ...deployment, url: 'private-url', env: { SECRET: 'private-secret' } },
      'private-key': 'private-value',
    });
    expect(deploymentOutputSummary(stdout)).toEqual({
      fields: { status: 'string', deployment: 'object' },
      deploymentFields: { id: 'string', url: 'string', readyState: 'string', target: 'null' },
    });
    expect(JSON.stringify(deploymentOutputSummary(stdout))).not.toContain('private-');
    expect(deploymentOutputSummary('private-invalid-json')).toEqual({ shape: 'invalid-json' });
    expect(deploymentOutputSummary(JSON.stringify(deployment))).toMatchObject({
      fields: { id: 'string', url: 'string', readyState: 'string', target: 'null' },
      deploymentFields: { shape: 'undefined' },
    });
  });
  it('retains schema causes for field-only diagnostics without printing values or error details', () => {
    try {
      parseDeploymentOutput(
        JSON.stringify({
          status: 'private-status',
          deployment: { ...deployment, url: 'private-url' },
        }),
        'preview',
      );
      throw new Error('Expected parsing failure');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      const diagnostic = previewFailureDiagnostic(
        'deployment-output.parse',
        (error as Error).cause,
      );
      expect(diagnostic).toMatchObject({
        stage: 'deployment-output.parse',
        kind: 'schema',
        issues: [
          { path: ['status'], code: 'invalid_value' },
          { path: ['deployment', 'url'], code: 'invalid_format' },
        ],
      });
      expect(JSON.stringify(diagnostic)).not.toMatch(/private-|message|stack/);
    }
  });
  it('reads the observed agent/native CLI JSON shape and discards unrelated guidance', () => {
    expect(
      parseDeploymentOutput(
        JSON.stringify({
          status: 'ok',
          deployment,
          message: 'ready',
          next: [{ command: 'do not execute this' }],
        }),
        'preview',
      ),
    ).toEqual(deployment);
    expect(
      parseDeploymentOutput(
        JSON.stringify({ status: 'ok', deployment: { ...deployment, target: 'production' } }),
        'production',
      ),
    ).toEqual({ ...deployment, target: 'production' });
  });
  it.each([
    'not-json-private-sentinel',
    'https://preview-api-sha.vercel.app',
    JSON.stringify({ status: 'error', deployment }),
    JSON.stringify({ status: 'ok', deployment: { ...deployment, readyState: 'ERROR' } }),
    JSON.stringify({
      status: 'ok',
      deployment: { ...deployment, url: 'https://private:secret@preview-api-sha.vercel.app' },
    }),
    JSON.stringify({
      status: 'ok',
      deployment: { ...deployment, url: 'https://preview-api-sha.vercel.app/path' },
    }),
    JSON.stringify({ status: 'ok', deployment: { ...deployment, target: 'production' } }),
    JSON.stringify({ ...deployment, status: 'error' }),
    JSON.stringify({ ...deployment, status: 'error', deployment }),
    JSON.stringify({ ...deployment, deployment }),
    JSON.stringify({ ...deployment, target: 'production' }),
    JSON.stringify({ ...deployment, url: 'https://private:secret@preview-api-sha.vercel.app' }),
    JSON.stringify({ ...deployment, url: 'https://preview-api-sha.vercel.app/path' }),
    JSON.stringify({ ...deployment, readyState: 'ERROR' }),
  ])(
    'rejects malformed, failed, credentialed or wrong-target output without reflection',
    (stdout) => {
      expect(() => parseDeploymentOutput(stdout, 'preview')).toThrow(
        /^Vercel did not return one successful READY deployment/,
      );
    },
  );
});
