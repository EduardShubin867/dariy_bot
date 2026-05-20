import { env } from './config.js';
import { redis } from './redis.js';
import type { TimelineItem } from './types.js';

const TIMELINE_PREFIX = 'dariy:timeline:';
const MSG_PREFIX = 'dariy:msg:';
const MSG_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function timelineKey(sessionKey: string): string {
  return `${TIMELINE_PREFIX}${sessionKey}`;
}

function messageKey(sessionKey: string, messageId: number): string {
  return `${MSG_PREFIX}${sessionKey}:${messageId}`;
}

export async function findStoredMessage(
  sessionKey: string,
  messageId: number,
): Promise<TimelineItem | null> {
  const raw = await redis.get(messageKey(sessionKey, messageId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as TimelineItem;
  } catch {
    return null;
  }
}

export async function appendTimeline(sessionKey: string, item: TimelineItem): Promise<void> {
  const key = timelineKey(sessionKey);
  const itemJson = JSON.stringify(item);

  const pipeline = redis.pipeline();
  pipeline.rpush(key, itemJson);
  pipeline.ltrim(key, -env.maxTimelineItems, -1);
  pipeline.set(messageKey(sessionKey, item.messageId), itemJson, 'EX', MSG_TTL_SECONDS);
  await pipeline.exec();
}

export async function getRecentContext(
  sessionKey: string,
  currentMessageId: number | null,
  limit: number = env.maxContextMessages,
): Promise<TimelineItem[]> {
  const key = timelineKey(sessionKey);
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : env.maxContextMessages;
  const raw = await redis.lrange(key, -safeLimit, -1);

  const items: TimelineItem[] = [];
  for (const str of raw) {
    try {
      const item = JSON.parse(str) as TimelineItem;
      if (item.messageId !== currentMessageId) {
        items.push(item);
      }
    } catch {
      // ignore malformed
    }
  }

  return items;
}

export function formatTimelineItem(item: TimelineItem): string {
  const time = new Date(item.timestamp).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const replyPart =
    item.replyToText && item.replyToAuthorName
      ? ` [ответ на ${item.replyToAuthorName}: ${item.replyToText}]`
      : '';

  const roleLabel = item.role === 'assistant' ? 'Дарий' : item.authorName;

  return `${time} ${roleLabel}: ${item.text}${replyPart}`;
}

export async function findUserInTimeline(
  sessionKey: string,
  name: string,
): Promise<{ userId: number; username: string | null; firstName: string } | null> {
  const key = timelineKey(sessionKey);
  const raw = await redis.lrange(key, -env.maxTimelineItems, -1);

  const normalized = name.toLowerCase().trim();

  // Search backwards to find the most recent mention
  for (let i = raw.length - 1; i >= 0; i--) {
    try {
      const item = JSON.parse(raw[i]) as TimelineItem;
      if (item.role !== 'user' || !item.userId) continue;

      const authorLower = item.authorName.toLowerCase();
      if (authorLower === normalized || authorLower.includes(normalized)) {
        return {
          userId: item.userId,
          username: item.username ?? null,
          firstName: item.authorName,
        };
      }
    } catch {
      // ignore malformed
    }
  }

  return null;
}
