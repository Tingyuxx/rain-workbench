import { errorMessage, readFile } from './media-utils';
import { invoke } from './rpc';
import { createThumbnail } from './thumbnails';
import type { MediaKind } from './types';

export interface ImportOutcome {
  imported: number;
  failures: string[];
  rejected: boolean;
}

export async function importMediaFiles(
  files: File[],
  kind: MediaKind,
  onProgress: (fileName: string) => void,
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
    onProgress(file.name);
    try {
      const data = await readFile(file);
      const thumbnail = await createThumbnail(
        file,
        kind,
        kind === 'image' ? data : undefined,
      );
      await invoke('media.import', {
        kind,
        name: file.name,
        mime: file.type || (kind === 'video' ? 'video/mp4' : 'image/png'),
        data,
        thumb: thumbnail.thumb,
        duration: thumbnail.duration,
      });
      imported += 1;
    } catch (importError) {
      failures.push(`${file.name}：${errorMessage(importError)}`);
    }
  }
  return { imported, failures, rejected: false };
}
