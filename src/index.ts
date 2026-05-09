import 'dotenv/config';
import { Bot, Context } from 'grammy';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

type ChatRole = 'system' | 'user' | 'assistant';

type ChatMessage = {
  role: ChatRole;
  content: string;
};

type TimelineItem = {
  messageId: number;
  role: 'user' | 'assistant';
  authorName: string;
  text: string;
  timestamp: number;
  replyToMessageId?: number;
  replyToAuthorName?: string;
  replyToText?: string;
};

type StoredSession = {
  timeline: TimelineItem[];
};

type MemoryStore = Record<string, StoredSession>;

type ReplyContext = {
  messageId: number;
  authorName: string;
  text: string;
  isBotMessage: boolean;
};

const env = {
  botToken: mustGetEnv('BOT_TOKEN'),
  baseUrl: process.env.OPENAI_BASE_URL ?? 'https://openrouter.ai/api/v1',
  apiKey: mustGetEnv('OPENAI_API_KEY'),
  model: process.env.OPENAI_MODEL ?? 'openai/gpt-4o-mini',
  botDisplayName: process.env.BOT_DISPLAY_NAME ?? 'Дарий',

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
};

const promptPath = '/app/prompt/dariy.txt';
const memoryPath = '/app/data/memory.json';

const systemPrompt = readFileSync(promptPath, 'utf8').trim();

const bot = new Bot(env.botToken);

let botId = 0;
let botUsername = '';

const memory = loadMemory(memoryPath);
const lastUserHit = new Map<string, number>();

const DARIY_RE =
  /(^|[^А-Яа-яA-Za-zЁё])([Дд]арий|[Дд]ария|[Дд]арию|[Дд]арием|[Дд]арии|[Дд]ари|[Дд]арик|Dariy|dariy|Darius|darius)([^А-Яа-яA-Za-zЁё]|$)/;

function parseAllowedChatIds(value: string): Set<string> {
  return new Set(
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function isAllowedChat(ctx: Context): boolean {
  if (env.allowedChatIds.size === 0) {
    return true;
  }

  const chatId = ctx.chat?.id;

  if (chatId == null) {
    return false;
  }

  return env.allowedChatIds.has(String(chatId));
}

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

function loadMemory(path: string): MemoryStore {
  try {
    if (!existsSync(path)) {
      return {};
    }

    return JSON.parse(readFileSync(path, 'utf8')) as MemoryStore;
  } catch (error) {
    console.error('Failed to load memory:', error);
    return {};
  }
}

function saveMemory(path: string, store: MemoryStore): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(store, null, 2));
  } catch (error) {
    console.error('Failed to save memory:', error);
  }
}

function getSessionKey(ctx: Context): string {
  const chatId = ctx.chat?.id ?? 'unknown-chat';

  const message = ctx.message as { message_thread_id?: number } | undefined;
  const threadId = message?.message_thread_id;

  return threadId ? `${chatId}:${threadId}` : String(chatId);
}

