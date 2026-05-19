import { pool, query } from '../db/pool.js';

export type ScheduledTask = {
  id: number;
  chatId: string;
  threadId: string | null;
  userId: string;
  username: string | null;
  firstName: string | null;
  cronExpression: string;
  messageText: string;
  isActive: boolean;
};

export async function createTask(params: {
  chatId: string;
  threadId: string | null;
  userId: string;
  username: string | null;
  firstName: string | null;
  cronExpression: string;
  messageText: string;
}): Promise<ScheduledTask | null> {
  if (!pool) return null;

  try {
    const result = await query<{
      id: number;
      chat_id: string;
      thread_id: string | null;
      user_id: string;
      username: string | null;
      first_name: string | null;
      cron_expression: string;
      message_text: string;
      is_active: boolean;
    }>(
      `INSERT INTO scheduled_tasks (chat_id, thread_id, user_id, username, first_name, cron_expression, message_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, chat_id, thread_id, user_id, username, first_name, cron_expression, message_text, is_active`,
      [params.chatId, params.threadId, params.userId, params.username, params.firstName, params.cronExpression, params.messageText],
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      id: row.id,
      chatId: row.chat_id,
      threadId: row.thread_id,
      userId: row.user_id,
      username: row.username,
      firstName: row.first_name,
      cronExpression: row.cron_expression,
      messageText: row.message_text,
      isActive: row.is_active,
    };
  } catch (err) {
    console.error('Failed to create scheduled task:', err);
    return null;
  }
}

export async function getActiveTasks(): Promise<ScheduledTask[]> {
  if (!pool) return [];

  try {
    const result = await query<{
      id: number;
      chat_id: string;
      thread_id: string | null;
      user_id: string;
      username: string | null;
      first_name: string | null;
      cron_expression: string;
      message_text: string;
      is_active: boolean;
    }>(
      `SELECT id, chat_id, thread_id, user_id, username, first_name, cron_expression, message_text, is_active
       FROM scheduled_tasks
       WHERE is_active = true`,
    );

    return result.rows.map((row) => ({
      id: row.id,
      chatId: row.chat_id,
      threadId: row.thread_id,
      userId: row.user_id,
      username: row.username,
      firstName: row.first_name,
      cronExpression: row.cron_expression,
      messageText: row.message_text,
      isActive: row.is_active,
    }));
  } catch (err) {
    console.error('Failed to get active tasks:', err);
    return [];
  }
}

export async function deactivateTask(taskId: number): Promise<void> {
  if (!pool) return;

  try {
    await query(
      `UPDATE scheduled_tasks SET is_active = false, updated_at = NOW() WHERE id = $1`,
      [taskId],
    );
  } catch (err) {
    console.error('Failed to deactivate task:', err);
  }
}

export async function getUserTasks(chatId: string, userId: string): Promise<ScheduledTask[]> {
  if (!pool) return [];

  try {
    const result = await query<{
      id: number;
      chat_id: string;
      thread_id: string | null;
      user_id: string;
      username: string | null;
      first_name: string | null;
      cron_expression: string;
      message_text: string;
      is_active: boolean;
    }>(
      `SELECT id, chat_id, thread_id, user_id, username, first_name, cron_expression, message_text, is_active
       FROM scheduled_tasks
       WHERE chat_id = $1 AND user_id = $2 AND is_active = true
       ORDER BY created_at DESC`,
      [chatId, userId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      chatId: row.chat_id,
      threadId: row.thread_id,
      userId: row.user_id,
      username: row.username,
      firstName: row.first_name,
      cronExpression: row.cron_expression,
      messageText: row.message_text,
      isActive: row.is_active,
    }));
  } catch (err) {
    console.error('Failed to get user tasks:', err);
    return [];
  }
}
