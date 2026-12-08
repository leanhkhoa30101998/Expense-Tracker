import { defineConfig } from 'prisma/config';

import { databaseEnvironment } from './database.js';

const environment = databaseEnvironment();
const url = environment.DIRECT_URL ?? environment.DATABASE_URL;

export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: { path: '../../prisma/migrations' },
  ...(url ? { datasource: { url } } : {}),
});
