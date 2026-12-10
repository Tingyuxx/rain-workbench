import { fork, type ChildProcess } from 'node:child_process';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';

interface PendingCall {
  resolve: (value: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface WorkerState {
  pluginId: string;
  entry: string;
  child: ChildProcess | null;
  methods: string[];
  pending: Map<string, PendingCall>;
  callSeq: number;
  restarts: number;
  stopping: boolean;
  ready: Promise<void> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

export interface WorkerHandle {
  pid?: number;
  methods: string[];
}

const MAX_RESTARTS = 3;
const START_TIMEOUT_MS = 10000;
const CALL_TIMEOUT_MS = 30000;

export class WorkerSupervisor {
  private workers = new Map<string, WorkerState>();

  async start(pluginId: string, entry: string): Promise<WorkerHandle> {
    let state = this.workers.get(pluginId);
    if (!state) {
      state = {
        pluginId,
        entry,
        child: null,
        methods: [],
        pending: new Map(),
        callSeq: 0,
        restarts: 0,
        stopping: false,
        ready: null,
        retryTimer: null,
      };
      this.workers.set(pluginId, state);
    }

    state.entry = entry;
    await this.spawn(state);

    return {
      pid: state.child?.pid,
      methods: state.methods,
    };
  }

  private spawn(state: WorkerState): Promise<void> {
    if (state.ready) return state.ready;

    state.ready = new Promise<void>((resolve, reject) => {
      const child = fork(state.entry, [], {
        env: {
          ...process.env,
          WORKBENCH_WORKER_ID: state.pluginId,
        },
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      });
      state.child = child;

      let settled = false;

      const settle = (error?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };

      const timer = setTimeout(() => {
        settle(new Error(`worker start timeout: ${state.pluginId}`));
        child.kill();
      }, START_TIMEOUT_MS);

      child.on('message', (message: any) => {
        if (message?.type === 'ready') {
          state.methods = Array.isArray(message.methods)
            ? message.methods
            : [];
          // 健康启动后清零，按“连续失败”而不是“累计失败”计算重启次数
          state.restarts = 0;
          settle();
        }

        if (message?.type === 'rpc:response') {
          const pending = state.pending.get(message.response.id);
          if (!pending) return;
          clearTimeout(pending.timer);
          state.pending.delete(message.response.id);
          pending.resolve(message.response as RpcResponse);
        }
      });

      child.on('exit', (code, signal) => {
        const reason = `worker exited: ${code ?? signal}`;
        state.child = null;
        state.ready = null;

        for (const [id, pending] of state.pending) {
          clearTimeout(pending.timer);
          pending.reject(new Error(reason));
          state.pending.delete(id);
        }

        if (!settled) {
          settle(new Error(reason));
        }

        if (state.stopping) return;

        if (state.restarts < MAX_RESTARTS) {
          state.restarts += 1;
          const delay = 500 * state.restarts;
          console.warn(
            `[worker:${state.pluginId}] ${reason}; restart ${state.restarts}/${MAX_RESTARTS} in ${delay}ms`,
          );
          state.retryTimer = setTimeout(() => {
            state.retryTimer = null;
            if (state.stopping) return;
            void this.spawn(state).catch((error) => {
              console.error(
                `[worker:${state.pluginId}] restart failed:`,
                error,
              );
            });
          }, delay);
        } else {
          console.error(
            `[worker:${state.pluginId}] ${reason}; restart limit reached`,
          );
        }
      });

      child.on('error', (error) => {
        if (!settled) settle(error);
      });
    });

    return state.ready;
  }

  async call(
    pluginId: string,
    method: string,
    params?: unknown,
  ): Promise<unknown> {
    const state = this.workers.get(pluginId);
    if (!state?.child) {
      throw new Error(`worker unavailable: ${pluginId}`);
    }

    const id = String(++state.callSeq);

    const response = await new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        state.pending.delete(id);
        reject(new Error(`worker call timeout: ${method}`));
      }, CALL_TIMEOUT_MS);

      state.pending.set(id, { resolve, reject, timer });

      try {
        state.child!.send({
          type: 'rpc',
          request: { id, method, params },
        });
      } catch (error) {
        clearTimeout(timer);
        state.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });

    if ('error' in response) {
      throw new Error(response.error.message);
    }

    return response.result;
  }

  async stopAll(): Promise<void> {
    for (const state of this.workers.values()) {
      state.stopping = true;
      if (state.retryTimer) {
        clearTimeout(state.retryTimer);
        state.retryTimer = null;
      }
      state.child?.send({ type: 'shutdown' });
      state.child?.kill();

      for (const [id, pending] of state.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error('worker stopped'));
        state.pending.delete(id);
      }

      state.child = null;
      state.ready = null;
    }
  }
}
