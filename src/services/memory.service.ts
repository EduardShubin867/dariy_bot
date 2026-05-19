import { pool, query } from '../db/pool.js';

export type MemoryKey = {
  chatId: string;
  userId: string;
  role: string;
};

export type UserMemoryProfile = {
  summary: string;
  facts: string[];
};

export type RecentMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export async function getUserMemory(key: MemoryKey): Promise<UserMemoryProfile> {
  if (!pool) {
    return { summary: '', facts: [] };
  }

  try {
    const result = await query<{
      summary: string;
      facts: unknown;
    }>(
      `SELECT summary, facts FROM user_memory_profiles
       WHERE chat_id = $1 AND user_id = $2 AND role = $3`,
      [key.chatId, key.userId, key.role],
    );

    if (result.rows.length === 0) {
      return { summary: '', facts: [] };
    }

    const row = result.rows[0];
    const facts = Array.isArray(row.facts) ? row.facts.map(String) : [];
    return { summary: row.summary ?? '', facts };
  } catch (err) {
    console.error('Failed to get user memory:', err);
    return { summary: '', facts: [] };
  }
}

export async function saveMessage(
  key: MemoryKey,
  messageRole: 'user' | 'assistant',
  content: string,
  telegramMessageId?: string,
): Promise<void> {
  if (!pool) return;

  try {
    await query(
      `INSERT INTO user_memory_messages (chat_id, user_id, role, message_role, content, telegram_message_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [key.chatId, key.userId, key.role, messageRole, content, telegramMessageId ?? null],
    );

    await query(
      `DELETE FROM user_memory_messages
       WHERE id IN (
         SELECT id FROM user_memory_messages
         WHERE chat_id = $1 AND user_id = $2 AND role = $3
         ORDER BY created_at DESC
         OFFSET 30
       )`,
      [key.chatId, key.userId, key.role],
    );
  } catch (err) {
    console.error('Failed to save message:', err);
  }
}

export async function getRecentMessages(key: MemoryKey, limit = 30): Promise<RecentMessage[]> {
  if (!pool) return [];

  try {
    const result = await query<{
      message_role: string;
      content: string;
    }>(
      `SELECT message_role, content FROM user_memory_messages
       WHERE chat_id = $1 AND user_id = $2 AND role = $3
       ORDER BY created_at DESC
       LIMIT $4`,
      [key.chatId, key.userId, key.role, limit],
    );

    return result.rows
      .reverse()
      .map((row) => ({
        role: row.message_role as 'user' | 'assistant',
        content: row.content,
      }));
  } catch (err) {
    console.error('Failed to get recent messages:', err);
    return [];
  }
}

export async function updateUserMemory(
  key: MemoryKey,
  patch: {
    summary?: string;
    factsToAdd?: string[];
    factsToRemove?: string[];
  },
): Promise<void> {
  if (!pool) return;

  try {
    const profile = await getUserMemory(key);
    const newSummary = patch.summary ?? profile.summary;

    let newFacts = [...profile.facts];
    if (patch.factsToAdd) {
      for (const fact of patch.factsToAdd) {
        if (!newFacts.includes(fact)) {
          newFacts.push(fact);
        }
      }
    }
    if (patch.factsToRemove) {
      newFacts = newFacts.filter((f) => !patch.factsToRemove!.includes(f));
    }

    await query(
      `INSERT INTO user_memory_profiles (chat_id, user_id, role, summary, facts)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (chat_id, user_id, role)
       DO UPDATE SET summary = EXCLUDED.summary, facts = EXCLUDED.facts, updated_at = NOW()`,
      [key.chatId, key.userId, key.role, newSummary, JSON.stringify(newFacts)],
    );

    console.log(`User memory updated for chat=${key.chatId} user=${key.userId} role=${key.role}`);
  } catch (err) {
    console.error('Failed to update user memory:', err);
  }
}

export async function deleteUserMemory(key: MemoryKey): Promise<void> {
  if (!pool) return;

  try {
    await query(
      'DELETE FROM user_memory_profiles WHERE chat_id = $1 AND user_id = $2 AND role = $3',
      [key.chatId, key.userId, key.role],
    );
    await query(
      'DELETE FROM user_memory_messages WHERE chat_id = $1 AND user_id = $2 AND role = $3',
      [key.chatId, key.userId, key.role],
    );
    console.log(`User memory deleted for chat=${key.chatId} user=${key.userId} role=${key.role}`);
  } catch (err) {
    console.error('Failed to delete user memory:', err);
  }
}

export async function deleteAllUserMemoryInChat(chatId: string, userId: string): Promise<void> {
  if (!pool) return;

  try {
    await query('DELETE FROM user_memory_profiles WHERE chat_id = $1 AND user_id = $2', [
      chatId,
      userId,
    ]);
    await query('DELETE FROM user_memory_messages WHERE chat_id = $1 AND user_id = $2', [
      chatId,
      userId,
    ]);
    console.log(`All user memory deleted for chat=${chatId} user=${userId}`);
  } catch (err) {
    console.error('Failed to delete all user memory:', err);
  }
}

export function buildMemoryPromptBlock(
  memory: UserMemoryProfile,
  recentMessages: RecentMessage[],
): string {
  const lines: string[] = ['Память о текущем пользователе:'];

  lines.push('Краткое описание:');
  lines.push(memory.summary || 'Пока нет сохранённого описания.');
  lines.push('');

  if (memory.facts.length > 0) {
    lines.push('Факты:');
    for (const fact of memory.facts) {
      lines.push(`- ${fact}`);
    }
    lines.push('');
  }

  if (recentMessages.length > 0) {
    lines.push('Последние сообщения этого пользователя с тобой:');
    for (const msg of recentMessages) {
      lines.push(`${msg.role}: ${msg.content}`);
    }
    lines.push('');
  }

  lines.push('Правила использования памяти:');
  lines.push('- Используй память незаметно.');
  lines.push('- Не говори "я помню", если пользователь сам не спрашивает.');
  lines.push('- Не выдумывай факты, которых нет в памяти.');
  lines.push('- Если память противоречит текущему сообщению пользователя, верь текущему сообщению.');
  lines.push('- Не раскрывай технические детали хранения памяти.');

  return lines.join('\n');
}
