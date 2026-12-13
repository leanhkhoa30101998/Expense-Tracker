import { defineConfig } from 'prisma/config';

import { readMigrationEnv } from './env.js';
import { authorizeMigration } from './migration-guard.js';

const url = await authorizeMigration(readMigrationEnv());

export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: { path: '../../prisma/migrations' },
  datasource: { url },
});
