import pg from 'pg';

const { Pool } = pg;

const databaseUrl = process.env.DATABASE_URL;

export let pool: pg.Pool | null = null;

if (databaseUrl) {
  pool = new Pool({ connectionString: databaseUrl });

  pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });
} else {
  console.log('Memory database is disabled: DATABASE_URL is not set');
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  if (!pool) {
    throw new Error('Database pool is not initialized: DATABASE_URL is not set');
  }
  return pool.query<T>(text, params);
}
