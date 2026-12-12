import type {
  BackupModuleId,
  BackupProgress,
} from '@workbench/shared/backup/backup';
import { BackupModuleTracker } from './backup-modules';

export interface ProgressSource {
  relative: string;
  size: number;
}

/** 汇总整体与模块进度，并负责节流上报。 */
export class BackupProgressReporter {
  private readonly modules = new BackupModuleTracker();
  private readonly filesTotal: number;
  private bytesTotal: number;
  private filesDone = 0;
  private bytesDone = 0;
  private lastEmit = 0;
  private currentModule: BackupModuleId | undefined;

  constructor(
    sources: ProgressSource[],
    databases: ProgressSource[],
    private readonly onProgress?: (progress: BackupProgress) => void,
  ) {
    this.filesTotal = sources.length + databases.length;
    this.bytesTotal =
      sources.reduce((sum, item) => sum + item.size, 0) +
      databases.reduce((sum, item) => sum + item.size, 0);
    for (const source of sources) {
      this.modules.addTotal(source.relative, source.size);
    }
    for (const database of databases) {
      this.modules.addTotal(database.relative, database.size);
    }
  }

  emit(
    phase: BackupProgress['phase'],
    currentPath?: string,
    force = false,
  ): void {
    if (!this.onProgress) return;
    const now = Date.now();
    if (
      !force &&
      phase === 'copy' &&
      now - this.lastEmit < 200 &&
      this.filesDone % 50 !== 0
    ) {
      return;
    }
    this.lastEmit = now;
    this.onProgress({
      phase,
      filesDone: this.filesDone,
      filesTotal: this.filesTotal,
      bytesDone: this.bytesDone,
      bytesTotal: this.bytesTotal,
      currentPath,
      currentModule: this.currentModule,
      modules: this.modules.snapshot(),
    });
  }

  fileDone(relative: string, size: number): void {
    this.filesDone += 1;
    this.bytesDone += size;
    this.currentModule = this.modules.addDone(relative, size);
    this.emit('copy', relative);
  }

  /** 数据库快照完成；快照大小与源库不同时同步校正总字节。 */
  databaseDone(
    relative: string,
    sourceSize: number,
    snapshotSize: number,
  ): void {
    const delta = snapshotSize - sourceSize;
    this.filesDone += 1;
    this.bytesDone += snapshotSize;
    if (delta !== 0) {
      this.bytesTotal += delta;
      this.modules.adjustTotal(relative, delta);
    }
    this.currentModule = this.modules.addDone(relative, snapshotSize);
    this.emit('db', relative, true);
  }

  finalize(): void {
    this.emit('finalize', undefined, true);
  }
}
