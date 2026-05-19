import { Context } from 'grammy';
import { env } from './config.js';
import { getText, isPrivateChat, isReplyToBot, getSenderChatName } from './telegram.js';
import { hasBotMention, DARIY_RE } from './text.js';
import { redis } from './redis.js';
import { getRecentContext } from './memory.js';

const lastUserHit = new Map<string, number>();

export async function shouldRespond(ctx: Context, sessionKey: string): Promise<{ ok: boolean; reason: string }> {
  const text = getText(ctx).trim();

  if (!ctx.message || !ctx.chat) return { ok: false, reason: 'no_message' };
  if (ctx.from?.is_bot && !getSenderChatName(ctx)) return { ok: false, reason: 'from_bot' };
  if (text.startsWith('/')) return { ok: false, reason: 'command' };
  if (isPrivateChat(ctx) && env.respondToPrivate) return { ok: true, reason: 'private' };
  if (env.replyToMessages && (await isReplyToBot(ctx, sessionKey))) return { ok: true, reason: 'reply_to_bot' };
  if (env.respondToMention && hasBotMention(text)) return { ok: true, reason: 'mention' };
  if (env.respondToName && DARIY_RE.test(text)) return { ok: true, reason: 'name' };

  return { ok: false, reason: 'no_trigger' };
}

export async function shouldAmbientRespond(ctx: Context, sessionKey: string): Promise<{ ok: boolean; reason: string }> {
  const text = getText(ctx).trim().toLowerCase();

  if (!env.ambientReplies) return { ok: false, reason: 'ambient_disabled' };
  if (!ctx.message || !ctx.chat) return { ok: false, reason: 'no_message' };
  if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') return { ok: false, reason: 'not_group' };
  if (isPrivateChat(ctx) || text.startsWith('/')) return { ok: false, reason: 'command_or_private' };
  if (ctx.from?.is_bot && !getSenderChatName(ctx)) return { ok: false, reason: 'from_bot' };

  const cooldownKey = `dariy:ambient:last:${sessionKey}`;
  const last = await redis.get(cooldownKey);
  if (last && Date.now() - Number(last) < env.ambientMinIntervalMs) return { ok: false, reason: 'ambient_interval' };

  if (env.ambientRequireKeyword) {
    const recent = await getRecentContext(sessionKey, null);
    const haystack = [text, ...recent.slice(-env.ambientContextMessages).map((i) => i.text.toLowerCase())].join(' ');
    const hasKeyword = env.ambientKeywords.some((k) => haystack.includes(k));
    if (!hasKeyword) return { ok: false, reason: 'ambient_no_keyword' };
  }

  if (Math.random() > env.ambientReplyChance) return { ok: false, reason: 'ambient_random_skip' };

  await redis.set(cooldownKey, String(Date.now()), 'PX', env.ambientMinIntervalMs + 300000);
  return { ok: true, reason: 'ambient' };
}

export function checkCooldown(ctx: Context): boolean {
  const fromId = ctx.from?.id;
  const chatId = ctx.chat?.id;

  if (!fromId || !chatId) return true;

  const key = `${chatId}:${fromId}`;
  const now = Date.now();
  const last = lastUserHit.get(key) ?? 0;

  if (now - last < env.cooldownPerUserMs) return false;

  lastUserHit.set(key, now);
  return true;
}
