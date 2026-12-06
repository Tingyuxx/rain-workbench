import { createKernel } from '@workbench/kernel';
import { createRouter, handleRequest } from '@workbench/ipc';
import { pingPlugin } from './ping-plugin';

async function main(): Promise<void> {
  const kernel = await createKernel();
  await kernel.load(pingPlugin);

  const router = createRouter({
    'app.ping': (params) => kernel.invoke('app.ping', params),
  });

  process.on('message', async (message: any) => {
    try {
      if (message?.type === 'shutdown') {
        try {
          await kernel.dispose();
        } finally {
          process.exit(0);
        }
      }

      if (message?.type !== 'rpc') return;

      const response = await handleRequest(router, message.request);
      process.send?.({ type: 'rpc:response', response });
    } catch (error) {
      console.error('[desktop-host] message handler failed:', error);
    }
  });

  process.on('disconnect', () => {
    void kernel.dispose().finally(() => process.exit(0));
  });

  process.send?.({ type: 'ready' });
}

main().catch((error) => {
  console.error('[desktop-host]', error);
  process.exit(1);
});
