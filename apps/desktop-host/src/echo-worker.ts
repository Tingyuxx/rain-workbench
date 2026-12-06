import process from 'node:process';

const methods: Record<
  string,
  (params: unknown) => unknown | Promise<unknown>
> = {
  'worker.echo': (params) => ({
    echo: params,
    pid: process.pid,
  }),
  'worker.crash': () => {
    process.exit(1);
  },
};

process.on('message', async (message: any) => {
  if (message?.type === 'shutdown') {
    process.exit(0);
  }

  if (message?.type !== 'rpc') return;

  const { id, method, params } = message.request as {
    id: string;
    method: string;
    params?: unknown;
  };

  try {
    const handler = methods[method];
    if (!handler) {
      throw new Error(`unknown worker method: ${method}`);
    }

    const result = await handler(params);
    process.send?.({ type: 'rpc:response', response: { id, result } });
  } catch (error) {
    process.send?.({
      type: 'rpc:response',
      response: {
        id,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : String(error),
        },
      },
    });
  }
});

process.on('disconnect', () => process.exit(0));

process.send?.({
  type: 'ready',
  methods: Object.keys(methods),
  pid: process.pid,
});
