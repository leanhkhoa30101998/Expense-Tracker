/** Neon runtime connections must use the pooler; local PostgreSQL keeps its native driver. */
export function databaseDriver(connectionString: string): 'pg' | 'neon' {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Expected a PostgreSQL connection URL.');
  }
  if (url.hostname.endsWith('.neon.tech')) {
    if (!/^ep-[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname)) {
      throw new Error('Neon runtime requires a pooled connection URL.');
    }
    if (url.searchParams.get('sslmode') !== 'require') {
      throw new Error('Neon runtime requires sslmode=require.');
    }
    const allowed = new Map([
      ['sslmode', 'require'],
      ['schema', 'public'],
      ['channel_binding', 'require'],
    ]);
    if (url.hash || (url.port && url.port !== '5432')) {
      throw new Error('Neon runtime requires the default PostgreSQL port and no fragment.');
    }
    for (const [key, value] of url.searchParams) {
      if (allowed.get(key) !== value || url.searchParams.getAll(key).length !== 1) {
        throw new Error('Neon runtime connection parameters are not allowed.');
      }
    }
    return 'neon';
  }
  return 'pg';
}
