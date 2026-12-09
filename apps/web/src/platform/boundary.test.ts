import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import tseslint from 'typescript-eslint';
import { platformBoundaryRule } from '../../../../eslint-platform-boundary.mjs';

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ['**/*.{ts,tsx}'],
      languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { platform: { rules: { boundary: platformBoundaryRule } } },
      rules: { 'platform/boundary': 'error' },
    },
  ],
});
describe('platform ESLint boundary', () => {
  it('enables the real project rule in features and exempts only adapters/test files', async () => {
    const project = new ESLint();
    const feature = (await project.calculateConfigForFile(
      'apps/web/src/routes/Welcome.tsx',
    )) as Linter.Config;
    const adapter = (await project.calculateConfigForFile(
      'apps/web/src/platform/web.ts',
    )) as Linter.Config;
    const testFile = (await project.calculateConfigForFile(
      'apps/web/src/routes/foundation.test.tsx',
    )) as Linter.Config;
    expect(feature.rules?.['platform/boundary']).toEqual([2]);
    expect(feature.rules?.['no-restricted-imports']).toBeTruthy();
    expect(adapter.rules?.['platform/boundary']).toBeUndefined();
    expect(testFile.rules?.['platform/boundary']).toBeUndefined();
  });
  it.each([
    'localStorage.setItem("x","y");',
    'window.google.accounts.id.prompt();',
    'globalThis["window"]["google"];',
    'globalThis[`navigator`].share({});',
    'sessionStorage.getItem("token");',
    'const { localStorage: storage } = globalThis;',
    'const key = "google"; window[key];',
    'const anchor = {}; anchor["download"] = "x";',
    'anchor.setAttribute("download", "x");',
    'const link = <a download="x" />;',
  ])('rejects %s outside platform', async (code) => {
    const [result] = await eslint.lintText(code, { filePath: 'component.tsx' });
    expect(result!.errorCount).toBeGreaterThan(0);
  });
  it('allows ordinary components and React focus refs', async () => {
    const [result] = await eslint.lintText(
      'const Button = () => <button onClick={() => ref.current.focus()}>Hi</button>;',
      { filePath: 'component.tsx' },
    );
    expect(result!.errorCount).toBe(0);
  });
});
