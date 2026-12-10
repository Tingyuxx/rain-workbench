import { buildChatUrl, redact } from './ai-client';

export interface StreamChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamChatConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKey: string;
}

export interface StreamChatCallbacks {
  onDelta: (text: string) => void;
}

export interface StreamChatResult {
  text: string;
  finishReason: string;
}

function truncate(text: string, max = 300): string {
  const compact = text.trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}

interface OpenAiChunk {
  choices?: Array<{
    delta?: { content?: unknown };
    finish_reason?: unknown;
  }>;
  error?: { message?: unknown };
}

/** 调用 OpenAI 兼容的流式 chat/completions，把增量片段回调出去。 */
export async function streamChat(
  fetchImpl: typeof fetch,
  config: StreamChatConfig,
  messages: StreamChatMessage[],
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
): Promise<StreamChatResult> {
  if (signal?.aborted) throw new Error('已停止');
  const controller = new AbortController();
  const forwardAbort = (): void => controller.abort();
  signal?.addEventListener('abort', forwardAbort);

  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.timeoutMs);

  try {
    const response = await fetchImpl(buildChatUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages, stream: true }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        detail = truncate(await response.text());
      } catch {
        detail = '';
      }
      const safe = redact(detail, config.apiKey);
      throw new Error(`HTTP ${response.status}${safe ? `：${safe}` : ''}`);
    }

    if (!response.body) throw new Error('响应体为空');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let finishReason: string | null = null;
    let sawDone = false;

    // 空闲超时：每次 read 前重置，body 中途挂起时不会永久等待
    const resetTimer = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, config.timeoutMs);
    };

    const consume = (raw: string): void => {
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') {
          sawDone = true;
          continue;
        }

        let chunk: OpenAiChunk;
        try {
          chunk = JSON.parse(data) as OpenAiChunk;
        } catch {
          continue;
        }

        if (chunk.error) {
          const message =
            typeof chunk.error.message === 'string'
              ? chunk.error.message
              : '服务端返回错误';
          throw new Error(
            `服务端错误：${redact(message, config.apiKey)}`,
          );
        }

        const choice = chunk.choices?.[0];
        const piece = choice?.delta?.content;
        if (typeof piece === 'string' && piece.length > 0) {
          text += piece;
          callbacks.onDelta(piece);
        }
        if (typeof choice?.finish_reason === 'string') {
          finishReason = choice.finish_reason;
        }
      }
    };

    while (true) {
      resetTimer();
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // 在累计 buffer 上归一化，避免 \r\n 被 chunk 切开时丢边界
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        consume(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
      if (sawDone) {
        void reader.cancel().catch(() => {});
        break;
      }
    }

    if (buffer.trim()) consume(buffer);
    if (!sawDone && finishReason === null) {
      throw new Error('连接提前结束，回答可能不完整');
    }
    return { text, finishReason: finishReason ?? 'stop' };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      if (signal?.aborted) throw new Error('已停止', { cause: error });
      if (timedOut) {
        throw new Error(`请求超时（${config.timeoutMs}ms）`, {
          cause: error,
        });
      }
      throw new Error('请求已中止', { cause: error });
    }
    if (
      error instanceof Error &&
      (error.message.startsWith('HTTP ') ||
        error.message.startsWith('服务端错误：') ||
        error.message === '响应体为空' ||
        error.message === '已停止' ||
        error.message === '连接提前结束，回答可能不完整')
    ) {
      throw error;
    }
    const reason = redact(
      error instanceof Error ? error.message : String(error),
      config.apiKey,
    );
    throw new Error(`网络错误：${reason}`, { cause: error });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}
