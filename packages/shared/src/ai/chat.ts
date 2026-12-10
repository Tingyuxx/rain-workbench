export interface AiChatMessage {
  role: 'user' | 'assistant';
  text: string;
  at: number;
  model?: string;
}

export interface AiSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

export type AiStreamEvent =
  | { type: 'start'; sessionId: string }
  | { type: 'delta'; sessionId: string; text: string }
  | { type: 'done'; sessionId: string; message: AiChatMessage }
  | { type: 'error'; sessionId: string; error: string };
