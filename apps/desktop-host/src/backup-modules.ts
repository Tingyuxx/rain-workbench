import type {
  BackupModuleId,
  BackupModuleProgress,
} from '@workbench/shared/backup/backup';
import {
  BACKUP_MODULE_ORDER,
  moduleForPath,
} from '@workbench/shared/backup/modules';

interface ModuleStat {
  filesTotal: number;
  bytesTotal: number;
  filesDone: number;
  bytesDone: number;
}

export class BackupModuleTracker {
  private readonly stats = new Map<BackupModuleId, ModuleStat>();

  private get(id: BackupModuleId): ModuleStat {
    let stat = this.stats.get(id);
    if (!stat) {
      stat = { filesTotal: 0, bytesTotal: 0, filesDone: 0, bytesDone: 0 };
      this.stats.set(id, stat);
    }
    return stat;
  }

  /** 扫描阶段登记待处理文件（含数据库源文件）。 */
  addTotal(relative: string, size: number): void {
    const stat = this.get(moduleForPath(relative));
    stat.filesTotal += 1;
    stat.bytesTotal += size;
  }

  /** 快照大小与源库不同时校正模块总字节，避免进度停在 99%。 */
  adjustTotal(relative: string, delta: number): void {
    const stat = this.get(moduleForPath(relative));
    stat.bytesTotal = Math.max(0, stat.bytesTotal + delta);
  }

  /** 复制/快照完成一个文件。 */
  addDone(relative: string, size: number): BackupModuleId {
    const id = moduleForPath(relative);
    const stat = this.get(id);
    stat.filesDone += 1;
    stat.bytesDone += size;
    return id;
  }

  /** 只返回有内容的模块，按固定顺序排列。 */
  snapshot(): BackupModuleProgress[] {
    const modules: BackupModuleProgress[] = [];
    for (const id of BACKUP_MODULE_ORDER) {
      const stat = this.stats.get(id);
      if (!stat || stat.filesTotal === 0) continue;
      modules.push({ id, ...stat });
    }
    return modules;
  }
}
