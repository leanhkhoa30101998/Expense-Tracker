import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ConfigurationError } from './env.js';
import {
  PreviewControlPlaneError,
  previewFailureDiagnostic,
  previewFunctionSummary,
} from './preview-diagnostics.js';

describe('safe preview diagnostics', () => {
  it('reports only known control-plane service, method and HTTP status without payload or URL', () => {
    const error = Object.assign(new PreviewControlPlaneError('neon', 'POST', 409), {
      message: 'private-body',
      stack: 'private-stack',
      url: 'https://private.example/credential',
      body: 'private-response',
    });
    expect(previewFailureDiagnostic('api.branch-role', error)).toEqual({
      stage: 'api.branch-role',
      kind: 'http',
      service: 'neon',
      method: 'POST',
      status: 409,
    });
    expect(JSON.stringify(previewFailureDiagnostic('api.branch-role', error))).not.toMatch(
      /private-|message|stack|body|url/,
    );
    expect(
      previewFailureDiagnostic(
        'api.branch-role',
        new PreviewControlPlaneError('neon', 'private', 409),
      ),
    ).toEqual({ stage: 'api.branch-role', kind: 'operation' });
    expect(
      previewFailureDiagnostic(
        'api.branch-role',
        new PreviewControlPlaneError('neon', 'POST', 200),
      ),
    ).toEqual({ stage: 'api.branch-role', kind: 'operation' });
  });
  it('identifies configuration field names without printing runtime environment values', () => {
    expect(
      previewFailureDiagnostic(
        'configuration',
        new ConfigurationError(['GITHUB_REF', 'GITHUB_EVENT_NAME']),
      ),
    ).toEqual({
      stage: 'configuration',
      kind: 'configuration',
      fields: ['GITHUB_REF', 'GITHUB_EVENT_NAME'],
    });
  });
  it('reports Zod issue codes, paths and unknown keys without received values', () => {
    const parsed = z
      .object({ runtime: z.literal('nodejs22.x') })
      .strict()
      .safeParse({ runtime: 'private-value', unexpectedOption: 'private-value' });
    if (parsed.success) throw new Error('Expected schema failure');
    const diagnostic = previewFailureDiagnostic('pack.validate', parsed.error);
    expect(diagnostic).toMatchObject({
      stage: 'pack.validate',
      kind: 'schema',
      issues: [
        { code: 'invalid_value', path: ['runtime'] },
        { code: 'unrecognized_keys', keys: ['unexpectedOption'] },
      ],
    });
    expect(JSON.stringify(diagnostic)).not.toContain('private-value');
  });
  it('never reflects filesystem paths, error messages or credential-shaped keys', () => {
    const error = Object.assign(new Error('private-database-url'), {
      code: 'ENOENT',
      path: 'private-database-url',
      stack: 'private-stack-sentinel',
    });
    expect(previewFailureDiagnostic('pack.resolve', error)).toEqual({
      stage: 'pack.resolve',
      kind: 'filesystem',
      code: 'ENOENT',
    });
    expect(previewFailureDiagnostic('operation', new Error('private-database-url'))).toEqual({
      stage: 'operation',
      kind: 'operation',
    });
    expect(JSON.stringify(previewFailureDiagnostic('pack.resolve', error))).not.toMatch(
      /private-|stack|path/,
    );
    expect(
      JSON.stringify(
        previewFailureDiagnostic(
          'configuration',
          new ConfigurationError(['npg_' + 'a'.repeat(25)]),
        ),
      ),
    ).not.toContain('npg_');
  });
  it('redacts arbitrary or malformed field strings instead of reflecting them', () => {
    const diagnostic = previewFailureDiagnostic(
      'configuration',
      new ConfigurationError([
        'https://private.example/credential',
        'private\nvalue',
        'a'.repeat(100),
      ]),
    );
    expect(diagnostic).toEqual({
      stage: 'configuration',
      kind: 'configuration',
      fields: ['[field]', '[field]', '[field]'],
    });
  });
  it('prints only metadata field names and explicitly allowed public enum values', () => {
    const summary = previewFunctionSummary({
      runtime: 'nodejs22.x',
      handler: 'private-file-path',
      launcherType: 'Nodejs',
      environment: { JWT_SECRET: 'private-value' },
      extra: 'private-value',
    });
    expect(summary).toMatchObject({
      runtime: 'nodejs22.x',
      handler: '[unexpected]',
      launcherType: 'Nodejs',
      environmentKeys: ['JWT_SECRET'],
    });
    expect(JSON.stringify(summary)).not.toContain('private-');
  });
});
