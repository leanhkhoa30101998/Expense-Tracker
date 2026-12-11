import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { testDatabaseUrl } from '../apps/api/dist/config/database.js';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const project = process.argv[2];
if (!['phone', 'tablet', 'desktop'].includes(project))
  throw new Error('Pass one viewport: phone, tablet or desktop.');
if (process.env.NODE_ENV !== 'test') throw new Error('The CI runner requires NODE_ENV=test.');
try {
  // Share the migration guard: loopback PostgreSQL, *_test, only schema=public.
  testDatabaseUrl({ TEST_DATABASE_URL: process.env.DATABASE_URL });
} catch {
  throw new Error('A loopback PostgreSQL *_test database with only schema=public is required.');
}
if (
  process.env.WEB_ORIGIN !== 'http://127.0.0.1:5173' ||
  process.env.VITE_API_URL !== 'http://127.0.0.1:3001/api/v1'
)
  throw new Error('Expected the isolated local API/web origins.');
const root = fileURLToPath(new URL('../', import.meta.url)),
  web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const health = 'http://127.0.0.1:3001/api/v1/health';
const occupied = await new Promise((resolve) => {
  const socket = createConnection({ host: '127.0.0.1', port: 3001 });
  const finish = (value) => {
    socket.destroy();
    resolve(value);
  };
  socket.once('connect', () => finish(true));
  socket.once('error', () => finish(false));
  // Uncertain ownership must never be treated as a free port.
  socket.setTimeout(1000, () => finish(true));
});
if (occupied)
  throw new Error('API port 3001 is already in use; refusing to reuse or terminate it.');
const log = createWriteStream(new URL('../node_modules/main-flow-api.log', import.meta.url), {
  flags: 'w',
});
const api = spawn(process.execPath, ['apps/api/dist/server.js'], {
  cwd: root,
  env: { ...process.env, HOST: '127.0.0.1', PORT: '3001' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
api.stdout.pipe(log, { end: false });
api.stderr.pipe(log, { end: false });
let browser,
  interrupted = false,
  apiError;
api.once('error', (error) => {
  apiError = error;
});
const interrupt = () => {
  interrupted = true;
  browser?.kill('SIGTERM');
  api.kill('SIGTERM');
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([exited, delay(2000)]);
  }
}
try {
  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline) {
    if (interrupted) throw new Error('Interrupted.');
    if (apiError || api.exitCode !== null || api.signalCode !== null)
      throw new Error('API exited before readiness; inspect node_modules/main-flow-api.log.');
    try {
      ready = (await fetch(health, { signal: AbortSignal.timeout(1000) })).ok;
    } catch {
      /* Wait for API listen. */
    }
    if (ready) break;
    await delay(250);
  }
  if (!ready) throw new Error('API readiness timed out; inspect node_modules/main-flow-api.log.');
  const require = createRequire(new URL('../apps/web/package.json', import.meta.url));
  const cli = require.resolve('@playwright/test/cli');
  browser = spawn(
    process.execPath,
    [cli, 'test', 'e2e/main-flow.spec.ts', `--project=${project}`],
    { cwd: web, env: process.env, stdio: 'inherit' },
  );
  const code = await new Promise((resolve, reject) => {
    browser.once('error', reject);
    browser.once('exit', (value) => resolve(value ?? 1));
  });
  process.exitCode = interrupted ? 1 : code;
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Main-flow runner failed.');
  process.exitCode = 1;
} finally {
  await stop(browser);
  await stop(api);
  log.end();
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
