import type { Context } from 'grammy';
import { addTask } from './scheduler.js';
import { findUserInTimeline } from './memory.js';
import { getSessionKey } from './telegram.js';

const SCHEDULE_TAG_REGEX = /<schedule\s+cron="([^"]+)"(?:\s+for="([^"]*)")?\s*>([\s\S]*?)<\/schedule>/g;

export async function extractAndCreateSchedules(
  text: string,
  ctx: Context,
): Promise<string> {
  if (!ctx.chat || !ctx.from) {
    return text;
  }

  const matches: { cron: string; forName: string | null; message: string }[] = [];

  let match: RegExpExecArray | null;
  while ((match = SCHEDULE_TAG_REGEX.exec(text)) !== null) {
    const [, cron, forName, message] = match;
    matches.push({
      cron: cron.trim(),
      forName: forName ? forName.trim() : null,
      message: message.trim(),
    });
  }

  if (matches.length === 0) {
    return text;
  }

  // Remove all schedule tags from the visible text
  const cleaned = text.replace(SCHEDULE_TAG_REGEX, '').trim();

  const sessionKey = getSessionKey(ctx);
  const chatId = String(ctx.chat.id);
  const threadId =
    ctx.message && 'message_thread_id' in ctx.message
      ? String((ctx.message as { message_thread_id?: number }).message_thread_id!)
      : null;

  for (const item of matches) {
    let targetUserId = String(ctx.from.id);
    let targetUsername = ctx.from.username ?? null;
    let targetFirstName = ctx.from.first_name ?? null;

    // If 'for' attribute is specified, try to find that user in chat history
    if (item.forName) {
      const found = await findUserInTimeline(sessionKey, item.forName);
      if (found) {
        targetUserId = String(found.userId);
        targetUsername = found.username;
        targetFirstName = found.firstName;
      } else {
        console.warn(
          `Could not find user "${item.forName}" in timeline for session ${sessionKey}, falling back to sender`,
        );
      }
    }

    try {
      await addTask({
        chatId,
        threadId,
        userId: targetUserId,
        username: targetUsername,
        firstName: targetFirstName,
        cronExpression: item.cron,
        messageText: item.message,
      });
    } catch (err) {
      console.error('Failed to add scheduled task from LLM response:', err);
    }
  }

  return cleaned;
}
