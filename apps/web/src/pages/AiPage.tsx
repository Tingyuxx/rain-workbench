import { memo, useEffect, useRef, useState } from 'react';
import { Bot, Plus, Send, Square, User } from 'lucide-react';
import type {
  AiChatMessage,
  AiSessionSummary,
  AiStreamEvent,
} from '@workbench/shared/ai/chat';
import { Card, EmptyState, PageHeader } from '../components/ui';
import type { RpcResult } from '../types';

interface AiPageProps {
  aiEnabled: boolean;
  onOpenSettings: () => void;
}

async function invokeAi<T>(
  method: string,
  params?: unknown,
): Promise<T | undefined> {
  if (!window.workbench) throw new Error('preload 未加载');
  const response = (await window.workbench.invoke(
    method,
    params,
  )) as RpcResult<T>;
  if (response.error) throw new Error(response.error.message ?? '调用失败');
  return response.result;
}

// 流式输出时只有末尾气泡在变，历史消息不再跟着整页重渲染
const MessageRow = memo(function MessageRow({
  message,
}: {
  message: AiChatMessage;
}) {
  return (
    <div
      className={`ai-message ${message.role}`}
      data-testid={`ai-message-${message.role}`}
    >
      <span className="ai-avatar">
        {message.role === 'user' ? <User size={14} /> : <Bot size={14} />}
      </span>
      <div className="ai-bubble">{message.text}</div>
    </div>
  );
});

