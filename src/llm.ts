import { env, systemPrompt } from './config.js';
import { getRecentContext, formatTimelineItem } from './memory.js';
import type { ChatMessage, ReplyContext } from './types.js';
import type { KnowledgeResult } from './knowledge.js';

function buildCurrentTimeText(): string {
  const now = new Date();
  const dateStr = now.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Moscow',
  });
  const timeStr = now.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
  });
  const weekday = now.toLocaleDateString('ru-RU', {
    weekday: 'long',
    timeZone: 'Europe/Moscow',
  });

  return [
    `Сейчас ${weekday}, ${dateStr}, ${timeStr}.`,
    'Часовой пояс: Europe/Moscow (UTC+3).',
    'При планировании одноразовых напоминаний используй <schedule type="once" at="ISO_DATETIME_WITH_TIMEZONE">.',
    'Cron используй только для реально повторяющихся событий (<schedule type="cron" cron="...">).',
  ].join('\n');
}

export async function buildMessages(params: {
  sessionKey: string;
  currentMessageId: number | null;
  senderName: string;
  userText: string;
  replyContext: ReplyContext | null;
  knowledge?: KnowledgeResult[];
  memoryBlock?: string;
  responseMode?: 'direct' | 'ambient';
}): Promise<ChatMessage[]> {
  const contextLimit = params.responseMode === 'ambient' ? Math.max(env.ambientContextMessages, env.maxContextMessages) : env.maxContextMessages;
  const recentContext = await getRecentContext(params.sessionKey, params.currentMessageId, contextLimit);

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

  const knowledgeText = buildKnowledgeText(params.knowledge);

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: systemPrompt,
    },
    {
      role: 'system',
      content: buildCurrentTimeText(),
    },
  ];

  if (params.memoryBlock) {
    messages.push({
      role: 'system',
      content: params.memoryBlock,
    });
  }

  messages.push(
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
  );

  if (params.responseMode === 'ambient') {
    messages.push({
      role: 'system',
      content: [
        'Тебя не звали напрямую. Это разговор людей между собой, а не запрос к тебе.',
        'Говори так, будто подхватываешь тему чата по контексту, а не будто тебе задали вопрос.',
        'Не отвечай как помощник и не делай вид, что к тебе обратились.',
        '1-2 коротких предложения.',
        'Можно быть язвительным, мрачным или кокетливо-насмешливым.',
        'Если нечего добавить — лучше промолчи, но если ты уже отвечаешь, сделай реплику живой.',
      ].join('\n'),
    });
  }

  if (knowledgeText) {
    messages.push({
      role: 'system',
      content: knowledgeText,
    });
  }

  const finalUserInstruction =
    params.responseMode === 'ambient'
      ? 'Это обычная реплика участника чата, она не адресована тебе напрямую. Ответь только если твоя фраза уместно продолжает общий разговор по контексту.'
      : 'Ответь только на это последнее сообщение.';

  messages.push({
    role: 'user',
    content: [
      'Последнее сообщение, на которое нужно ответить сейчас:',
      `${params.senderName}: ${params.userText}`,
      '',
      finalUserInstruction,
    ].join('\n'),
  });

  return messages;
}

function buildKnowledgeText(knowledge: KnowledgeResult[] | undefined): string {
  if (!knowledge || knowledge.length === 0) {
    return '';
  }

  const lines: string[] = [
    'Ниже фрагменты из книг вселенной (канон), которые могут быть полезны для ответа.',
    'Это не цитаты для зачитывания, а твои внутренние знания о мире.',
    'Используй их как фундамент, но перерабатывай в свой собственный стиль и голос.',
    'Не пересказывай текст дословно и не цитируй главы. Просто опирайся на эти факты,',
    'чтобы отвечать уверенно и последовательно с каноном.',
    'Если фрагменты не относятся к вопросу — игнорируй их и отвечай как обычно.',
    '',
  ];

  for (const result of knowledge) {
    const chunk = result.chunk;
    lines.push(`[${chunk.bookTitle}, гл. ${chunk.chapterNumber}]`);
    lines.push(chunk.cleanText);
    lines.push('');
  }

  return lines.join('\n');
}

export async function askModel(messages: ChatMessage[]): Promise<string> {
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
      finish_reason?: string;
      message?: {
        content?: string | null;
        reasoning?: string;
      };
    }>;
  };

  const choice = data.choices?.[0];
  const message = choice?.message;
  const content = message?.content?.trim();

  if (content) {
    return content;
  }

  const finishReason = choice?.finish_reason;
  const hasReasoning = !!message?.reasoning;

  if (finishReason === 'length' && hasReasoning) {
    throw new Error(
      `Model ran out of tokens during reasoning before generating a response. ` +
        `Increase MAX_RESPONSE_TOKENS in your .env (e.g. 4000+ for reasoning models). ` +
        `Response: ${raw}`
    );
  }

  throw new Error(`Empty model response: ${raw}`);
}


export async function generateScheduledReminderText(task: { messageText: string; reminderTone: string | null; reminderContext: string | null; }): Promise<string> {
  if (!task.reminderTone && !task.reminderContext) return task.messageText;

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        'Ты Дарий. Сформулируй короткую отложенную реплику в Telegram.',
        'Это не деловое напоминание, а возвращение к старой шутке, обещанию, пари или заботе.',
        'Пиши 1-3 предложения.',
        'Не говори, что ты бот, ИИ, ассистент или планировщик.',
        'Не говори слово "напоминание".',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Тон: ${task.reminderTone ?? 'neutral'}`,
        `Контекст: ${task.reminderContext ?? 'нет'}`,
        `Что надо припомнить: ${task.messageText}`,
      ].join('\n'),
    },
  ];

  try {
    const response = await fetch(`${env.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.model,
        messages,
        max_completion_tokens: Math.min(180, env.maxResponseTokens),
      }),
    });

    const raw = await response.text();
    if (!response.ok) throw new Error(`LLM reminder error ${response.status}: ${raw}`);
    const data = JSON.parse(raw) as { choices?: Array<{ message?: { content?: string | null } }> };
    return data.choices?.[0]?.message?.content?.trim() || task.messageText;
  } catch (err) {
    console.error('Failed to generate scheduled reminder text:', err);
    return task.messageText;
  }
}
