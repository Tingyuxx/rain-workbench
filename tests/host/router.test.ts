import { describe, expect, it } from 'vitest';
import { createRouter, handleRequest } from '@workbench/ipc';
import { ErrorCodes } from '@workbench/shared/protocol/envelope';

describe('IPC router', () => {
  it('routes a known method and returns its result', async () => {
    const router = createRouter({
      'app.ping': async (params) => ({ pong: params }),
    });

    const response = await handleRequest(router, {
      id: '1',
      method: 'app.ping',
      params: { x: 1 },
    });

    expect(response).toEqual({ id: '1', result: { pong: { x: 1 } } });
  });

  it('returns method-not-found for unknown methods', async () => {
    const response = await handleRequest(createRouter({}), {
      id: '2',
      method: 'missing',
    });

    expect(response).toEqual({
      id: '2',
      error: {
        code: ErrorCodes.MethodNotFound,
        message: 'unknown method: missing',
      },
    });
  });

  it('converts thrown errors into internal errors', async () => {
    const router = createRouter({
      boom: async () => {
        throw new Error('bad');
      },
    });

    const response = await handleRequest(router, { id: '3', method: 'boom' });

    expect(response).toEqual({
      id: '3',
      error: { code: ErrorCodes.Internal, message: 'bad' },
    });
  });

  it('returns invalid-request for malformed input', async () => {
    const response = await handleRequest(createRouter({}), { method: 'x' });

    expect(response).toEqual({
      id: 'unknown',
      error: { code: ErrorCodes.InvalidRequest, message: 'invalid request' },
    });
  });
});
