import { Bot, Context } from 'grammy';
import { env } from './config.js';
import { appendTimeline } from './memory.js';
import {
  getSessionKey,
  getSenderChatName,
  getSenderName,
  getText,
  getMessageId,
  getReplyContext,
  replyToCurrentMessage,
  withTyping,
  isAllowedChat,
} from './telegram.js';
import { cleanTriggerText } from './text.js';
import { shouldRespond, shouldAmbientRespond, checkCooldown } from './triggers.js';
import { buildMessages, askModel } from './llm.js';
import { searchKnowledge } from './knowledge.js';
import {
  getUserMemory,
  saveMessage,
  getRecentMessages,
  updateUserMemory,
  deleteUserMemory,
  deleteAllUserMemoryInChat,
  buildMemoryPromptBlock,
} from './services/memory.service.js';
import { extractMemoryPatch } from './services/memory-extractor.service.js';
import { extractAndCreateSchedules } from './schedule-parser.js';
import type { TimelineItem } from './types.js';

export function registerCommandHandlers(bot: Bot) {
  bot.command('memory', async (ctx) => {
    if (!isAllowedChat(ctx)) return;
    if (!ctx.from) return;

    const chatId = String(ctx.chat?.id ?? 'unknown');
    const userId = String(ctx.from.id);
    const role = env.botRole;

    const memory = await getUserMemory({ chatId, userId, role });

    const lines: string[] = [`Память для роли ${role}:`];
    lines.push('Кратко:');
    lines.push(memory.summary || 'Пока нет сохранённого описания.');

    if (memory.facts.length > 0) {
      lines.push('');
      lines.push('Факты:');
      for (const fact of memory.facts) {
        lines.push(`- ${fact}`);
      }
    } else {
      lines.push('');
      lines.push('Факты: пока нет.');
    }

    await ctx.reply(lines.join('\n'));
  });

  bot.command('forget_me', async (ctx) => {
    if (!isAllowedChat(ctx)) return;
    if (!ctx.from) return;

    const chatId = String(ctx.chat?.id ?? 'unknown');
    const userId = String(ctx.from.id);
    const role = env.botRole;

    await deleteUserMemory({ chatId, userId, role });
    await ctx.reply('Готово, я очистил память о тебе для этой роли.');
  });

  bot.command('forget_me_all', async (ctx) => {
    if (!isAllowedChat(ctx)) return;
    if (!ctx.from) return;

    const chatId = String(ctx.chat?.id ?? 'unknown');
    const userId = String(ctx.from.id);

    await deleteAllUserMemoryInChat(chatId, userId);
    await ctx.reply('Готово, я очистил память о тебе в этом чате.');
  });
}

