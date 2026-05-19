import { Context } from 'grammy';
import { env } from './config.js';
import { getText, isPrivateChat, isReplyToBot, getSenderChatName } from './telegram.js';
import { hasBotMention, DARIY_RE } from './text.js';

const lastUserHit = new Map<string, number>();

export async function shouldRespond(ctx: Context, sessionKey: string): Promise<{ ok: boolean; reason: string }> {
  const text = getText(ctx).trim();

  if (!ctx.message || !ctx.chat) {
    return { ok: false, reason: 'no_message' };
  }

  if (ctx.from?.is_bot && !getSenderChatName(ctx)) {
    return { ok: false, reason: 'from_bot' };
  }

  if (text.startsWith('/')) {
    return { ok: false, reason: 'command' };
  }

  if (isPrivateChat(ctx) && env.respondToPrivate) {
    return { ok: true, reason: 'private' };
  }

  if (env.replyToMessages && (await isReplyToBot(ctx, sessionKey))) {
    return { ok: true, reason: 'reply_to_bot' };
  }

  if (env.respondToMention && hasBotMention(text)) {
    return { ok: true, reason: 'mention' };
  }

  if (env.respondToName && DARIY_RE.test(text)) {
    return { ok: true, reason: 'name' };
  }

  return { ok: false, reason: 'no_trigger' };
}

export function checkCooldown(ctx: Context): boolean {
  const fromId = ctx.from?.id;
  const chatId = ctx.chat?.id;

  if (!fromId || !chatId) {
    return true;
  }

  const key = `${chatId}:${fromId}`;
  const now = Date.now();
  const last = lastUserHit.get(key) ?? 0;

  if (now - last < env.cooldownPerUserMs) {
    return false;
  }

  lastUserHit.set(key, now);

  return true;
}
