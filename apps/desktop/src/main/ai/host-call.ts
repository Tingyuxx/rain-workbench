import type { RpcResponse } from '@workbench/shared/protocol/envelope';

export type CallHost = (
  method: string,
  params?: unknown,
) => Promise<RpcResponse>;

/** 调用宿主并解包结果；宿主返回 error 时抛出消息。 */
export async function callHostResult<T>(
  callHost: CallHost,
  method: string,
  params?: unknown,
): Promise<T> {
  const response = await callHost(method, params);
  if ('error' in response && response.error) {
    throw new Error(response.error.message);
  }
  return (response as { id: string; result: T }).result;
}
