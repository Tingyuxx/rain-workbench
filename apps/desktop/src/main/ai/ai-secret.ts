import fs from 'node:fs';
import path from 'node:path';

// 只依赖注入的 safeStorage，不 import electron，便于单元测试。
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class SecretStore {
  private readonly safe: SafeStorageLike;
  private readonly dir: string;

  constructor(safe: SafeStorageLike, dir: string) {
    this.safe = safe;
    this.dir = dir;
  }

  private file(): string {
    return path.join(this.dir, 'key.bin');
  }

  get(): string | null {
    let buffer: Buffer;
    try {
      buffer = fs.readFileSync(this.file());
    } catch {
      return null;
    }
    if (buffer.length === 0) return null;
    try {
      const value = this.safe.decryptString(buffer);
      return value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }

  has(): boolean {
    return this.get() !== null;
  }

  set(value: string): void {
    if (value.length === 0) {
      this.clear();
      return;
    }
    if (!this.safe.isEncryptionAvailable()) {
      throw new Error('系统安全存储不可用，无法安全保存 API Key');
    }
    fs.mkdirSync(this.dir, { recursive: true });
    const encrypted = this.safe.encryptString(value);
    const target = this.file();
    const temp = path.join(this.dir, `key.${process.pid}.tmp`);
    fs.writeFileSync(temp, encrypted, { mode: 0o600 });
    fs.renameSync(temp, target);
  }

  clear(): void {
    fs.rmSync(this.file(), { force: true });
  }
}
