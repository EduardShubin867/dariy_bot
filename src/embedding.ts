import { env } from './config.js';

export type EmbeddingVector = number[];

interface OpenAiEmbeddingResponse {
  data?: Array<{
    embedding?: unknown;
  }>;
  error?: {
    message?: string;
  };
}

export async function embedOne(input: string): Promise<EmbeddingVector> {
  const [embedding] = await embed([input]);
  return embedding;
}

export async function embed(inputs: string[]): Promise<EmbeddingVector[]> {
  const apiKey = env.apiKey;
  const baseUrl = env.embeddingUrl.replace(/\/$/, '');

  const allEmbeddings: EmbeddingVector[] = [];
  const batchSize = 100;

  for (let i = 0; i < inputs.length; i += batchSize) {
    const batch = inputs.slice(i, i + batchSize);

    const response = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.embeddingModel,
        input: batch,
      }),
    });

    const body = (await response.json()) as OpenAiEmbeddingResponse;

    if (!response.ok) {
      throw new Error(body.error?.message ?? `Embeddings request failed with ${response.status}.`);
    }

    if (!Array.isArray(body.data) || body.data.length !== batch.length) {
      throw new Error('Embeddings response did not match the requested input.');
    }

    const batchEmbeddings = body.data.map((item) => parseEmbedding(item.embedding));
    allEmbeddings.push(...batchEmbeddings);
  }

  return allEmbeddings;
}

function parseEmbedding(value: unknown): EmbeddingVector {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'number')) {
    throw new Error('Embeddings response contained an invalid vector.');
  }

  return value as EmbeddingVector;
}
