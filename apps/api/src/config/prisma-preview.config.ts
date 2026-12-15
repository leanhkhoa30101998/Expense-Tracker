import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { z } from 'zod';

import { readMigrationEnv, readPreviewEnv } from './env.js';
import { authorizeMigration } from './migration-guard.js';
import { PreviewControlPlane } from './preview-api.js';
import { previewFailureDiagnostic } from './preview-diagnostics.js';

let stage = 'configuration';
async function migrationConfig() {
  const config = readPreviewEnv();
  const api = new PreviewControlPlane(config);
  stage = 'pr';
  await api.checkPR();
  stage = 'neon-scope';
  await api.checkNeonScope();
  stage = 'state';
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
  stage = 'branch';
  const branch = await api.branch(false);
  if (!branch || branch.id !== state.branch) throw new Error('Preview branch identity changed.');
  stage = 'identity';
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

  stage = 'definition';
  return defineConfig({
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
}

export default await migrationConfig().catch((error: unknown) => {
  // The parent captures this marker and emits only known stage/category enums.
  console.error(
    `PREVIEW_PRISMA_CONFIG_FAILURE:${stage}:${JSON.stringify(previewFailureDiagnostic(stage, error))}`,
  );
  throw new Error('Preview migration configuration refused.');
});
