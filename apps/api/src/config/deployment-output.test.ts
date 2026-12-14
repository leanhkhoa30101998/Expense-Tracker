import { describe, expect, it } from 'vitest';

import { parseDeploymentOutput } from './deployment-output.js';

const deployment = {
  id: 'dpl_Example',
  url: 'https://preview-api-sha.vercel.app',
  readyState: 'READY',
  target: null,
};

describe('explicit Vercel JSON deployment output', () => {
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
  ])(
    'rejects malformed, failed, credentialed or wrong-target output without reflection',
    (stdout) => {
      expect(() => parseDeploymentOutput(stdout, 'preview')).toThrow(
        /^Vercel did not return one successful READY deployment/,
      );
    },
  );
});
