interface HostResponse {
  id?: string;
  result?: unknown;
  error?: { message?: string };
}

const nonce = new URLSearchParams(location.search).get('nonce') ?? '';
const REQUEST_TIMEOUT = 30_000;
let nextId = 0;
const pending = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

window.addEventListener('message', (event) => {
  const data = event.data as
    | {
        source?: string;
        nonce?: string;
        requestId?: string;
        response?: HostResponse;
      }
    | undefined;

  if (
    !data ||
    data.source !== 'host' ||
    data.nonce !== nonce ||
    !data.requestId
  ) {
    return;
  }

  const waiter = pending.get(data.requestId);
  if (!waiter) return;
  pending.delete(data.requestId);
  clearTimeout(waiter.timer);

  if (data.response?.error) {
    waiter.reject(new Error(data.response.error.message ?? '调用失败'));
    return;
  }

  waiter.resolve(data.response?.result);
});

export function invoke<T>(method: string, params?: unknown): Promise<T> {
  if (!nonce) {
    return Promise.reject(new Error('插件缺少 nonce，未在宿主中运行'));
  }

  const id = String(++nextId);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`调用超时：${method}`));
    }, REQUEST_TIMEOUT);
    pending.set(id, {
      resolve: resolve as (value: unknown) => void,
      reject,
      timer,
    });
    parent.postMessage(
      { source: 'plugin', nonce, request: { id, method, params } },
      '*',
    );
  });
}
