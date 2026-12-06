import { describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  fail,
  ok,
  parseRequest,
} from '@workbench/shared/protocol/envelope';

describe('RPC envelope', () => {
  it('parses a valid request', () => {
    expect(parseRequest({ id: '1', method: 'app.ping' })).toEqual({
      id: '1',
      method: 'app.ping',
    });
  });

  it('rejects a request without id', () => {
    expect(() => parseRequest({ method: 'app.ping' })).toThrow();
  });

  it('builds a success response', () => {
    expect(ok('1', { pong: true })).toEqual({
      id: '1',
      result: { pong: true },
    });
  });

  it('builds an error response without undefined data', () => {
    expect(fail('1', ErrorCodes.MethodNotFound, 'unknown method')).toEqual({
      id: '1',
      error: { code: -32601, message: 'unknown method' },
    });
  });
});
