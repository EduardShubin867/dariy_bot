import { env } from './config.js';
import type { EmbeddingVector } from './embedding.js';

export interface QdrantSearchResult {
  pointId: string;
  chunkId: string;
  score: number;
}

interface QdrantSearchResponse {
  result?: Array<{
    id?: unknown;
    score?: unknown;
    payload?: {
      chunkId?: unknown;
    };
  }>;
}

export async function searchByVector(
  vector: EmbeddingVector,
  options: {
    limit?: number;
    characters?: string[];
    canonStatus?: string;
  } = {},
): Promise<QdrantSearchResult[]> {
  const url = `${env.kbQdrantUrl.replace(/\/$/, '')}/collections/${env.kbCollection}/points/search`;

  const must: Array<Record<string, unknown>> = [];

  if (options.characters && options.characters.length > 0) {
    must.push({ key: 'characters', match: { any: options.characters } });
  }

  if (options.canonStatus) {
    must.push({ key: 'canonStatus', match: { value: options.canonStatus } });
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      vector,
      limit: options.limit ?? 10,
      with_payload: ['chunkId'],
      filter: must.length > 0 ? { must } : undefined,
    }),
  });

  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(`Qdrant search failed: ${response.status} ${response.statusText} ${responseText}`.trim());
  }

  const data = JSON.parse(responseText) as QdrantSearchResponse;

  return (data.result ?? []).flatMap((item) => {
    const pointId = typeof item.id === 'string' ? item.id : undefined;
    const chunkId = typeof item.payload?.chunkId === 'string' ? item.payload.chunkId : undefined;
    const score = typeof item.score === 'number' ? item.score : undefined;

    if (!pointId || !chunkId || score === undefined) {
      return [];
    }

    return [{ pointId, chunkId, score }];
  });
}
