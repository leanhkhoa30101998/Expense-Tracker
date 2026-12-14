import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { z } from 'zod';

import { readMigrationEnv, readPreviewEnv } from './env.js';
import { authorizeMigration } from './migration-guard.js';
import { PreviewControlPlane } from './preview-api.js';

const config = readPreviewEnv();
const api = new PreviewControlPlane(config);
await api.checkPR();
await api.checkNeonScope();
const state = z
  .object({ branch: z.string(), endpoint: z.string() })
  .parse(
    JSON.parse(
      await readFile(
        new URL('../../../../node_modules/preview-state.json', import.meta.url),
        'utf8',
      ),
    ),
  );
const branch = await api.branch(false);
if (!branch || branch.id !== state.branch) throw new Error('Preview branch identity changed.');
const url = await authorizeMigration(
  readMigrationEnv({
    ...process.env,
    MIGRATION_TARGET: 'preview',
    PR_NUMBER: config.PREVIEW_PR_NUMBER,
    NEON_API_KEY: config.NEON_PREVIEW_API_KEY,
    NEON_PROJECT_ID: config.NEON_PREVIEW_PROJECT_ID,
    NEON_BRANCH_ID: state.branch,
    NEON_ENDPOINT_ID: state.endpoint,
  }),
);

export default defineConfig({
  schema: fileURLToPath(
    new URL('../../../../node_modules/preview-schema/schema.prisma', import.meta.url),
  ),
  migrations: {
    path: fileURLToPath(
      new URL('../../../../node_modules/preview-schema/migrations/', import.meta.url),
    ),
  },
  datasource: { url },
});
