import type { Context } from 'grammy';
import { addTask } from './scheduler.js';
import { findUserInTimeline } from './memory.js';
import { getSessionKey, getMessageId } from './telegram.js';

const SCHEDULE_TAG_REGEX = /<schedule\s+([^>]*)>([\s\S]*?)<\/schedule>/gi;
const ATTR_REGEX = /(\w+)="([^"]*)"/g;

type ParsedSchedule = {
  type: 'once' | 'cron';
  at: string | null;
  cron: string | null;
  forName: string | null;
  context: string | null;
  tone: string | null;
  message: string;
};

function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let m: RegExpExecArray | null;
  while ((m = ATTR_REGEX.exec(attrText)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].trim();
  }
  return attrs;
}

export async function extractAndCreateSchedules(text: string, ctx: Context): Promise<string> {
  if (!ctx.chat || !ctx.from) return text;

  const matches: ParsedSchedule[] = [];
  let match: RegExpExecArray | null;
  while ((match = SCHEDULE_TAG_REGEX.exec(text)) !== null) {
    const attrs = parseAttrs(match[1]);
    const message = match[2].trim();
    const type = (attrs.type?.toLowerCase() ?? (attrs.cron ? 'cron' : 'once')) as 'once' | 'cron';

    matches.push({
      type,
      at: attrs.at ?? null,
      cron: attrs.cron ?? null,
      forName: attrs.for?.trim() || null,
      context: attrs.context?.trim() || null,
      tone: attrs.tone?.trim() || null,
      message,
    });
  }

  if (matches.length === 0) return text;

  const cleaned = text.replace(SCHEDULE_TAG_REGEX, '').trim();

  const sessionKey = getSessionKey(ctx);
  const chatId = String(ctx.chat.id);
  const threadId = ctx.message && 'message_thread_id' in ctx.message
    ? String((ctx.message as { message_thread_id?: number }).message_thread_id ?? '') || null
    : null;
  const createdByMessageId = String(getMessageId(ctx) ?? '');

  for (const item of matches) {
    let targetUserId = String(ctx.from.id);
    let targetUsername = ctx.from.username ?? null;
    let targetFirstName = ctx.from.first_name ?? null;

    if (item.forName) {
      const found = await findUserInTimeline(sessionKey, item.forName);
      if (found) {
        targetUserId = String(found.userId);
        targetUsername = found.username;
        targetFirstName = found.firstName;
      }
    }

    let runAt: Date | null = null;
    let cronExpression: string | null = null;

    if (item.type === 'once') {
      if (!item.at) {
        console.error('Schedule tag type=once without at attribute. Skipped.');
        continue;
      }
      runAt = new Date(item.at);
      if (Number.isNaN(runAt.getTime())) {
        console.error(`Invalid schedule at datetime: "${item.at}". Skipped.`);
        continue;
      }
    } else {
      cronExpression = item.cron;
      if (!cronExpression) {
        console.error('Schedule tag type=cron without cron attribute. Skipped.');
        continue;
      }
    }

    await addTask({
      chatId,
      threadId,
      userId: targetUserId,
      username: targetUsername,
      firstName: targetFirstName,
      kind: item.type,
      runAt,
      cronExpression,
      messageText: item.message,
      reminderContext: item.context,
      reminderTone: item.tone,
      createdByMessageId,
    });
  }

  return cleaned;
}
