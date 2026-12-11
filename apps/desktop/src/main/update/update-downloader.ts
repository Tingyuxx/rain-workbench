import { statSync } from 'node:fs';
import path from 'node:path';
import type {
  DownloadDescriptor,
  UpdateDownloaderHandlers,
  UpdateDownloaderLike,
} from './update-types';
import {
  HttpUpdateDownloader,
  type HttpDownloaderOptions,
  type HttpRequestFactory,
} from './update-http-downloader';
import { SegmentedHttpDownloader } from './update-http-segments';

function hasPartialFile(cacheDir: string, fileName: string): boolean {
  try {
    return statSync(path.join(cacheDir, `${fileName}.part`)).size > 0;
  } catch {
    return false;
  }
}

/** 按设置选择单连接或分段下载；已有单连接断点时继续单连接，避免丢进度。 */
export class AdaptiveUpdateDownloader implements UpdateDownloaderLike {
  private readonly single: HttpUpdateDownloader;
  private readonly segmented: SegmentedHttpDownloader;
  private active: UpdateDownloaderLike;

  constructor(
    private readonly cacheDir: string,
    createRequest: HttpRequestFactory,
    now: () => number = Date.now,
    options: HttpDownloaderOptions = {},
  ) {
    this.single = new HttpUpdateDownloader(cacheDir, createRequest, now, options);
    this.segmented = new SegmentedHttpDownloader(
      cacheDir,
      createRequest,
      now,
      options,
    );
    this.active = this.single;
  }

  start(
    descriptor: DownloadDescriptor,
    handlers: UpdateDownloaderHandlers,
    options?: { segments?: number },
  ): void {
    const segments = options?.segments ?? 1;
    const useSegments =
      segments > 1 &&
      (descriptor.size ?? 0) > 0 &&
      !hasPartialFile(this.cacheDir, descriptor.fileName);
    this.active = useSegments ? this.segmented : this.single;
    this.active.start(descriptor, handlers, options);
  }

  pause(): void {
    this.active.pause();
  }

  cancel(): void {
    this.active.cancel();
  }
}
