import { cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

import type { PreviewEnv } from './env.js';
import { previewFunctionConfig, verifyPreviewManifest } from './preview.js';

/** Artifacts are data: reject links, extra functions, embedded env, unexpected paths and origins. */
export async function inspectPreviewArtifact(config: PreviewEnv, root: URL) {
  const base = await realpath(root);
  const files: string[] = [];
  let total = 0;
  async function visit(directory: string) {
    for (const name of await readdir(directory)) {
      const path = resolve(directory, name);
      const child = relative(base, path).replaceAll('\\', '/');
      const info = await lstat(path);
      if (info.isSymbolicLink() || child.startsWith('..') || isAbsolute(child))
        throw new Error('Artifact path/link is unsafe.');
      if (info.isDirectory()) {
        await visit(path);
        continue;
      }
      if (
        !info.isFile() ||
        (!child.startsWith('api/functions/index.func/') &&
          !child.startsWith('web/') &&
          child !== 'manifest.json') ||
        /^\.env(?:\.|$)/.test(name)
      )
        throw new Error('Unexpected preview artifact file.');
      files.push(child);
      total += info.size;
      if (files.length > 50_000 || total > 300 * 1024 * 1024)
        throw new Error('Preview artifact exceeds size/file limits.');
      if (/\.(?:js|mjs|cjs|json|html|css|map|txt|toml|prisma|sql)$/.test(name)) {
        const text = await readFile(path, 'utf8');
        if (
          [config.PRODUCTION_API_ORIGIN, config.PRODUCTION_WEB_ORIGIN].some((origin) =>
            text.includes(origin),
          ) ||
          /(?:vcp_|npg_)[A-Za-z0-9]{20,}/.test(text)
        )
          throw new Error('Artifact contains a production origin or apparent credential.');
      }
    }
  }
  await visit(base);
  verifyPreviewManifest(config, JSON.parse(await readFile(new URL('manifest.json', root), 'utf8')));
  const functionConfig = previewFunctionConfig(
    JSON.parse(await readFile(new URL('api/functions/index.func/.vc-config.json', root), 'utf8')),
  );
  for (const required of ['api/functions/index.func/apps/api/src/app.js', 'web/index.html'])
    if (!files.includes(required)) throw new Error('Incomplete preview artifact.');
  const apiBytes = await Promise.all(
    files
      .filter((path) => path.startsWith('api/'))
      .map(async (path) => (await lstat(resolve(base, path))).size),
  );
  if (apiBytes.reduce((sum, size) => sum + size, 0) >= 250 * 1024 * 1024)
    throw new Error('Preview function exceeds 250 MB.');
  return functionConfig;
}

export async function createPreviewOutput(
  config: PreviewEnv,
  root: URL,
  artifact: URL,
  component: 'api' | 'web',
  apiOrigin?: string,
) {
  const functionConfig = await inspectPreviewArtifact(config, artifact);
  const output = new URL('.vercel/output/', root);
  await mkdir(new URL('.vercel/', root), { recursive: true });
  // A fresh job is required. Never recursively delete an existing checkout's build or link.
  await mkdir(output);
  if (component === 'api') {
    await cp(new URL('api/functions/', artifact), new URL('functions/', output), {
      recursive: true,
    });
    await writeFile(
      new URL('functions/index.func/.vc-config.json', output),
      JSON.stringify(functionConfig),
    );
    await writeFile(
      new URL('config.json', output),
      JSON.stringify({ version: 3, routes: [{ src: '/.*', dest: '/index' }] }),
    );
  } else {
    if (
      !apiOrigin ||
      !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(apiOrigin) ||
      [config.PRODUCTION_API_ORIGIN, config.PRODUCTION_WEB_ORIGIN].includes(apiOrigin)
    )
      throw new Error('Expected the verified preview API origin.');
    await cp(new URL('web/', artifact), new URL('static/', output), { recursive: true });
    await writeFile(
      new URL('config.json', output),
      JSON.stringify({
        version: 3,
        routes: [
          { src: '^/api/(.*)$', dest: `${apiOrigin}/api/$1` },
          { handle: 'filesystem' },
          { src: '/.*', dest: '/index.html' },
        ],
      }),
    );
  }
  const link = new URL('.vercel/project.json', root);
  const existing = await lstat(link).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (existing)
    throw new Error('Refusing to replace an existing project link in a credentialed job.');
  await writeFile(
    link,
    JSON.stringify({
      orgId: config.PREVIEW_VERCEL_ORG_ID,
      projectId:
        component === 'api' ? config.PREVIEW_API_PROJECT_ID : config.PREVIEW_WEB_PROJECT_ID,
    }),
  );
}

/** Materialize standalone's internal links in the uncredentialed build job only. */
export async function packPreviewArtifact(
  config: PreviewEnv,
  source: URL,
  destination: URL,
  progress: (stage: string) => void = () => {},
) {
  progress('pack.resolve');
  const functionRoot = await realpath(new URL('.vercel/output/functions/index.func/', source));
  const sourceRoot = await realpath(source);
  const webRoot = await realpath(new URL('apps/web/dist/', source));
  for (const path of [functionRoot, webRoot]) {
    const child = relative(sourceRoot, path);
    if (child.startsWith('..') || isAbsolute(child))
      throw new Error('Build output escapes source checkout.');
  }
  const seen = new Set<string>();
  async function inspect(path: string, boundary: string) {
    const target = await realpath(path);
    const child = relative(boundary, target);
    if (child.startsWith('..') || isAbsolute(child))
      throw new Error('Build dependency escapes standalone output.');
    if (seen.has(target)) return;
    seen.add(target);
    if ((await lstat(target)).isDirectory())
      for (const name of await readdir(target)) await inspect(resolve(target, name), boundary);
  }
  progress('pack.inspect');
  await inspect(functionRoot, functionRoot);
  await inspect(webRoot, webRoot);
  await mkdir(destination);
  progress('pack.copy-api');
  await cp(functionRoot, new URL('api/functions/index.func/', destination), {
    recursive: true,
    dereference: true,
  });
  progress('pack.copy-web');
  await cp(new URL('apps/web/dist/', source), new URL('web/', destination), {
    recursive: true,
    dereference: true,
  });
  await writeFile(
    new URL('manifest.json', destination),
    JSON.stringify({
      version: 1,
      pr: config.PREVIEW_PR_NUMBER,
      sha: config.PREVIEW_SHA,
      run: config.GITHUB_RUN_ID,
    }),
  );
  progress('pack.validate');
  await inspectPreviewArtifact(config, destination);
}

export function previewArtifactRoot(root: URL) {
  return new URL('node_modules/preview-artifact/', root);
}
