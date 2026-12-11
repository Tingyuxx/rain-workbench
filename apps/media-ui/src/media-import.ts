import { errorMessage } from './media-utils';
import { invoke } from './rpc';
import { createThumbnail } from './thumbnails';
import type { MediaKind } from './types';

export interface ImportOutcome {
  imported: number;
  failures: string[];
  rejected: boolean;
}

// 分片大小需小于宿主上限（4MB），2MB 单片对内存和 IPC 都更友好
const CHUNK_BYTES = 2 * 1024 * 1024;
const STRING_STEP = 0x8000;

async function* readChunks(file: File): AsyncGenerator<Uint8Array> {
  const reader = file.stream().getReader();
  let buffer = new Uint8Array(CHUNK_BYTES);
  let filled = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let offset = 0;
      while (offset < value.length) {
        const take = Math.min(CHUNK_BYTES - filled, value.length - offset);
        buffer.set(value.subarray(offset, offset + take), filled);
        filled += take;
        offset += take;
        if (filled === CHUNK_BYTES) {
          yield buffer;
          buffer = new Uint8Array(CHUNK_BYTES);
          filled = 0;
        }
      }
    }
    if (filled > 0) yield buffer.slice(0, filled);
  } finally {
    reader.releaseLock();
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += STRING_STEP) {
    binary += String.fromCharCode(
      ...bytes.subarray(index, index + STRING_STEP),
    );
  }
  return btoa(binary);
}

export async function importMediaFiles(
  files: File[],
  kind: MediaKind,
  onProgress: (fileName: string, percent: number) => void,
): Promise<ImportOutcome> {
  const mediaFiles = files.filter(
    (file) => !file.type || file.type.startsWith(`${kind}/`),
  );
  if (mediaFiles.length === 0) {
    return { imported: 0, failures: [], rejected: true };
  }

  let imported = 0;
  const failures: string[] = [];
  for (const file of mediaFiles) {
    onProgress(file.name, 0);
    let uploadId: string | null = null;
    try {
      const mime =
        file.type || (kind === 'video' ? 'video/mp4' : 'image/png');
      const started = await invoke<{ uploadId: string }>(
        'media.importBegin',
        { kind, name: file.name, mime },
      );
      uploadId = started.uploadId;

      let sent = 0;
      for await (const chunk of readChunks(file)) {
        await invoke('media.importChunk', {
          uploadId,
          data: toBase64(chunk),
        });
        sent += chunk.length;
        onProgress(
          file.name,
          file.size > 0
            ? Math.min(99, Math.round((sent / file.size) * 100))
            : 0,
        );
      }

      const thumbnail = await createThumbnail(file, kind);
      await invoke('media.importFinish', {
        uploadId,
        thumb: thumbnail.thumb,
        duration: thumbnail.duration,
      });
      uploadId = null;
      imported += 1;
      onProgress(file.name, 100);
    } catch (importError) {
      // 中途失败立刻清理服务端临时文件
      if (uploadId) {
        await invoke('media.importAbort', { uploadId }).catch(() => {});
      }
      failures.push(`${file.name}：${errorMessage(importError)}`);
    }
  }
  return { imported, failures, rejected: false };
}
