import { fork, type ChildProcess } from 'node:child_process';
import {
  ErrorCodes,
  fail,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import type { BackupProgress } from '@workbench/shared/backup/backup';

export interface HostConfig {
  hostEntry: string;
  bundlesDir: string;
  profileDir: string;
}

let config: HostConfig | null = null;
let host: ChildProcess | null = null;
let hostReady: Promise<void> | null = null;
let nextRequestId = 0;

const pending = new Map<
  string,
  {
    resolve: (value: RpcResponse) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    onProgress?: (progress: BackupProgress) => void;
  }
>();

export function initHost(next: HostConfig): void {
  config = next;
}

function rejectPending(error: Error): void {
  for (const [id, waiter] of pending) {
    clearTimeout(waiter.timer);
    waiter.reject(error);
    pending.delete(id);
  }
}

export function startHost(): Promise<void> {
  if (hostReady) return hostReady;
  if (!config) {
    return Promise.reject(new Error('desktop-host 未初始化'));
  }
  const cfg = config;

  hostReady = new Promise<void>((resolve, reject) => {
    const child = fork(cfg.hostEntry, [], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        WORKBENCH_BUNDLES_DIR: cfg.bundlesDir,
        WORKBENCH_PROFILE_DIR: cfg.profileDir,
      },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    host = child;

    let settled = false;

    const settle = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      settle(new Error('desktop-host 启动超时'));
      child.kill();
    }, 15000);

    child.on('message', (message: any) => {
      if (message?.type === 'ready') {
        settle();
      }

      if (message?.type === 'rpc:progress') {
        pending
          .get(message.id)
          ?.onProgress?.(message.progress as BackupProgress);
      }

      if (message?.type === 'rpc:response') {
        const waiter = pending.get(message.response.id);
        if (!waiter) return;
        clearTimeout(waiter.timer);
        pending.delete(message.response.id);
        waiter.resolve(message.response as RpcResponse);
      }
    });

    child.on('exit', (code, signal) => {
      const wasReady = settled;
      host = null;
      hostReady = null;
      clearTimeout(timer);
      rejectPending(new Error(`desktop-host 已退出：${code ?? signal}`));
      if (!wasReady) {
        settle(new Error(`desktop-host 启动前退出：${code ?? signal}`));
      }
    });

    child.on('error', (error) => {
      host = null;
      hostReady = null;
      clearTimeout(timer);
      rejectPending(error);
      settle(error);
    });
  });

  return hostReady;
}

export function startHostRequest(
  method: string,
  params: unknown,
  timeoutMs: number,
  onProgress?: (progress: BackupProgress) => void,
): { promise: Promise<RpcResponse>; cancel: () => void } {
  const id = String(++nextRequestId);
  const promise = startHost().then(
    () =>
      new Promise<RpcResponse>((resolve, reject) => {
        if (!host) {
          resolve(fail('host', ErrorCodes.Internal, 'desktop-host 不可用'));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(id);
          // 超时也要通知宿主取消，否则它会继续跑到完成
          host?.send({ type: 'rpc:cancel', id });
          reject(new Error(`desktop-host 请求超时：${method}`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer, onProgress });
        host!.send({ type: 'rpc', request: { id, method, params } });
      }),
  );
  return {
    promise,
    cancel: () => {
      const waiter = pending.get(id);
      if (waiter) {
        clearTimeout(waiter.timer);
        pending.delete(id);
        waiter.reject(new Error('已取消'));
      }
      host?.send({ type: 'rpc:cancel', id });
    },
  };
}

export function callHost(
  method: string,
  params?: unknown,
  timeoutMs = 30000,
): Promise<RpcResponse> {
  return startHostRequest(method, params, timeoutMs).promise;
}

/** 通知宿主退出，并在一段时间后强杀，避免卡住。 */
export function shutdownHost(): void {
  host?.send({ type: 'shutdown' });
  setTimeout(() => {
    host?.kill();
    host = null;
  }, 1500);
}
