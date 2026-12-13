import { lstat, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function safeReleaseWorkspace(root: URL) {
  const rootPath = await realpath(root);
  const lexicalRoot = resolve(fileURLToPath(root));
  const output = new URL('.vercel/output/', root);
  for (const target of [new URL('.vercel/', root), output]) {
    const path = resolve(fileURLToPath(target));
    const child = relative(lexicalRoot, path);
    if (child.startsWith('..') || isAbsolute(child) || child === '')
      throw new Error('Unsafe build path');
    const info = await lstat(path).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (info?.isSymbolicLink()) throw new Error('Build directory must not be a link');
    const canonical = (value: string) =>
      process.platform === 'win32' ? value.toLowerCase() : value;
    if (info && canonical(resolve(await realpath(path))) !== canonical(resolve(rootPath, child)))
      throw new Error('Build directory escapes workspace');
  }
  for (const directory of [root, new URL('.vercel/', root)]) {
    const entries = await readdir(directory).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
      throw error;
    });
    if (
      entries.some(
        (name) => name === '.env' || (name.startsWith('.env.') && name !== '.env.example'),
      )
    )
      throw new Error('Release checkout must not contain environment files');
  }
}