function getSenderChatName(ctx: Context): string | null {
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

function getSenderName(ctx: Context): string {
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

function getUserNameFromTelegramUser(user: unknown): string {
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

function isPrivateChat(ctx: Context): boolean {
  return ctx.chat?.type === 'private';
}

function extractTextFromAnyMessage(message: unknown): string {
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

function getText(ctx: Context): string {
  return extractTextFromAnyMessage(ctx.message);
}

function getMessageId(ctx: Context): number | null {
  return ctx.message?.message_id ?? null;
}

function getReplyToMessage(ctx: Context): unknown | null {
  const msg = ctx.message as { reply_to_message?: unknown } | undefined;

  return msg?.reply_to_message ?? null;
}

function getReplyToMessageId(replyMessage: unknown): number | null {
  const reply = replyMessage as { message_id?: number } | null;

  return typeof reply?.message_id === 'number' ? reply.message_id : null;
}

function findStoredMessage(sessionKey: string, messageId: number): TimelineItem | null {
  const session = memory[sessionKey];

  if (!session) {
    return null;
  }

  return session.timeline.find((item) => item.messageId === messageId) ?? null;
}

function getReplyContext(ctx: Context, sessionKey: string): ReplyContext | null {
  const replyMessage = getReplyToMessage(ctx);

  if (!replyMessage) {
    return null;
  }

  const replyMessageId = getReplyToMessageId(replyMessage);

  if (!replyMessageId) {
    return null;
  }

  const stored = findStoredMessage(sessionKey, replyMessageId);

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

function isReplyToBot(ctx: Context, sessionKey: string): boolean {
  const reply = getReplyContext(ctx, sessionKey);

  return Boolean(reply?.isBotMessage);
}

function hasBotMention(text: string): boolean {
  if (!botUsername) {
    return false;
  }

  return text.toLowerCase().includes(`@${botUsername.toLowerCase()}`);
}

function cleanTriggerText(text: string): string {
  let cleaned = text;

  if (botUsername) {
    cleaned = cleaned.replaceAll(new RegExp(`@${escapeRegExp(botUsername)}`, 'gi'), '');
  }

  cleaned = cleaned.replace(DARIY_RE, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  return cleaned || text.trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function shouldRespond(ctx: Context, sessionKey: string): { ok: boolean; reason: string } {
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

  if (env.replyToMessages && isReplyToBot(ctx, sessionKey)) {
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

function checkCooldown(ctx: Context): boolean {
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

function appendTimeline(sessionKey: string, item: TimelineItem): void {
  const session = memory[sessionKey] ?? { timeline: [] };

  session.timeline.push(item);
  session.timeline = session.timeline.slice(-env.maxTimelineItems);

  memory[sessionKey] = session;
  saveMemory(memoryPath, memory);
}

function getRecentContext(sessionKey: string, currentMessageId: number | null): TimelineItem[] {
  const session = memory[sessionKey] ?? { timeline: [] };

  return session.timeline
    .filter((item) => item.messageId !== currentMessageId)
    .slice(-env.maxContextMessages);
}

function formatTimelineItem(item: TimelineItem): string {
  const time = new Date(item.timestamp).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const replyPart =
    item.replyToText && item.replyToAuthorName
      ? ` [ответ на ${item.replyToAuthorName}: ${item.replyToText}]`
      : '';

  const roleLabel = item.role === 'assistant' ? env.botDisplayName : item.authorName;

  return `${time} ${roleLabel}: ${item.text}${replyPart}`;
}

function buildMessages(params: {
  sessionKey: string;
  currentMessageId: number | null;
  senderName: string;
  userText: string;
  replyContext: ReplyContext | null;
}): ChatMessage[] {
  const recentContext = getRecentContext(params.sessionKey, params.currentMessageId);

  const contextText = recentContext.length
    ? recentContext.map(formatTimelineItem).join('\n')
    : 'Контекста пока нет.';

  const replyText = params.replyContext
    ? [
        `Пользователь отвечает реплаем именно на это сообщение:`,
        `${params.replyContext.authorName}: ${params.replyContext.text}`,
        params.replyContext.isBotMessage
          ? `Это было предыдущее сообщение Дария. Продолжай именно эту ветку.`
          : `Это было сообщение другого участника чата. Учитывай его как конкретный объект ответа.`,
      ].join('\n')
    : 'Пользователь не отвечает реплаем на конкретное сообщение.';

  return [
    {
      role: 'system',
      content: systemPrompt,
    },
    {
      role: 'system',
      content: [
        'Ниже короткий контекст последних сообщений Telegram-чата.',
        'Это только фон беседы. Не отвечай на старые сообщения отдельно.',
        'Используй его, чтобы понимать тему, шутки, участников и настроение.',
        '',
        contextText,
      ].join('\n'),
    },
    {
      role: 'system',
      content: replyText,
    },
    {
      role: 'user',
      content: [
        'Последнее сообщение, на которое нужно ответить сейчас:',
        `${params.senderName}: ${params.userText}`,
        '',
        'Ответь только на это последнее сообщение.',
      ].join('\n'),
    },
  ];
}

async function askModel(messages: ChatMessage[]): Promise<string> {
  const response = await fetch(`${env.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://telegram.local',
      'X-Title': 'Dariy Telegram Bot',
    },
    body: JSON.stringify({
      model: env.model,
      messages,
      reasoning_effort: env.reasoningEffort,
      verbosity: env.verbosity,
      max_completion_tokens: env.maxResponseTokens,
    }),
  });

  const raw = await response.text();

  if (!response.ok) {
    throw new Error(`LLM error ${response.status}: ${raw}`);
  }

  const data = JSON.parse(raw) as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };

  const content = data.choices?.[0]?.message?.content?.trim();

  if (!content) {
    throw new Error(`Empty model response: ${raw}`);
  }

  return content;
}

async function withTyping(ctx: Context, task: () => Promise<string>): Promise<string> {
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

function buildIncomingTimelineItem(ctx: Context, sessionKey: string): TimelineItem | null {
  const messageId = getMessageId(ctx);
  const text = getText(ctx).trim();

  if (!messageId || !text) {
    return null;
  }

  const replyContext = getReplyContext(ctx, sessionKey);

  return {
    messageId,
    role: 'user',
    authorName: getSenderName(ctx),
    text,
    timestamp: Date.now(),
    replyToMessageId: replyContext?.messageId,
    replyToAuthorName: replyContext?.authorName,
    replyToText: replyContext?.text,
  };
}

async function replyToCurrentMessage(ctx: Context, text: string) {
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

bot.on('message', async (ctx) => {
  if (!isAllowedChat(ctx)) {
    console.log('Ignored message from non-allowed chat', {
      chatId: ctx.chat?.id,
      chatType: ctx.chat?.type,
      senderChat: getSenderChatName(ctx),
      from: ctx.from
        ? {
            id: ctx.from.id,
            username: ctx.from.username,
            firstName: ctx.from.first_name,
            isBot: ctx.from.is_bot,
          }
        : null,
      text: getText(ctx),
    });
    return;
  }

  const sessionKey = getSessionKey(ctx);
  const incomingItem = buildIncomingTimelineItem(ctx, sessionKey);

  if (!ctx.message || !ctx.chat) {
    return;
  }

  if (ctx.from?.is_bot && !getSenderChatName(ctx)) {
    return;
  }

  const trigger = shouldRespond(ctx, sessionKey);

  if (!trigger.ok) {
    if (incomingItem) {
      appendTimeline(sessionKey, incomingItem);
    }

    return;
  }

  if (!checkCooldown(ctx)) {
    console.log('Dropped by cooldown');

    if (incomingItem) {
      appendTimeline(sessionKey, incomingItem);
    }

    return;
  }

  const rawText = getText(ctx).trim();
  const userText = cleanTriggerText(rawText);
  const senderName = getSenderName(ctx);
  const currentMessageId = getMessageId(ctx);
  const replyContext = getReplyContext(ctx, sessionKey);

  console.log({
    chat: ctx.chat.id,
    user: senderName,
    reason: trigger.reason,
    text: rawText,
    senderChat: getSenderChatName(ctx),
    from: ctx.from
      ? {
          id: ctx.from.id,
          username: ctx.from.username,
          firstName: ctx.from.first_name,
          isBot: ctx.from.is_bot,
        }
      : null,
    replyTo: replyContext
      ? {
          author: replyContext.authorName,
          text: replyContext.text,
          isBotMessage: replyContext.isBotMessage,
        }
      : null,
  });

  try {
    const messages = buildMessages({
      sessionKey,
      currentMessageId,
      senderName,
      userText,
      replyContext,
    });

    const answer = await withTyping(ctx, () => askModel(messages));

    if (incomingItem) {
      appendTimeline(sessionKey, incomingItem);
    }

    const sent = await replyToCurrentMessage(ctx, answer);

    appendTimeline(sessionKey, {
      messageId: sent.message_id,
      role: 'assistant',
      authorName: env.botDisplayName,
      text: answer,
      timestamp: Date.now(),
      replyToMessageId: currentMessageId ?? undefined,
      replyToAuthorName: senderName,
      replyToText: rawText,
    });
  } catch (error) {
    console.error('Failed to process message:', error);

    await replyToCurrentMessage(
      ctx,
      'Тц. Что-то в темноте хрустнуло не так. Повтори, радость моя.',
    ).catch(() => undefined);
  }
});

async function main() {
  const me = await bot.api.getMe();

  botId = me.id;
  botUsername = me.username ?? '';

  console.log(`Started as @${botUsername}, id=${botId}`);

  try {
    await bot.api.deleteWebhook({
      drop_pending_updates: false,
    });

    console.log('Webhook deleted or was not set');
  } catch (error) {
    console.warn('Failed to delete webhook, continuing with polling:', error);
  }

  console.log('Starting single Telegram polling instance');

  await bot.start({
    onStart: () => {
      console.log('Bot polling started');
    },
  });
}

main().catch((error) => {
  console.error('Fatal bot error:', error);
  process.exit(1);
});


