import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { safeReleaseWorkspace } from './release-workspace.js';

const directories: string[] = [];
async function workspace() {
  const directory = await mkdtemp(join(tmpdir(), 'expense-release-'));
  directories.push(directory);
  return pathToFileURL(`${directory}/`);
}
afterEach(async () => {
  for (const path of directories.splice(0)) {
    const child = relative(resolve(tmpdir()), resolve(path));
    if (
      child.startsWith('..') ||
      isAbsolute(child) ||
      !basename(path).startsWith('expense-release-')
    )
      throw new Error('Unsafe test cleanup directory');
    await rm(path, { recursive: true, force: true });
  }
});

describe('release filesystem guard', () => {
  it('accepts a clean checkout and public env example', async () => {
    const root = await workspace();
    await writeFile(new URL('.env.example', root), 'PUBLIC=example');
    await expect(safeReleaseWorkspace(root)).resolves.toBeUndefined();
    await mkdir(new URL('.vercel/output/', root), { recursive: true });
    await expect(safeReleaseWorkspace(root)).resolves.toBeUndefined();
  });
  it.each(['.env', '.env.production.local', '.vercel/.env.production.local'])(
    'refuses secret environment file %s without reading it',
    async (name) => {
      const root = await workspace();
      await mkdir(new URL('.vercel/', root), { recursive: true });
      await writeFile(new URL(name, root), 'private-secret-never-read');
      await expect(safeReleaseWorkspace(root)).rejects.toThrow('environment files');
    },
  );
  it('refuses a build output junction escaping the checkout before recursive removal', async () => {
    const root = await workspace();
    const outside = await workspace();
    await mkdir(new URL('.vercel/', root));
    await symlink(outside, new URL('.vercel/output', root), 'junction');
    await expect(safeReleaseWorkspace(root)).rejects.toThrow(/link|escapes/);
  });
});
