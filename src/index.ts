import { Bot } from 'grammy';
import { env, setBotInfo } from './config.js';
import { registerCommandHandlers, registerMessageHandler } from './handlers.js';
import { startScheduler } from './scheduler.js';

const bot = new Bot(env.botToken);

registerCommandHandlers(bot);
registerMessageHandler(bot);

async function main() {
  const me = await bot.api.getMe();

  setBotInfo(me.id, me.username ?? '');

  console.log(`Started as @${me.username}, id=${me.id}`);

  try {
    await bot.api.deleteWebhook({
      drop_pending_updates: false,
    });

    console.log('Webhook deleted or was not set');
  } catch (error) {
    console.warn('Failed to delete webhook, continuing with polling:', error);
  }

  await startScheduler(bot);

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
