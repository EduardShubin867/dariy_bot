export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type TimelineItem = {
  messageId: number;
  role: 'user' | 'assistant';
  authorName: string;
  userId?: number;
  username?: string | null;
  text: string;
  timestamp: number;
  replyToMessageId?: number;
  replyToAuthorName?: string;
  replyToText?: string;
};

export type StoredSession = {
  timeline: TimelineItem[];
};

export type MemoryStore = Record<string, StoredSession>;

export type ReplyContext = {
  messageId: number;
  authorName: string;
  text: string;
  isBotMessage: boolean;
};
