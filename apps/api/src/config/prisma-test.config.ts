import { defineConfig } from 'prisma/config';

import { testDatabaseUrl } from './database.js';

export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: { path: '../../prisma/migrations' },
  datasource: { url: testDatabaseUrl() },
});
