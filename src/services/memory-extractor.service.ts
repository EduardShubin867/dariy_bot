import { env } from '../config.js';
import type { MemoryKey, UserMemoryProfile } from './memory.service.js';

export type MemoryPatch = {
  shouldUpdate: boolean;
  summary: string;
  factsToAdd: string[];
  factsToRemove: string[];
};

export async function extractMemoryPatch(input: {
  key: MemoryKey;
  oldMemory: UserMemoryProfile;
  userMessage: string;
  assistantResponse: string;
}): Promise<MemoryPatch> {
  const { oldMemory, userMessage, assistantResponse } = input;

  const prompt = `Ты обновляешь долгосрочную память Telegram-бота о пользователе.

Тебе дано:
1. Старое краткое описание пользователя.
2. Старые факты.
3. Новое сообщение пользователя.
4. Ответ бота.

Твоя задача:
- Сохранять только полезные долгосрочные факты.
- Сохранять предпочтения пользователя, стиль общения, повторяющиеся интересы, устойчивые факты.
- Сохранять ЯВНЫЕ инструкции и запреты пользователя (например: "перестань использовать слово X", "не говори Y", "всегда обращайся вот так"). Это важные долгосрочные предпочтения.
- Сохранять роли/статусы, которые пользователь приписывает себе или боту (например: "я главный админ", "ты у меня работаешь").
- Не сохранять случайные бытовые детали.
- Не сохранять временные детали (время суток, погода сегодня).
- Не сохранять чувствительные персональные данные, если пользователь явно не попросил это запомнить.
- Не сохранять медицинские, политические, религиозные, интимные и другие чувствительные атрибуты.
- Не сохранять оскорбления как факт о пользователе.
- Не выдумывать.
- Если обновлять нечего, верни shouldUpdate=false.

Верни строго JSON без markdown:

{
  "shouldUpdate": boolean,
  "summary": "новое краткое описание или пустая строка",
  "factsToAdd": ["..."],
  "factsToRemove": ["..."]
}

Правила:
- summary должен быть коротким, максимум 3-5 предложений.
- factsToAdd должны быть короткими.
- factsToRemove используй только если старый факт явно устарел или противоречит новой информации.
- Не дублируй уже существующие факты.

Старое краткое описание:
${oldMemory.summary || 'Пока нет.'}

Старые факты:
${oldMemory.facts.map((f) => `- ${f}`).join('\n') || 'Пока нет.'}

Новое сообщение пользователя:
${userMessage}

Ответ бота:
${assistantResponse}`;

  const response = await fetch(`${env.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://telegram.local',
      'X-Title': 'Dariy Telegram Bot Memory Extractor',
    },
    body: JSON.stringify({
      model: env.model,
      messages: [
        {
          role: 'system',
          content:
            'Ты ассистент, который обновляет долгосрочную память бота. Отвечай строго валидным JSON без markdown-разметки.',
        },
        { role: 'user', content: prompt },
      ],
      max_completion_tokens: 600,
    }),
  });

  const raw = await response.text();

  if (!response.ok) {
    throw new Error(`LLM extractor error ${response.status}: ${raw}`);
  }

  const data = JSON.parse(raw) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content?.trim() ?? '';

  const jsonText = content.replace(/```(?:json)?\s*([\s\S]*?)\s*```/, '$1').trim();

  const parsed = JSON.parse(jsonText) as Partial<MemoryPatch>;

  return {
    shouldUpdate: Boolean(parsed.shouldUpdate),
    summary: String(parsed.summary ?? ''),
    factsToAdd: Array.isArray(parsed.factsToAdd)
      ? parsed.factsToAdd.filter((f): f is string => typeof f === 'string')
      : [],
    factsToRemove: Array.isArray(parsed.factsToRemove)
      ? parsed.factsToRemove.filter((f): f is string => typeof f === 'string')
      : [],
  };
}
