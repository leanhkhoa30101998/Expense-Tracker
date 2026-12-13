import { buildApp } from './build-app.js';
import { ConfigurationError, readEnv } from './config/env.js';
import { disconnectPrismaClient } from './plugins/prisma.js';

async function main() {
  const config = readEnv();
  const app = buildApp({ config });
  let closing = false;

  function shutdown() {
    if (closing) return;
    closing = true;
    void app
      .close()
      .then(disconnectPrismaClient)
      .catch(() => {
        app.log.error('Không thể đóng API an toàn.');
        process.exitCode = 1;
      });
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  await app.listen({ host: config.HOST, port: config.PORT });
}

await main().catch((error: unknown) => {
  console.error(error instanceof ConfigurationError ? error.message : 'Không thể khởi động API.');
  process.exitCode = 1;
});