export function AiPage({ aiEnabled, onOpenSettings }: AiPageProps) {
  const [sessions, setSessions] = useState<AiSessionSummary[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [streamText, setStreamText] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [input, setInput] = useState('');
  const sessionRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const ignoredSessionsRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  async function refreshSessions(): Promise<void> {
    try {
      const result = await invokeAi<{ sessions: AiSessionSummary[] }>(
        'ai.sessions',
      );
      if (result) setSessions(result.sessions);
    } catch {
      // 列表刷新失败不影响对话
    }
  }

  async function loadSession(
    id: string,
    keepNotice = false,
  ): Promise<void> {
    const seq = ++loadSeqRef.current;
    setSessionLoading(true);
    try {
      const result = await invokeAi<{ messages: AiChatMessage[] }>(
        'ai.session',
        { id },
      );
      if (seq !== loadSeqRef.current) return;
      if (result) {
        sessionRef.current = id;
        setSessionId(id);
        setMessages(result.messages);
        setStreamText('');
        setStreaming(false);
        if (!keepNotice) setNotice('');
      }
    } catch (error) {
      if (seq === loadSeqRef.current) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (seq === loadSeqRef.current) setSessionLoading(false);
    }
  }

  useEffect(() => {
    void refreshSessions();
  }, []);

  useEffect(() => {
    const api = window.workbench?.ai;
    if (!api) return;

    return api.onEvent((event: AiStreamEvent) => {
      const current = sessionRef.current;
      if (current && event.sessionId !== current) return;
      if (!current) {
        // 新建对话后旧会话仍可能推送事件，直接忽略
        if (ignoredSessionsRef.current.has(event.sessionId)) return;
        sessionRef.current = event.sessionId;
        setSessionId(event.sessionId);
      }

      if (event.type === 'start') {
        setStreaming(true);
        setStreamText('');
        setNotice('');
      } else if (event.type === 'delta') {
        setStreamText((text) => text + event.text);
      } else if (event.type === 'done') {
        setStreaming(false);
        setStreamText('');
        setMessages((current) => [...current, event.message]);
        void refreshSessions();
      } else {
        setStreaming(false);
        setStreamText('');
        setNotice(event.error);
        void loadSession(event.sessionId, true);
        void refreshSessions();
      }
    });
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, streamText]);

  async function send(): Promise<void> {
    const text = input.trim();
    if (!text || streaming) return;

    setInput('');
    setNotice('');
    setMessages((current) => [
      ...current,
      { role: 'user', text, at: Date.now() },
    ]);

    try {
      const result = await invokeAi<{ sessionId: string }>('ai.chat', {
        ...(sessionId ? { sessionId } : {}),
        text,
      });
      if (result?.sessionId) {
        sessionRef.current = result.sessionId;
        setSessionId(result.sessionId);
      }
    } catch (error) {
      setStreaming(false);
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  async function stop(): Promise<void> {
    const id = sessionRef.current;
    if (!id) return;
    try {
      await invokeAi('ai.stop', { sessionId: id });
    } catch {
      // 停止失败不打扰用户
    }
  }

  function newChat(): void {
    const old = sessionRef.current;
    if (old) {
      ignoredSessionsRef.current.add(old);
      if (streaming) void invokeAi('ai.stop', { sessionId: old });
    }
    sessionRef.current = null;
    setSessionId(null);
    setMessages([]);
    setStreamText('');
    setStreaming(false);
    setNotice('');
  }

  return (
    <div className="page ai-page">
      <PageHeader
        title="AI"
        subtitle="与工作台对话"
        actions={
          <button
            className="btn secondary"
            data-testid="ai-new"
            onClick={newChat}
          >
            <Plus size={15} />
            新对话
          </button>
        }
      />

      {!aiEnabled ? (
        <Card title="AI 未启用">
          <EmptyState
            icon={<Bot size={20} />}
            title="AI 功能包未启用"
            description="在设置里启用 AI 功能包并重启，即可开始对话。"
            action={
              <button className="btn primary" onClick={onOpenSettings}>
                去设置
              </button>
            }
          />
        </Card>
      ) : (
        <div className="ai-layout">
          <aside className="ai-sessions" data-testid="ai-sessions">
            {sessions.length === 0 ? (
              <p className="ai-sessions-empty">还没有会话</p>
            ) : (
              sessions.map((session) => (
                <button
                  key={session.id}
                  className={`ai-session-item${
                    session.id === sessionId ? ' active' : ''
                  }`}
                  data-testid={`ai-session-${session.id}`}
                  onClick={() => void loadSession(session.id)}
                >
                  <strong>{session.title}</strong>
                  <small>{session.messageCount} 条</small>
                </button>
              ))
            )}
          </aside>

          <section className="ai-chat">
            <div
              className="ai-messages"
              ref={scrollRef}
              data-testid="ai-messages"
              role="log"
              aria-live="polite"
            >
              {sessionLoading && (
                <div className="ai-empty" data-testid="ai-session-loading">
                  正在加载对话…
                </div>
              )}
              {messages.length === 0 && !streaming && !sessionLoading && (
                <div className="ai-empty">问点什么吧。</div>
              )}
              {messages.map((message, index) => (
                <MessageRow
                  key={`${message.at}-${index}`}
                  message={message}
                />
              ))}
              {streaming && (
                <div
                  className="ai-message assistant"
                  data-testid="ai-streaming"
                >
                  <span className="ai-avatar">
                    <Bot size={14} />
                  </span>
                  <div className="ai-bubble">
                    {streamText || '…'}
                    <span className="ai-caret" />
                  </div>
                </div>
              )}
            </div>

            {notice && (
              <p className="notice error" data-testid="ai-error">
                {notice}
              </p>
            )}

            <div className="ai-composer">
              <textarea
                data-testid="ai-input"
                aria-label="输入消息"
                value={input}
                rows={3}
                placeholder="输入消息，Enter 发送，Shift+Enter 换行"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              {streaming ? (
                <button
                  className="btn secondary"
                  data-testid="ai-stop"
                  onClick={() => void stop()}
                >
                  <Square size={14} />
                  停止
                </button>
              ) : (
                <button
                  className="btn primary"
                  data-testid="ai-send"
                  disabled={!input.trim()}
                  onClick={() => void send()}
                >
                  <Send size={14} />
                  发送
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
