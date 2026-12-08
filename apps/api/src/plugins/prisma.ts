import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client.js';

export type Database = PrismaClient;

export function createPrismaClient(connectionString: string): Database {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

// One client per process/serverless instance; no connection is opened until the first query.
let shared: Database | undefined;

export function getPrismaClient(connectionString: string): Database {
  shared ??= createPrismaClient(connectionString);
  return shared;
}

export async function disconnectPrismaClient() {
  await shared?.$disconnect();
  shared = undefined;
}
