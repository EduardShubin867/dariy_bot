import { Context } from 'grammy';
import { botId, env } from './config.js';
import { findStoredMessage } from './memory.js';
import type { ReplyContext } from './types.js';

export function getSessionKey(ctx: Context): string {
  const chatId = ctx.chat?.id ?? 'unknown-chat';

  const message = ctx.message as { message_thread_id?: number } | undefined;
  const threadId = message?.message_thread_id;

  return threadId ? `${chatId}:${threadId}` : String(chatId);
}

export function getSenderChatName(ctx: Context): string | null {
  const message = ctx.message as {
    sender_chat?: {
      id?: number;
      title?: string;
      username?: string;
      type?: string;
    };
  } | undefined;

  const senderChat = message?.sender_chat;

  if (!senderChat) {
    return null;
  }

  return senderChat.title || senderChat.username || `chat_${senderChat.id ?? 'unknown'}`;
}

export function getSenderName(ctx: Context): string {
  const senderChatName = getSenderChatName(ctx);

  if (senderChatName) {
    return senderChatName;
  }

  const from = ctx.from;

  if (!from) {
    return 'Неизвестный';
  }

  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();

  return name || from.username || `user_${from.id}`;
}

export function getUserNameFromTelegramUser(user: unknown): string {
  const u = user as {
    first_name?: string;
    last_name?: string;
    username?: string;
    id?: number;
  } | null;

  if (!u) {
    return 'Неизвестный';
  }

  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();

  return name || u.username || `user_${u.id ?? 'unknown'}`;
}

export function isPrivateChat(ctx: Context): boolean {
  return ctx.chat?.type === 'private';
}

export function extractTextFromAnyMessage(message: unknown): string {
  const msg = message as {
    text?: string;
    caption?: string;
    photo?: unknown;
    sticker?: unknown;
    voice?: unknown;
    video?: unknown;
    document?: { file_name?: string };
  } | null;

  if (!msg) {
    return '';
  }

  if (typeof msg.text === 'string' && msg.text.trim()) {
    return msg.text.trim();
  }

  if (typeof msg.caption === 'string' && msg.caption.trim()) {
    return msg.caption.trim();
  }

  if (msg.photo) {
    return '[фото]';
  }

  if (msg.sticker) {
    return '[стикер]';
  }

  if (msg.voice) {
    return '[голосовое сообщение]';
  }

  if (msg.video) {
    return '[видео]';
  }

  if (msg.document) {
    return `[файл${msg.document.file_name ? `: ${msg.document.file_name}` : ''}]`;
  }

  return '[сообщение без текста]';
}

export function getText(ctx: Context): string {
  return extractTextFromAnyMessage(ctx.message);
}

export function getMessageId(ctx: Context): number | null {
  return ctx.message?.message_id ?? null;
}

export function getReplyToMessage(ctx: Context): unknown | null {
  const msg = ctx.message as { reply_to_message?: unknown } | undefined;

  return msg?.reply_to_message ?? null;
}

export function getReplyToMessageId(replyMessage: unknown): number | null {
  const reply = replyMessage as { message_id?: number } | null;

  return typeof reply?.message_id === 'number' ? reply.message_id : null;
}

export async function getReplyContext(ctx: Context, sessionKey: string): Promise<ReplyContext | null> {
  const replyMessage = getReplyToMessage(ctx);

  if (!replyMessage) {
    return null;
  }

  const replyMessageId = getReplyToMessageId(replyMessage);

  if (!replyMessageId) {
    return null;
  }

  const stored = await findStoredMessage(sessionKey, replyMessageId);

  const reply = replyMessage as {
    from?: {
      id?: number;
      is_bot?: boolean;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };

  const from = reply.from;
  const isBotMessage = from?.id === botId || stored?.role === 'assistant';

  return {
    messageId: replyMessageId,
    authorName: stored?.authorName ?? getUserNameFromTelegramUser(from),
    text: stored?.text ?? extractTextFromAnyMessage(replyMessage),
    isBotMessage,
  };
}

export async function isReplyToBot(ctx: Context, sessionKey: string): Promise<boolean> {
  const reply = await getReplyContext(ctx, sessionKey);

  return Boolean(reply?.isBotMessage);
}

export async function withTyping(ctx: Context, task: () => Promise<string>): Promise<string> {
  let active = true;

  const threadId =
    ctx.message && 'message_thread_id' in ctx.message
      ? ctx.message.message_thread_id
      : undefined;

  const tick = async () => {
    while (active) {
      try {
        await ctx.api.sendChatAction(ctx.chat!.id, 'typing', {
          message_thread_id: threadId,
        });
      } catch {
        // ignore typing errors
      }

      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
  };

  const typingPromise = tick();

  try {
    return await task();
  } finally {
    active = false;
    await typingPromise.catch(() => undefined);
  }
}

export async function replyToCurrentMessage(ctx: Context, text: string) {
  const threadId =
    ctx.message && 'message_thread_id' in ctx.message
      ? ctx.message.message_thread_id
      : undefined;

  return ctx.reply(text, {
    message_thread_id: threadId,
    reply_parameters: {
      message_id: ctx.message!.message_id,
      allow_sending_without_reply: true,
    },
  });
}

export function isAllowedChat(ctx: Context): boolean {
  if (env.allowedChatIds.size === 0) {
    return true;
  }

  const chatId = ctx.chat?.id;

  if (chatId == null) {
    return false;
  }

  return env.allowedChatIds.has(String(chatId));
}
