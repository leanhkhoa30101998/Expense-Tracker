import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaNeon } from '@prisma/adapter-neon';

import { databaseDriver } from '../config/connection.js';
import { PrismaClient } from '../generated/prisma/client.js';

export type Database = PrismaClient;

export function createPrismaClient(connectionString: string): Database {
  const adapter =
    databaseDriver(connectionString) === 'neon'
      ? new PrismaNeon({ connectionString })
      : new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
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