export function registerMessageHandler(bot: Bot) {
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
    const incomingItem = await buildIncomingTimelineItem(ctx, sessionKey);

    if (!ctx.message || !ctx.chat) {
      return;
    }

    if (ctx.from?.is_bot && !getSenderChatName(ctx)) {
      return;
    }

    const directTrigger = await shouldRespond(ctx, sessionKey);
    let trigger = directTrigger;
    let responseMode: 'direct' | 'ambient' = 'direct';

    if (incomingItem) {
      await appendTimeline(sessionKey, incomingItem);
    }

    if (!directTrigger.ok) {
      const ambientTrigger = await shouldAmbientRespond(ctx, sessionKey);
      if (!ambientTrigger.ok) {
        return;
      }
      trigger = ambientTrigger;
      responseMode = 'ambient';
    }

    if (!checkCooldown(ctx)) {
      console.log('Dropped by cooldown');

      return;
    }

    const rawText = getText(ctx).trim();
    const userText = cleanTriggerText(rawText);
    const senderName = getSenderName(ctx);
    const currentMessageId = getMessageId(ctx);
    const replyContext = await getReplyContext(ctx, sessionKey);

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

    let knowledge;
    try {
      knowledge = await searchKnowledge(userText);
      console.log(`Knowledge: found ${knowledge.length} chunks for "${userText.slice(0, 60)}"`);
    } catch (err) {
      console.error('Knowledge search failed:', err);
      knowledge = undefined;
    }

    const chatId = String(ctx.chat.id);
    const userId = String(ctx.from?.id ?? 'unknown');
    const role = env.botRole;
    const memoryKey = { chatId, userId, role };

    let memoryBlock: string | undefined;
    try {
      const memory = await getUserMemory(memoryKey);
      const recentMessages = await getRecentMessages(memoryKey, 30);
      memoryBlock = buildMemoryPromptBlock(memory, recentMessages);
    } catch (err) {
      console.error('Failed to load memory for prompt:', err);
      memoryBlock = undefined;
    }

    try {
      const messages = await buildMessages({
        sessionKey,
        currentMessageId,
        senderName,
        userText,
        replyContext,
        knowledge,
        memoryBlock,
        responseMode,
      });

      let answer = await withTyping(ctx, () => askModel(messages));
      answer = await extractAndCreateSchedules(answer, ctx);

      const sent = await replyToCurrentMessage(ctx, answer);

      await appendTimeline(sessionKey, {
        messageId: sent.message_id,
        role: 'assistant',
        authorName: env.botDisplayName,
        text: answer,
        timestamp: Date.now(),
        replyToMessageId: currentMessageId ?? undefined,
        replyToAuthorName: senderName,
        replyToText: rawText,
      });

      // Fire-and-forget: save messages and update long-term memory
      Promise.resolve().then(async () => {
        try {
          await saveMessage(memoryKey, 'user', rawText, String(currentMessageId ?? ''));
          await saveMessage(memoryKey, 'assistant', answer, String(sent.message_id));
        } catch (err) {
          console.error('Failed to save messages to memory:', err);
        }

        if (responseMode === 'ambient') {
          return;
        }

        try {
          const updatedMemory = await getUserMemory(memoryKey);
          const patch = await extractMemoryPatch({
            key: memoryKey,
            oldMemory: updatedMemory,
            userMessage: rawText,
            assistantResponse: answer,
          });

          const explicitFact = detectExplicitUserInstruction(rawText);
          const factsToAdd = [
            ...patch.factsToAdd,
            ...(explicitFact && !patch.factsToAdd.includes(explicitFact) ? [explicitFact] : []),
          ];

          if (patch.shouldUpdate || factsToAdd.length > 0) {
            await updateUserMemory(memoryKey, {
              summary: patch.summary || undefined,
              factsToAdd: factsToAdd.length > 0 ? factsToAdd : undefined,
              factsToRemove: patch.factsToRemove.length > 0 ? patch.factsToRemove : undefined,
            });
          }
        } catch (err) {
          console.error('Memory extraction failed:', err);
        }
      });
    } catch (error) {
      console.error('Failed to process message:', error);

      await replyToCurrentMessage(
        ctx,
        'Тц. Что-то в темноте хрустнуло не так. Повтори, радость моя.',
      ).catch(() => undefined);
    }
  });
}

function detectExplicitUserInstruction(text: string): string | null {
  const normalized = text.trim().toLowerCase().replace(/^(дарий[\s,!.]+)/i, '');
  const patterns = [
    /^перестань\b/,
    /^не\s+(используй|говори|пиши|делай|называй|обращайся|переходи|повторяй)\b/,
    /^всегда\s+\w+/,
    /^никогда\s+не\s+\w+/,
    /^не\s+нужно\b/,
  ];

  if (patterns.some((p) => p.test(normalized))) {
    return text.replace(/^(дарий[\s,!.]+)/i, '').trim();
  }

  return null;
}

async function buildIncomingTimelineItem(ctx: Context, sessionKey: string): Promise<TimelineItem | null> {
  const messageId = getMessageId(ctx);
  const text = getText(ctx).trim();

  if (!messageId || !text) {
    return null;
  }

  const replyContext = await getReplyContext(ctx, sessionKey);

  return {
    messageId,
    role: 'user',
    authorName: getSenderName(ctx),
    userId: ctx.from?.id,
    username: ctx.from?.username ?? null,
    text,
    timestamp: Date.now(),
    replyToMessageId: replyContext?.messageId,
    replyToAuthorName: replyContext?.authorName,
    replyToText: replyContext?.text,
  };
}
