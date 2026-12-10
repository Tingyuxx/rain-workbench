export interface AiConnectionConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKey: string;
}

export interface AiConnectionResult {
  ok: true;
  latencyMs: number;
  model: string;
}

/** 去掉尾部斜杠，并兼容误填到 /chat/completions 的情况。 */
export function normalizeBaseUrl(input: string): string {
  return input
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '')
    .replace(/\/+$/, '');
}

export function buildChatUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

function truncate(text: string, max = 300): string {
  const compact = text.trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}

/** 上游错误体可能回显 Key，返回前先抹掉（过短的不处理，避免误伤普通文本）。 */
export function redact(text: string, secret: string): string {
  return secret.length >= 8 ? text.split(secret).join('***') : text;
}

/** 用一次最小 chat 请求验证 Base URL / 模型 / Key 是否可用。 */
export async function testAiConnection(
  fetchImpl: typeof fetch,
  config: AiConnectionConfig,
): Promise<AiConnectionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  const started = Date.now();

  try {
    const response = await fetchImpl(buildChatUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - started;

    if (!response.ok) {
      let detail = '';
      try {
        detail = truncate(await response.text());
      } catch {
        detail = '';
      }
      const safeDetail = redact(detail, config.apiKey);
      throw new Error(
        `HTTP ${response.status}${safeDetail ? `：${safeDetail}` : ''}`,
      );
    }

    // 读空响应体，确保连接真正完成
    await response.text().catch(() => '');
    return { ok: true, latencyMs, model: config.model };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`请求超时（${config.timeoutMs}ms）`, { cause: error });
    }
    if (error instanceof Error && error.message.startsWith('HTTP ')) {
      throw error;
    }
    const reason = redact(
      error instanceof Error ? error.message : String(error),
      config.apiKey,
    );
    throw new Error(`网络错误：${reason}`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}
