import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SecretStore,
  type SafeStorageLike,
} from '../../apps/desktop/src/main/ai/ai-secret';

function fakeSafe(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    // 用 base64 模拟加密，保证落盘不出现明文
    encryptString: (text: string) =>
      Buffer.from(Buffer.from(text, 'utf8').toString('base64'), 'utf8'),
    decryptString: (buffer: Buffer) => {
      const text = Buffer.from(buffer.toString('utf8'), 'base64').toString(
        'utf8',
      );
      if (!text) throw new Error('bad ciphertext');
      return text;
    },
  };
}

describe('SecretStore', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-ai-secret-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('加密保存后可读回，落盘内容不含明文', () => {
    const store = new SecretStore(fakeSafe(), dir);
    store.set('sk-test-123');

    expect(store.has()).toBe(true);
    expect(store.get()).toBe('sk-test-123');
    expect(
      fs.readFileSync(path.join(dir, 'key.bin'), 'utf8'),
    ).not.toContain('sk-test-123');
  });

  it('空字符串会清除已保存的密钥', () => {
    const store = new SecretStore(fakeSafe(), dir);
    store.set('sk');
    store.set('');

    expect(store.has()).toBe(false);
    expect(fs.existsSync(path.join(dir, 'key.bin'))).toBe(false);
  });

  it('解密失败时按未配置处理', () => {
    const store = new SecretStore(fakeSafe(), dir);
    store.set('sk');
    const broken = new SecretStore(
      {
        ...fakeSafe(),
        decryptString: () => {
          throw new Error('decrypt failed');
        },
      },
      dir,
    );

    expect(broken.get()).toBeNull();
  });

  it('系统加密不可用时拒绝保存', () => {
    const store = new SecretStore(fakeSafe(false), dir);
    expect(() => store.set('sk')).toThrow('安全存储不可用');
  });
});
