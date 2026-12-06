import {
  ErrorCodes,
  fail,
  ok,
  parseRequest,
  type RpcRequest,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';

export type RpcHandler = (params: unknown) => unknown | Promise<unknown>;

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

  try {
    return ok(request.id, await handler(request.params));
  } catch (error) {
    return fail(
      request.id,
      ErrorCodes.Internal,
      error instanceof Error ? error.message : String(error),
    );
  }
}
