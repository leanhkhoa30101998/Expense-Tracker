import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { lstat, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Run only against a fresh secret-free standalone build, both in CI and before release migration.
for (const key of [
  'DATABASE_URL',
  'DIRECT_URL',
  'TEST_DATABASE_URL',
  'NEON_API_KEY',
  'JWT_SECRET',
  'VERCEL_TOKEN',
]) {
  assert(!process.env[key], 'Artifact check must not receive secrets');
}
const outputRoot = await realpath(new URL('../.vercel/output/', import.meta.url));
const functionPath = resolve(outputRoot, 'functions/index.func');
assert(!(await lstat(functionPath)).isSymbolicLink(), 'Function root must not be a link');
assert.equal(await realpath(functionPath), functionPath, 'Function root escapes build output');
const visited = new Set();
let bytes = 0;
async function inspect(path) {
  const target = await realpath(path);
  const child = relative(functionPath, target);
  assert(
    !child.startsWith('..') && !isAbsolute(child),
    'Standalone dependency escapes function output',
  );
  if (visited.has(target)) return;
  visited.add(target);
  const info = await lstat(target);
  if (info.isDirectory()) {
    for (const name of await readdir(target)) await inspect(resolve(target, name));
  } else {
    bytes += info.size;
    assert(bytes < 250 * 1024 * 1024, 'Function exceeds the 250 MB uncompressed limit');
  }
}
await inspect(functionPath);
const configPath = resolve(functionPath, '.vc-config.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));
assert.equal(config.runtime, 'nodejs22.x');
assert.equal(config.launcherType, 'Nodejs');
assert.equal(
  Object.keys(config.environment ?? {}).length,
  0,
  'Build output must not contain runtime secrets',
);
assert.equal(typeof config.handler, 'string');
const handlerPath = resolve(functionPath, config.handler);
const handlerChild = relative(functionPath, handlerPath);
assert(!handlerChild.startsWith('..') && !isAbsolute(handlerChild), 'Invalid function handler');
const resolvedHandler = await realpath(handlerPath);
const resolvedChild = relative(functionPath, resolvedHandler);
assert(
  !resolvedChild.startsWith('..') && !isAbsolute(resolvedChild),
  'Handler escapes function output',
);
// CLI's framework build omits region in the function config; pin the documented Build Output field.
config.regions = ['sin1'];
await writeFile(configPath, JSON.stringify(config));
assert.deepEqual(JSON.parse(await readFile(configPath, 'utf8')).regions, ['sin1']);

process.env.NODE_ENV = 'production';
process.env.DATABASE_URL = 'postgresql://artifact@127.0.0.1:1/expense_tracker_test';
process.env.JWT_SECRET = 'artifact-only-placeholder-more-than-32-characters';
process.env.GOOGLE_CLIENT_IDS = 'artifact-only-public-client';
const built = await import(pathToFileURL(handlerPath).href);
const handler = built.default?.default ?? built.default;
assert.equal(typeof handler, 'function', 'Packaged entrypoint must export the Node handler');
const server = createServer((request, response) => {
  Promise.resolve(handler(request, response)).catch(() => response.destroy());
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${origin}/api/v1/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const protectedRoute = await fetch(`${origin}/api/v1/me`);
  assert.equal(protectedRoute.status, 401);
  const disabledDevLogin = await fetch(`${origin}/api/v1/auth/dev-login`, { method: 'POST' });
  assert.equal(disabledDevLogin.status, 404);
  assert.equal(await (await fetch(`${origin}/missing`)).status, 404);
  console.log(
    `Standalone API checked: Node 22, sin1, ${(bytes / 1024 / 1024).toFixed(1)} MB, HTTP health/auth/404 passed.`,
  );
} finally {
  server.close();
  await once(server, 'close');
  const app = built.app ?? built.default?.app;
  await app?.close();
}
