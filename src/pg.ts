import { env } from './config.js';
import pg from 'pg';

const { Pool } = pg;

const pool = new Pool({
  connectionString: env.kbDatabaseUrl,
});

export interface BookChunk {
  id: string;
  cleanText: string;
  bookTitle: string;
  chapterNumber: number;
  canonStatus: string;
}

export async function fetchChunksByIds(ids: string[]): Promise<BookChunk[]> {
  if (ids.length === 0) {
    return [];
  }

  const result = await pool.query(
    `SELECT
       bc.id,
       COALESCE(bc."cleanText", bc.text) AS "cleanText",
       b.title AS "bookTitle",
       bc."chapterNumber",
       b."canonStatus"
     FROM "BookChunk" bc
     JOIN "Book" b ON bc."bookId" = b.id
     WHERE bc.id = ANY($1)`,
    [ids],
  );

  return result.rows.map((row) => ({
    id: row.id,
    cleanText: row.cleanText ?? '',
    bookTitle: row.bookTitle ?? '',
    chapterNumber: row.chapterNumber ?? 0,
    canonStatus: row.canonStatus ?? '',
  }));
}

export async function closePgPool(): Promise<void> {
  await pool.end();
}
