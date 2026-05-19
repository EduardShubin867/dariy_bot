CREATE TABLE IF NOT EXISTS user_memory_profiles (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,

  summary TEXT NOT NULL DEFAULT '',
  facts JSONB NOT NULL DEFAULT '[]'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (chat_id, user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_memory_profiles_user
  ON user_memory_profiles (user_id);

CREATE INDEX IF NOT EXISTS idx_user_memory_profiles_chat
  ON user_memory_profiles (chat_id);

CREATE TABLE IF NOT EXISTS user_memory_messages (
  id BIGSERIAL PRIMARY KEY,

  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,

  message_role TEXT NOT NULL,
  content TEXT NOT NULL,

  telegram_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_memory_messages_lookup
  ON user_memory_messages (chat_id, user_id, role, created_at DESC);
