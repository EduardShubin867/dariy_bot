import { pool, query } from '../db/pool.js';

export type ScheduledTaskKind = 'once' | 'cron';

export type ScheduledTask = {
  id: number;
  chatId: string;
  threadId: string | null;
  userId: string;
  username: string | null;
  firstName: string | null;
  kind: ScheduledTaskKind;
  runAt: Date | null;
  cronExpression: string | null;
  messageText: string;
  reminderContext: string | null;
  reminderTone: string | null;
  createdByMessageId: string | null;
  isActive: boolean;
};

type ScheduledTaskRow = {
  id: number;
  chat_id: string;
  thread_id: string | null;
  user_id: string;
  username: string | null;
  first_name: string | null;
  kind: ScheduledTaskKind;
  run_at: Date | null;
  cron_expression: string | null;
  message_text: string;
  reminder_context: string | null;
  reminder_tone: string | null;
  created_by_message_id: string | null;
  is_active: boolean;
};

function mapTaskRow(row: ScheduledTaskRow): ScheduledTask {
  return {
    id: row.id,
    chatId: row.chat_id,
    threadId: row.thread_id,
    userId: row.user_id,
    username: row.username,
    firstName: row.first_name,
    kind: row.kind,
    runAt: row.run_at,
    cronExpression: row.cron_expression,
    messageText: row.message_text,
    reminderContext: row.reminder_context,
    reminderTone: row.reminder_tone,
    createdByMessageId: row.created_by_message_id,
    isActive: row.is_active,
  };
}

export async function createTask(params: {
  chatId: string;
  threadId: string | null;
  userId: string;
  username: string | null;
  firstName: string | null;
  kind: ScheduledTaskKind;
  runAt: Date | null;
  cronExpression: string | null;
  messageText: string;
  reminderContext?: string | null;
  reminderTone?: string | null;
  createdByMessageId?: string | null;
}): Promise<ScheduledTask | null> {
  if (!pool) return null;

  try {
    const result = await query<ScheduledTaskRow>(
      `INSERT INTO scheduled_tasks (
        chat_id, thread_id, user_id, username, first_name,
        kind, run_at, cron_expression, message_text,
        reminder_context, reminder_tone, created_by_message_id
      )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING
         id, chat_id, thread_id, user_id, username, first_name,
         kind, run_at, cron_expression, message_text,
         reminder_context, reminder_tone, created_by_message_id, is_active`,
      [
        params.chatId,
        params.threadId,
        params.userId,
        params.username,
        params.firstName,
        params.kind,
        params.runAt,
        params.cronExpression,
        params.messageText,
        params.reminderContext ?? null,
        params.reminderTone ?? null,
        params.createdByMessageId ?? null,
      ],
    );

    const row = result.rows[0];
    return row ? mapTaskRow(row) : null;
  } catch (err) {
    console.error('Failed to create scheduled task:', err);
    return null;
  }
}

export async function getActiveTasks(): Promise<ScheduledTask[]> {
  if (!pool) return [];

  try {
    const result = await query<ScheduledTaskRow>(
      `SELECT
         id, chat_id, thread_id, user_id, username, first_name,
         kind, run_at, cron_expression, message_text,
         reminder_context, reminder_tone, created_by_message_id, is_active
       FROM scheduled_tasks
       WHERE is_active = true`,
    );

    return result.rows.map(mapTaskRow);
  } catch (err) {
    console.error('Failed to get active tasks:', err);
    return [];
  }
}

export async function deactivateTask(taskId: number): Promise<void> {
  if (!pool) return;

  try {
    await query(`UPDATE scheduled_tasks SET is_active = false, updated_at = NOW() WHERE id = $1`, [taskId]);
  } catch (err) {
    console.error('Failed to deactivate task:', err);
  }
}
