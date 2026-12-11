interface WatchdogOptions {
  stallMs: number;
  now: () => number;
  isActive: () => boolean;
  onStall: () => void;
}

/** 下载进度看门狗：超时未收到进度时回调一次。 */
export class DownloadWatchdog {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;

  constructor(private readonly options: WatchdogOptions) {}

  start(): void {
    this.stop();
    this.last = this.options.now();
    const interval = Math.max(10, Math.min(5_000, this.options.stallMs));
    this.timer = setInterval(() => {
      if (!this.options.isActive()) {
        this.stop();
        return;
      }
      if (this.options.now() - this.last > this.options.stallMs) {
        this.stop();
        this.options.onStall();
      }
    }, interval);
  }

  touch(): void {
    this.last = this.options.now();
    if (!this.timer) this.start();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
