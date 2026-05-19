import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function mustGetEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing env: ${name}`);
  }

  return value;
}

function boolEnv(name: string, defaultValue: boolean): boolean {
  const value = process.env[name];

  if (value == null) {
    return defaultValue;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export function parseAllowedChatIds(value: string): Set<string> {
  return new Set(
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export const env = {
  botToken: mustGetEnv('BOT_TOKEN'),
  baseUrl: process.env.OPENAI_BASE_URL ?? 'https://openrouter.ai/api/v1',
  apiKey: mustGetEnv('OPENAI_API_KEY'),
  model: process.env.OPENAI_MODEL ?? 'openai/gpt-4o-mini',
  botDisplayName: process.env.BOT_DISPLAY_NAME ?? 'Дарий',
  databaseUrl: process.env.DATABASE_URL,
  botRole: process.env.BOT_ROLE ?? 'default',

  maxTimelineItems: Number(process.env.MAX_TIMELINE_ITEMS ?? 80),
  maxContextMessages: Number(process.env.MAX_CONTEXT_MESSAGES ?? 35),
  maxResponseTokens: Number(process.env.MAX_RESPONSE_TOKENS ?? 450),
  reasoningEffort: process.env.REASONING_EFFORT ?? 'low',
  verbosity: process.env.VERBOSITY ?? 'low',
  allowedChatIds: parseAllowedChatIds(process.env.ALLOWED_CHAT_IDS ?? ''),

  replyToMessages: boolEnv('REPLY_TO_MESSAGES', true),
  respondToPrivate: boolEnv('RESPOND_TO_PRIVATE', true),
  respondToMention: boolEnv('RESPOND_TO_MENTION', true),
  respondToName: boolEnv('RESPOND_TO_NAME', true),

  cooldownPerUserMs: Number(process.env.COOLDOWN_PER_USER_MS ?? 1500),

  ambientReplies: boolEnv('AMBIENT_REPLIES', false),
  ambientReplyChance: Number(process.env.AMBIENT_REPLY_CHANCE ?? 0.03),
  ambientMinIntervalMs: Number(process.env.AMBIENT_MIN_INTERVAL_MS ?? 30 * 60 * 1000),
  ambientContextMessages: Number(process.env.AMBIENT_CONTEXT_MESSAGES ?? 12),
  ambientRequireKeyword: boolEnv('AMBIENT_REQUIRE_KEYWORD', true),
  ambientKeywords: (process.env.AMBIENT_KEYWORDS ?? 'монстр,монстры,ночь,страх,страшно,магия,магическое,смерть,умер,труп,кровь,проклятие,демон,нечисть,вампир,упырь,кладбище,темнота,убью,убиться,пиздец,ахаха,лол,ору,хд,пхах,завтра точно,если я не,напомните,потом сделаю')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean),

  // Knowledge base
  kbQdrantUrl: process.env.KB_QDRANT_URL ?? 'http://localhost:26333',
  kbDatabaseUrl: process.env.KB_DATABASE_URL ?? 'postgresql://book_ai:book_ai_password@localhost:25433/book_ai_kb',
  kbCollection: process.env.KB_COLLECTION ?? 'book_chunks',
  kbCharacter: process.env.KB_CHARACTER ?? 'Дарий',
  kbSearchLimit: Number(process.env.KB_SEARCH_LIMIT ?? 8),

  // Embeddings
  embeddingUrl: process.env.EMBEDDING_URL ?? process.env.OPENAI_BASE_URL ?? 'https://openrouter.ai/api/v1',
  embeddingModel: process.env.EMBEDDING_MODEL ?? process.env.KB_EMBEDDING_MODEL ?? 'text-embedding-3-small',
};

const __dirname = dirname(fileURLToPath(import.meta.url));
export const promptPath = process.env.PROMPT_PATH ?? join(__dirname, '..', 'prompt', 'dariy.txt');
export const memoryPath = '/app/data/memory.json';
export const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379/0';
export const systemPrompt = readFileSync(promptPath, 'utf8').trim();

export let botId = 0;
export let botUsername = '';

export function setBotInfo(id: number, username: string) {
  botId = id;
  botUsername = username;
}
