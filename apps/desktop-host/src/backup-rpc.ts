import type { RpcContext } from '@workbench/ipc';
import { backupCreateSchema, createBackup } from './backup-create';

interface CancelToken {
  cancelled: boolean;
}

const tokens = new Map<string, CancelToken>();

/** 主进程发来 rpc:cancel 时置位对应请求的取消标记。 */
export function cancelBackupRequest(id: string): void {
  const token = tokens.get(id);
  if (token) token.cancelled = true;
}

/** 处理 backup.create：解析参数、回推进度、接受取消。 */
export async function runBackupCreate(
  params: unknown,
  context: RpcContext,
  profileDir: string,
): Promise<unknown> {
  const token: CancelToken = { cancelled: false };
  tokens.set(context.id, token);
  try {
    const input = backupCreateSchema.parse(params ?? {});
    return await createBackup(
      { ...input, profileDir },
      {
        onProgress: (progress) =>
          context.send({ type: 'rpc:progress', id: context.id, progress }),
        isCancelled: () => token.cancelled,
      },
    );
  } finally {
    tokens.delete(context.id);
  }
}
