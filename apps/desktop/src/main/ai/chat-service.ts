import { z } from 'zod';
import {
  ErrorCodes,
  fail,
  ok,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import type { AiStreamEvent } from '@workbench/shared/ai/chat';
import type { SecretStore } from './ai-secret';
import { callHostResult } from './host-call';
import {
  streamChat,
  type StreamChatMessage,
} from './llm-stream';
import { AiSessionStore, type StoredMessage } from './session-store';

export const LOCAL_AI_CHAT_METHODS = new Set([
  'ai.chat',
  'ai.stop',
  'ai.sessions',
  'ai.session',
]);

export interface ChatServiceDeps {
  callHost: (method: string, params?: unknown) => Promise<RpcResponse>;
  secret: SecretStore;
  sessions: AiSessionStore;
  emit: (event: AiStreamEvent) => void;
  fetchImpl?: typeof fetch;
}

interface BaseConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

const sessionIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, '无效的会话 id');

const chatSchema = z.object({
  sessionId: sessionIdSchema.optional(),
  text: z.string().trim().min(1, '消息不能为空').max(20000, '消息过长'),
});

const stopSchema = z.object({ sessionId: sessionIdSchema });
const sessionSchema = z.object({ id: sessionIdSchema });

const SYSTEM_PROMPT = [
  '你是听雨工作台内置的 AI 助手。',
  '用中文回答，简洁直接；不确定时明确说明。',
  '当前还没有接入工作台数据工具，不要声称读取了笔记或财务数据。',
].join('\n');

// 历史按字符预算从末尾截取，避免长会话把上下文撑爆
const MAX_HISTORY_CHARS = 24000;

function buildHistoryMessages(
  history: StoredMessage[],
): StreamChatMessage[] {
  const selected: StoredMessage[] = [];
  let used = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    const length = message.text.length;
    if (used + length > MAX_HISTORY_CHARS && selected.length > 0) break;
    selected.unshift(message);
    used += length;
  }
  return selected.map((message) => ({
    role: message.role,
    content: message.text,
  }));
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(error.issues[0]?.message ?? '参数无效', {
        cause: error,
      });
    }
    throw error;
  }
}

export interface ChatService {
  handle: (method: string, params: unknown) => Promise<RpcResponse>;
}

export function createChatService(deps: ChatServiceDeps): ChatService {
  const active = new Map<string, AbortController>();
  // 模型通常按 token 推送，合并后再发给界面，避免每个字都过一次 IPC
  const DELTA_FLUSH_MS = 40;

  async function runTurn(
    sessionId: string,
    config: BaseConfig & { apiKey: string },
    controller: AbortController,
  ): Promise<void> {
    let text = '';
    let pendingDelta = '';
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flushDelta = (): void => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (!pendingDelta) return;
      const chunk = pendingDelta;
      pendingDelta = '';
      deps.emit({ type: 'delta', sessionId, text: chunk });
    };

    try {
      const history = await deps.sessions.load(sessionId);
      if (controller.signal.aborted) throw new Error('已停止');
      const messages: StreamChatMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        ...buildHistoryMessages(history),
      ];

      const result = await streamChat(
        deps.fetchImpl ?? fetch,
        {
          baseUrl: config.baseUrl,
          model: config.model,
          timeoutMs: config.timeoutMs,
          apiKey: config.apiKey,
        },
        messages,
        {
          onDelta: (delta) => {
            text += delta;
            pendingDelta += delta;
            if (!flushTimer) {
              flushTimer = setTimeout(flushDelta, DELTA_FLUSH_MS);
            }
          },
        },
        controller.signal,
      );

      // 结束前把最后一段增量发出去，保证界面拿到的文字完整
      flushDelta();
      const message: StoredMessage = {
        role: 'assistant',
        text: result.text,
        at: Date.now(),
        model: config.model,
      };
      await deps.sessions.append(sessionId, message);
      deps.emit({ type: 'done', sessionId, message });
    } catch (error) {
      flushDelta();
      // 保留已经流出的部分，避免刷新后内容凭空消失
      if (text.length > 0) {
        try {
          await deps.sessions.append(sessionId, {
            role: 'assistant',
            text,
            at: Date.now(),
            model: config.model,
          });
        } catch {
          // 保存失败不覆盖原始错误
        }
      }
      deps.emit({
        type: 'error',
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (active.get(sessionId) === controller) active.delete(sessionId);
    }
  }

  return {
    async handle(method, params) {
      try {
        if (method === 'ai.chat') {
          const input = parseOrThrow(chatSchema, params ?? {});
          const base = await callHostResult<BaseConfig>(
            deps.callHost,
            'ai.config.get',
            {},
          );
          if (!base.baseUrl) {
            return fail(
              'main',
              ErrorCodes.InvalidParams,
              '请先在设置页填写 Base URL',
            );
          }
          if (!base.model) {
            return fail(
              'main',
              ErrorCodes.InvalidParams,
              '请先在设置页填写模型',
            );
          }
          const apiKey = deps.secret.get();
          if (!apiKey) {
            return fail(
              'main',
              ErrorCodes.InvalidParams,
              '请先在设置页保存 API Key',
            );
          }

          const sessionId = input.sessionId ?? deps.sessions.create();
          if (active.has(sessionId)) {
            return fail(
              'main',
              ErrorCodes.InvalidParams,
              '当前会话正在回复，请稍候',
            );
          }

          // 先占位再 await，避免并发请求同时通过检查
          const controller = new AbortController();
          active.set(sessionId, controller);
          try {
            await deps.sessions.append(sessionId, {
              role: 'user',
              text: input.text,
              at: Date.now(),
            });
          } catch (error) {
            if (active.get(sessionId) === controller) {
              active.delete(sessionId);
            }
            throw error;
          }

          deps.emit({ type: 'start', sessionId });
          void runTurn(sessionId, { ...base, apiKey }, controller);
          return ok('main', { sessionId });
        }

        if (method === 'ai.stop') {
          const { sessionId } = parseOrThrow(stopSchema, params ?? {});
          active.get(sessionId)?.abort();
          return ok('main', { ok: true });
        }

        if (method === 'ai.sessions') {
          return ok('main', { sessions: await deps.sessions.list() });
        }

        if (method === 'ai.session') {
          const { id } = parseOrThrow(sessionSchema, params ?? {});
          return ok('main', { messages: await deps.sessions.load(id) });
        }

        return fail(
          'main',
          ErrorCodes.MethodNotFound,
          `unknown ai method: ${method}`,
        );
      } catch (error) {
        return fail(
          'main',
          ErrorCodes.Internal,
          error instanceof Error ? error.message : String(error),
        );
      }
    },
  };
}
