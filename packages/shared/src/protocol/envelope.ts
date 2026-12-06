import { z } from 'zod';

export const ErrorCodes = {
  Parse: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  Internal: -32603,
} as const;

export const requestSchema = z.object({
  id: z.string().min(1),
  method: z.string().min(1),
  params: z.unknown().optional(),
});

export type RpcRequest = z.infer<typeof requestSchema>;

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export type RpcResponse =
  | { id: string; result: unknown }
  | { id: string; error: RpcError };

export function parseRequest(input: unknown): RpcRequest {
  return requestSchema.parse(input);
}

export function ok(id: string, result: unknown): RpcResponse {
  return { id, result };
}

export function fail(
  id: string,
  code: number,
  message: string,
  data?: unknown,
): RpcResponse {
  return {
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}
