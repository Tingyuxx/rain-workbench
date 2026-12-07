import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const pluginIdPattern = /^[A-Za-z0-9._-]+$/;
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype']);
const PERSIST_DEBOUNCE_MS = 200;

export interface PluginConfigService {
  get: (key?: string) => unknown;
  set: (key: string, value: unknown) => void;
}

function assertPluginId(id: string): void {
  if (!pluginIdPattern.test(id) || id === '.' || id === '..') {
    throw new Error(`非法插件 id：${id}`);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitize(values: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!unsafeKeys.has(key)) result[key] = value;
  }
  return result;
}

function cloneValue<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

/**
 * 每个插件的配置，持久化到 data/<pluginId>/config.json。
 * get 是同步的内存读取；set 更新内存后防抖、按插件串行原子写入磁盘。
 */
export class PluginConfigStore {
  private readonly root: string;
  private readonly cache = new Map<string, Record<string, unknown>>();
  private readonly loaded = new Set<string>();
  private readonly dirty = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly chains = new Map<string, Promise<void>>();
  private readonly blocked = new Set<string>();

  constructor(root: string) {
    this.root = root;
  }

  private dir(pluginId: string): string {
    assertPluginId(pluginId);
    return path.join(this.root, pluginId);
  }

  private file(pluginId: string): string {
    return path.join(this.dir(pluginId), 'config.json');
  }

  private ensureLoaded(pluginId: string): void {
    if (this.loaded.has(pluginId)) return;

    let raw: string;
    try {
      raw = fsSync.readFileSync(this.file(pluginId), 'utf8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        // 读取错误不缓存，下次再试；同时阻止写入，避免用空配置覆盖原文件
        this.blocked.add(pluginId);
        console.warn(`[plugin-config] 读取 ${pluginId} 配置失败:`, error);
        return;
      }
      this.blocked.delete(pluginId);
      this.cache.set(pluginId, {});
      this.loaded.add(pluginId);
      return;
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      this.cache.set(pluginId, isPlainObject(parsed) ? sanitize(parsed) : {});
    } catch (error) {
      console.warn(`[plugin-config] ${pluginId} 配置损坏，已按空配置处理:`, error);
      this.cache.set(pluginId, {});
    }
    this.blocked.delete(pluginId);
    this.loaded.add(pluginId);
  }

  get(pluginId: string): Record<string, unknown>;
  get(pluginId: string, key: string): unknown;
  get(pluginId: string, key?: string): unknown {
    this.ensureLoaded(pluginId);
    const values = this.cache.get(pluginId) ?? {};
    if (key === undefined) return cloneValue(values);
    return Object.prototype.hasOwnProperty.call(values, key)
      ? cloneValue(values[key])
      : undefined;
  }

  set(pluginId: string, key: string, value: unknown): void {
    if (unsafeKeys.has(key)) {
      throw new Error(`不支持的配置键：${key}`);
    }
    this.ensureLoaded(pluginId);
    if (this.blocked.has(pluginId)) {
      throw new Error(`插件配置不可读，已阻止写入：${pluginId}`);
    }
    const values = this.cache.get(pluginId) ?? {};
    this.cache.set(pluginId, { ...values, [key]: cloneValue(value) });
    this.schedule(pluginId);
  }

  service(pluginId: string): PluginConfigService {
    return {
      get: (key?: string) =>
        key === undefined ? this.get(pluginId) : this.get(pluginId, key),
      set: (key: string, value: unknown) => this.set(pluginId, key, value),
    };
  }

  private schedule(pluginId: string): void {
    this.dirty.add(pluginId);
    const existing = this.timers.get(pluginId);
    if (existing) clearTimeout(existing);
    this.timers.set(
      pluginId,
      setTimeout(() => {
        this.timers.delete(pluginId);
        void this.enqueuePersist(pluginId);
      }, PERSIST_DEBOUNCE_MS),
    );
  }

  private enqueuePersist(pluginId: string): Promise<void> {
    this.dirty.delete(pluginId);
    const previous = this.chains.get(pluginId) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(() => this.persist(pluginId))
      .catch((error) => {
        console.error(`[plugin-config] 保存 ${pluginId} 配置失败:`, error);
      });
    this.chains.set(pluginId, next);
    void next.finally(() => {
      if (this.chains.get(pluginId) === next) this.chains.delete(pluginId);
    });
    return next;
  }

  private async persist(pluginId: string): Promise<void> {
    const values = this.cache.get(pluginId) ?? {};
    const dir = this.dir(pluginId);
    await fs.mkdir(dir, { recursive: true });
    const file = this.file(pluginId);
    const temp = path.join(dir, `.config.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temp, `${JSON.stringify(values, null, 2)}\n`, 'utf8');
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  async flush(): Promise<void> {
    // 等待期间可能还有新的 set，循环直到 dirty / timer / chains 全部排空
    while (
      this.timers.size > 0 ||
      this.dirty.size > 0 ||
      this.chains.size > 0
    ) {
      for (const timer of this.timers.values()) clearTimeout(timer);
      this.timers.clear();

      for (const pluginId of [...this.dirty]) this.enqueuePersist(pluginId);
      if (this.chains.size === 0) break;
      await Promise.all([...this.chains.values()]);
    }
  }
}
