import { readFileSync } from 'node:fs';
import { redis } from './redis.js';
import type { MemoryStore } from './types.js';

const memoryPath = process.env.MIGRATE_MEMORY_PATH ?? '/app/data/memory.json';

async function migrate() {
  console.log('Reading memory.json...');
  const raw = readFileSync(memoryPath, 'utf8');
  const store = JSON.parse(raw) as MemoryStore;

  let totalSessions = 0;
  let totalItems = 0;

  for (const [sessionKey, session] of Object.entries(store)) {
    if (!session.timeline || session.timeline.length === 0) continue;

    const timelineKey = `dariy:timeline:${sessionKey}`;
    const pipeline = redis.pipeline();

    for (const item of session.timeline) {
      const json = JSON.stringify(item);
      pipeline.rpush(timelineKey, json);
      pipeline.set(`dariy:msg:${sessionKey}:${item.messageId}`, json, 'EX', 7 * 24 * 60 * 60);
    }

    pipeline.ltrim(timelineKey, -80, -1);
    await pipeline.exec();

    totalSessions++;
    totalItems += session.timeline.length;
    console.log(`Migrated session ${sessionKey}: ${session.timeline.length} items`);
  }

  console.log(`Done. Migrated ${totalItems} items across ${totalSessions} sessions.`);
  await redis.quit();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
