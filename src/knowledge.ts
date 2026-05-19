import { env } from './config.js';
import { embedOne } from './embedding.js';
import { searchByVector } from './qdrant.js';
import { fetchChunksByIds } from './pg.js';
import type { BookChunk } from './pg.js';

export interface KnowledgeResult {
  chunk: BookChunk;
  score: number;
}

export async function searchKnowledge(question: string): Promise<KnowledgeResult[]> {
  const embedding = await embedOne(question);

  const searchResults = await searchByVector(embedding, {
    limit: env.kbSearchLimit,
    characters: [env.kbCharacter],
    canonStatus: 'CANON',
  });

  if (searchResults.length === 0) {
    return [];
  }

  const chunkIds = searchResults.map((r) => r.chunkId);
  const chunks = await fetchChunksByIds(chunkIds);
  const chunksById = new Map(chunks.map((c) => [c.id, c]));

  return searchResults.flatMap((result) => {
    const chunk = chunksById.get(result.chunkId);
    if (!chunk) return [];
    return [{ chunk, score: result.score }];
  });
}
