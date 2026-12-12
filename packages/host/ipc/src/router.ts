import {
  ErrorCodes,
  fail,
  ok,
  parseRequest,
  type RpcRequest,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';

export interface RpcContext {
  id: string;
  /** 宿主向主进程回推消息（如 rpc:progress） */
  send: (message: unknown) => void;
}

export type RpcHandler = (
  params: unknown,
  context: RpcContext,
) => unknown | Promise<unknown>;

export type Router = Map<string, RpcHandler>;

export function createRouter(
  handlers: Record<string, RpcHandler>,
): Router {
  return new Map(Object.entries(handlers));
}

function requestId(input: unknown): string {
  if (
    typeof input === 'object' &&
    input !== null &&
    'id' in input &&
    typeof (input as { id?: unknown }).id === 'string'
  ) {
    return (input as { id: string }).id;
  }
  return 'unknown';
}

export async function handleRequest(
  router: Router,
  input: unknown,
  options?: { send: (message: unknown) => void },
): Promise<RpcResponse> {
  let request: RpcRequest;

  try {
    request = parseRequest(input);
  } catch {
    return fail(
      requestId(input),
      ErrorCodes.InvalidRequest,
      'invalid request',
    );
  }

  const handler = router.get(request.method);
  if (!handler) {
    return fail(
      request.id,
      ErrorCodes.MethodNotFound,
      `unknown method: ${request.method}`,
    );
  }

  const context: RpcContext = {
    id: request.id,
    send: options?.send ?? (() => {}),
  };
  try {
    return ok(request.id, await handler(request.params, context));
  } catch (error) {
    return fail(
      request.id,
      ErrorCodes.Internal,
      error instanceof Error ? error.message : String(error),
    );
  }
}
