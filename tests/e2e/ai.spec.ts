import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchWorkbench } from './launch';

type Mode = 'ok' | 'fail' | 'slow';

function startFakeOpenAi(
  mode: Mode,
): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      if (
        request.method !== 'POST' ||
        !request.url?.includes('/chat/completions')
      ) {
        response.writeHead(404);
        response.end();
        return;
      }
      request.resume();

      if (mode === 'fail') {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({
            error: { message: 'upstream rejected key sk-test-12345678' },
          }),
        );
        return;
      }

      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      const send = (payload: unknown): void => {
        response.write(`data: ${JSON.stringify(payload)}\n\n`);
      };
      send({ choices: [{ delta: { content: '你好' } }] });

      if (mode === 'slow') {
        setTimeout(() => {
          send({ choices: [{ delta: { content: '，我是助手' } }] });
          send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
          response.write('data: [DONE]\n\n');
          response.end();
        }, 300);
        return;
      }

      send({ choices: [{ delta: { content: '，我是助手' } }] });
      send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
      response.write('data: [DONE]\n\n');
      response.end();
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        port: typeof address === 'object' && address ? address.port : 0,
      });
    });
  });
}

async function configureAi(window: Page, port: number): Promise<void> {
  await window.getByTestId('nav-settings').click();
  await window.getByTestId('ai-base-url').fill(`http://127.0.0.1:${port}/v1`);
  await window.getByTestId('ai-model').fill('fake-model');
  await window.getByTestId('ai-api-key').fill('sk-test-12345678');
  await window.getByTestId('ai-save').click();
  await expect(window.getByTestId('ai-notice')).toHaveText('已保存');
}

async function openApp(mode: Mode) {
  const profileDir = path.resolve(`test-results/e2e-ai-${mode}-profile`);
  fs.rmSync(profileDir, { recursive: true, force: true });
  const { server, port } = await startFakeOpenAi(mode);
  const app = await launchWorkbench(profileDir);
  const window = await app.firstWindow();
  return {
    window,
    port,
    close: async (): Promise<void> => {
      await app.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('AI: 配置模型后流式对话并保存会话', async () => {
  const { window, port, close } = await openApp('ok');
  try {
    await configureAi(window, port);
    await window.getByTestId('nav-ai').click();
    await window.getByTestId('ai-input').fill('你好');
    await window.getByTestId('ai-send').click();

    await expect(window.getByTestId('ai-message-assistant')).toHaveText(
      '你好，我是助手',
      { timeout: 10000 },
    );
    await expect(window.getByTestId('ai-sessions')).toContainText('你好');
  } finally {
    await close();
  }
});

test('AI: 请求失败时错误提示保持可见且不含 Key', async () => {
  const { window, port, close } = await openApp('fail');
  try {
    await configureAi(window, port);
    await window.getByTestId('nav-ai').click();
    await window.getByTestId('ai-input').fill('你好');
    await window.getByTestId('ai-send').click();

    const error = window.getByTestId('ai-error');
    await expect(error).toBeVisible({ timeout: 10000 });
    await expect(error).toContainText('HTTP 401');
    await window.waitForTimeout(600);
    await expect(error).toBeVisible();
    await expect(error).not.toContainText('sk-test-12345678');
    await expect(error).toContainText('***');
  } finally {
    await close();
  }
});

test('AI: 流式中新建对话不会接管旧会话事件', async () => {
  const { window, port, close } = await openApp('slow');
  try {
    await configureAi(window, port);
    await window.getByTestId('nav-ai').click();
    await window.getByTestId('ai-input').fill('第一句');
    await window.getByTestId('ai-send').click();

    await expect(window.getByTestId('ai-streaming')).toBeVisible();
    await window.getByTestId('ai-new').click();
    await window.waitForTimeout(800);

    await expect(window.getByTestId('ai-message-assistant')).toHaveCount(0);
    await expect(window.getByTestId('ai-streaming')).toHaveCount(0);
  } finally {
    await close();
  }
});
