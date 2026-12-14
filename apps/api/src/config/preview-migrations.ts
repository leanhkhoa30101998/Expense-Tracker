import { createHash } from 'node:crypto';
import { z } from 'zod';

import type { PreviewControlPlane } from './preview-api.js';
import { migrationDataPath } from './preview.js';

const treeSchema = z.object({
  truncated: z.literal(false),
  tree: z
    .array(z.object({ path: z.string(), type: z.string(), mode: z.string(), sha: z.string() }))
    .max(20_000),
});

export interface AppliedPreviewMigration {
  name: string;
  checksum: string;
  finished: boolean;
  rolledBack: boolean;
}

export function verifyAppliedPreviewMigrations(
  files: Map<string, Buffer>,
  applied: AppliedPreviewMigration[],
) {
  for (const migration of applied) {
    if (migration.rolledBack) continue;
    const sql = files.get(`migrations/${migration.name}/migration.sql`);
    if (
      !migration.finished ||
      !sql ||
      createHash('sha256').update(sql).digest('hex') !== migration.checksum
    )
      throw new Error(
        'Applied preview migration changed/failed; owner must review cleanup and recreate, never reset automatically.',
      );
  }
}

export async function previewMigrationFiles(api: PreviewControlPlane) {
  const config = api.config;
  const reviewed = treeSchema.parse(
    await api.github(`/git/trees/${config.PREVIEW_SHA}?recursive=1`),
  );
  const trusted = treeSchema.parse(await api.github(`/git/trees/${config.GITHUB_SHA}?recursive=1`));
  const selected = reviewed.tree.filter((item) => migrationDataPath(item.path));
  if (
    !selected.some((item) => item.path === 'apps/api/prisma/schema.prisma') ||
    selected.some((item) => item.mode !== '100644' || item.type !== 'blob')
  )
    throw new Error('Migration input must contain regular schema/SQL data only.');
  for (const item of reviewed.tree.filter(
    (entry) => entry.type !== 'tree' && entry.path.startsWith('apps/api/prisma/migrations/'),
  ))
    if (!migrationDataPath(item.path)) throw new Error('Unexpected migration input file.');
  for (const original of trusted.tree.filter(
    (item) => item.path.startsWith('apps/api/prisma/migrations/') && item.type === 'blob',
  )) {
    if (!selected.some((item) => item.path === original.path && item.sha === original.sha))
      throw new Error('PR must preserve every existing trusted migration.');
  }
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const item of selected) {
    const blob = z
      .object({
        sha: z.string(),
        encoding: z.literal('base64'),
        size: z
          .number()
          .int()
          .max(2 * 1024 * 1024),
        content: z.string(),
      })
      .parse(await api.github(`/git/blobs/${item.sha}`));
    const bytes = Buffer.from(blob.content, 'base64');
    const hash = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    total += bytes.length;
    if (
      blob.sha !== item.sha ||
      hash !== item.sha ||
      blob.size !== bytes.length ||
      total > 20 * 1024 * 1024
    )
      throw new Error('Migration blob integrity/size mismatch.');
    files.set(item.path.slice('apps/api/prisma/'.length), bytes);
  }
  return files;
}
