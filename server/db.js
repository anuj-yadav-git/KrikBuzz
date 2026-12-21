import pg from 'pg';

export function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const url = new URL(connectionString);
  const remote = !['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  return new pg.Pool({
    connectionString,
    max: 10,
    ...(remote && process.env.PGSSL !== 'disable' ? { ssl: { rejectUnauthorized: true } } : {}),
  });
}

export async function transaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function migrate(pool) {
  const { readdir, readFile } = await import('node:fs/promises');
  const dir = new URL('./migrations/', import.meta.url);
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(73184001)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    for (const name of (await readdir(dir)).filter(n => n.endsWith('.sql')).sort()) {
      if ((await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).rowCount) continue;
      await client.query(await readFile(new URL(name, dir), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
    }
  });
}
