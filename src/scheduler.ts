import { Bot } from 'grammy';
import { Cron } from 'croner';
import {
  getActiveTasks,
  createTask,
  deactivateTask,
  type ScheduledTask,
  type ScheduledTaskKind,
} from './services/schedule.service.js';
import { generateScheduledReminderText } from './llm.js';

const MAX_TIMEOUT_MS = 2_147_000_000;

let botInstance: Bot | null = null;
const runningJobs = new Map<number, Cron>();
const runningTimers = new Map<number, NodeJS.Timeout>();

export async function startScheduler(bot: Bot) {
  botInstance = bot;

  const tasks = await getActiveTasks();
  for (const task of tasks) registerTask(task);

  console.log(`Scheduler started with ${tasks.length} active task(s)`);
}

export function registerTask(task: ScheduledTask) {
  if (runningJobs.has(task.id) || runningTimers.has(task.id)) return;

  if (task.kind === 'cron') {
    if (!task.cronExpression) {
      console.error(`Task ${task.id} has kind=cron but empty cronExpression`);
      return;
    }
    try {
      const job = new Cron(task.cronExpression, async () => executeTask(task));
      runningJobs.set(task.id, job);
    } catch (err) {
      console.error(`Failed to register cron for task ${task.id}:`, err);
    }
    return;
  }

  scheduleOnceTask(task);
}

function scheduleOnceTask(task: ScheduledTask) {
  if (!task.runAt) {
    console.error(`Task ${task.id} has kind=once but empty runAt`);
    return;
  }

  const remaining = task.runAt.getTime() - Date.now();
  if (remaining <= 0) {
    void executeTask(task);
    return;
  }

  const delay = Math.min(remaining, MAX_TIMEOUT_MS);
  const timer = setTimeout(() => {
    runningTimers.delete(task.id);
    if (remaining > MAX_TIMEOUT_MS) {
      scheduleOnceTask(task);
      return;
    }
    void executeTask(task);
  }, delay);

  runningTimers.set(task.id, timer);
}

async function executeTask(task: ScheduledTask) {
  if (!botInstance) return;

  const chatId = Number(task.chatId);
  const threadId = task.threadId ? Number(task.threadId) : undefined;
  const targetUserId = Number(task.userId);

  const reminderText = await generateScheduledReminderText(task);
  let text = reminderText;
  const entities: { type: string; offset: number; length: number; user?: { id: number; is_bot: boolean; first_name: string } }[] = [];

  if (task.username) {
    const mention = `@${task.username} `;
    text = mention + text;
    entities.push({ type: 'mention', offset: 0, length: mention.length - 1 });
  } else if (task.firstName) {
    const prefix = `${task.firstName}, `;
    text = prefix + text;
    entities.push({
      type: 'text_mention',
      offset: 0,
      length: task.firstName.length,
      user: { id: targetUserId, is_bot: false, first_name: task.firstName },
    });
  }

  try {
    await botInstance.api.sendMessage(chatId, text, {
      message_thread_id: threadId,
      ...(entities.length > 0 ? { entities: entities as never } : {}),
    });

    console.log(`Scheduled message sent to chat=${chatId} user=${task.userId}`);

    if (task.kind === 'once') {
      await deactivateTask(task.id);
      runningTimers.delete(task.id);
      runningJobs.delete(task.id);
    }
  } catch (err) {
    console.error(`Failed to send scheduled message to chat=${chatId}:`, err);
  }
}

export async function addTask(params: {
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
  if (params.kind === 'cron') {
    if (!params.cronExpression) return null;
    let validationJob: Cron | null = null;
    try {
      validationJob = new Cron(params.cronExpression, { maxRuns: 0 });
    } catch {
      console.error(`Invalid cron expression rejected: "${params.cronExpression}"`);
      return null;
    } finally {
      validationJob?.stop();
    }
  }

  if (params.kind === 'once' && !params.runAt) {
    console.error('Invalid once schedule rejected: empty runAt');
    return null;
  }

  const task = await createTask(params);
  if (task) {
    registerTask(task);
    console.log(`New scheduled task registered: id=${task.id} kind=${task.kind}`);
  }
  return task;
}
