import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface StoredMessage {
  role: 'user' | 'assistant';
  text: string;
  at: number;
  model?: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

function isStoredMessage(value: unknown): value is StoredMessage {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.role === 'user' || record.role === 'assistant') &&
    typeof record.text === 'string' &&
    typeof record.at === 'number'
  );
}

/** 每个会话一个 JSONL：一行一条消息，追加写入，读取时容错跳过坏行。 */
export class AiSessionStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  create(): string {
    return randomUUID();
  }

  private file(id: string): string {
    if (!SESSION_ID.test(id)) throw new Error('无效的会话 id');
    return path.join(this.dir, `${id}.jsonl`);
  }

  async append(id: string, message: StoredMessage): Promise<void> {
    const file = this.file(id);
    await fs.mkdir(this.dir, { recursive: true });
    await fs.appendFile(file, `${JSON.stringify(message)}\n`, 'utf8');
  }

  async load(id: string): Promise<StoredMessage[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.file(id), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }

    const messages: StoredMessage[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const value: unknown = JSON.parse(line);
        if (isStoredMessage(value)) messages.push(value);
      } catch {
        // 跳过损坏行，保留其余历史
      }
    }
    return messages;
  }

  async list(): Promise<SessionSummary[]> {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(this.dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const sessions: SessionSummary[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      const id = entry.name.slice(0, -'.jsonl'.length);
      if (!SESSION_ID.test(id)) continue;

      const file = path.join(this.dir, entry.name);
      let raw: string;
      try {
        raw = await fs.readFile(file, 'utf8');
      } catch {
        continue;
      }

      // 只解析到第一条用户消息用于标题，其余行仅计数，避免逐行 JSON.parse
      let messageCount = 0;
      let title = '新对话';
      let foundTitle = false;
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        messageCount += 1;
        if (foundTitle) continue;
        try {
          const value: unknown = JSON.parse(line);
          if (isStoredMessage(value) && value.role === 'user') {
            title = value.text.slice(0, 60);
            foundTitle = true;
          }
        } catch {
          // 损坏行只计数
        }
      }
      if (messageCount === 0) continue;

      let updatedAt: number;
      try {
        updatedAt = (await fs.stat(file)).mtimeMs;
      } catch {
        updatedAt = Date.now();
      }

      sessions.push({ id, title, updatedAt, messageCount });
    }

    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  }
}
