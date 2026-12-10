import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import { createAiIpc } from '../../apps/desktop/src/main/ai/ai-ipc';
import type { SafeStorageLike } from '../../apps/desktop/src/main/ai/ai-secret';

function fakeSafe(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) =>
      Buffer.from(Buffer.from(text, 'utf8').toString('base64'), 'utf8'),
    decryptString: (buffer: Buffer) =>
      Buffer.from(buffer.toString('utf8'), 'base64').toString('utf8'),
  };
}

describe('createAiIpc', () => {
  let dir: string;
  let ipc: ReturnType<typeof createAiIpc>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-ai-ipc-'));
    const callHost = async (method: string): Promise<RpcResponse> => {
      if (method === 'ai.config.get') {
        return {
          id: 'host',
          result: { baseUrl: '', model: '', timeoutMs: 30000 },
        };
      }
      return { id: 'host', error: { code: -32601, message: 'unknown' } };
    };
    ipc = createAiIpc({
      callHost,
      safeStorage: fakeSafe(),
      secretDir: path.join(dir, 'secret'),
      sessionsDir: path.join(dir, 'sessions'),
      emit: () => {},
    });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('分发 ai.getConfig', async () => {
    const response = await ipc.handle('ai.getConfig', {});
    expect(response).not.toBeNull();
    expect(
      (response as { result: { hasKey: boolean } }).result.hasKey,
    ).toBe(false);
  });

  it('用空配置发起 ai.chat 时返回可读错误', async () => {
    const response = await ipc.handle('ai.chat', { text: '你好' });
    expect(
      'error' in response! && response!.error?.message,
    ).toContain('Base URL');
  });

  it('非 AI 方法返回 null 交给主分发', async () => {
    expect(await ipc.handle('notes.list', {})).toBeNull();
  });

  it('未知 ai 方法返回 null', async () => {
    expect(await ipc.handle('ai.unknown', {})).toBeNull();
  });
});
