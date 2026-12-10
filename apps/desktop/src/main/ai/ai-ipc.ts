import type { AiStreamEvent } from '@workbench/shared/ai/chat';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import { handleLocalAi, LOCAL_AI_METHODS } from './ai-local';
import { SecretStore, type SafeStorageLike } from './ai-secret';
import { createChatService, LOCAL_AI_CHAT_METHODS } from './chat-service';
import { AiSessionStore } from './session-store';

export interface AiIpcDeps {
  callHost: (method: string, params?: unknown) => Promise<RpcResponse>;
  safeStorage: SafeStorageLike;
  secretDir: string;
  sessionsDir: string;
  emit: (event: AiStreamEvent) => void;
}

export interface AiIpc {
  /** 处理 ai.* 方法；非 AI 方法返回 null，交由主分发继续。 */
  handle: (method: string, params: unknown) => Promise<RpcResponse | null>;
}

export function createAiIpc(deps: AiIpcDeps): AiIpc {
  const secret = new SecretStore(deps.safeStorage, deps.secretDir);
  const chat = createChatService({
    callHost: deps.callHost,
    secret,
    sessions: new AiSessionStore(deps.sessionsDir),
    emit: deps.emit,
  });

  return {
    async handle(method, params) {
      if (LOCAL_AI_METHODS.has(method)) {
        return handleLocalAi(method, params, {
          callHost: deps.callHost,
          secret,
        });
      }
      if (LOCAL_AI_CHAT_METHODS.has(method)) {
        return chat.handle(method, params);
      }
      return null;
    },
  };
}
