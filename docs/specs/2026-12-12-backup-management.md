# 备份管理：历史操作 / 速度与日志 / 变更预览 / 按模块恢复

- 日期：2026-12-12
- 状态：已实现（2026-12-12）
- 前置：`docs/specs/2026-12-12-data-backup.md`、`docs/specs/2026-12-12-backup-operations.md`

## 一、目标

1. **历史完整浏览与单份操作**：取消 6 条上限；每份可打开所在文件夹；二次确认后删除（进隔离区，7 天后物理删除）。
2. **速度与剩余时间**：备份进度显示复制速度与预计剩余时间。
3. **运行日志与占用**：记录最近 20 次备份结果；设置页显示备份份数、逻辑大小、累计硬链接节省与隔离区条目数。
4. **备份前变更预览**：独立「预览变更」入口，展示本次新增/修改/复用文件数与大小，确认后再开始。
5. **按模块选择性恢复**：从某份备份只恢复笔记/媒体/财务/打卡/导航/AI 中选中的模块；插件配置与根文件仅在完整恢复时处理。

**本期不做**：单文件级恢复、加密备份、第二副本导出、恢复差异逐文件预览。

## 二、契约变化

### 2.1 新增共享类型（`packages/shared/src/backup/backup.ts`）

```ts
export const RESTORABLE_BACKUP_MODULES: BackupModuleId[] = [
  'notes', 'media', 'finance', 'habits', 'navigation', 'ai',
];

export interface BackupPreviewStats {
  filesTotal: number;
  newFiles: number;
  changedFiles: number;
  reusedFiles: number;
  copyBytes: number;
  reusedBytes: number;
  dbCount: number;
  dbBytes: number;
  bytesTotal: number;
}

export interface BackupRun {
  kind: BackupKind;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  durationMs: number;
  totalBytes: number;
  copiedBytes?: number;
  copiedFiles?: number;
  linkedBytes?: number;
  linkedFiles?: number;
  evicted?: number;
  quarantined?: number;
}

export interface BackupStorageStats {
  backupCount: number;
  logicalBytes: number;
  linkedBytes: number;
  trashCount: number;
}
```

- `BackupView` 增加 `runs: BackupRun[]`、`storage: BackupStorageStats`。
- `BackupSummary` 增加 `modules?: BackupModuleId[]`（该备份中可选择性恢复的模块）。
- `RestoreMarker` 增加 `modules?: BackupModuleId[]`；缺省表示完整恢复，兼容旧标记。

### 2.2 宿主新 RPC

| 方法 | 参数 | 返回 |
|---|---|---|
| `backup.preview` | `{ targetDir, mediaMode }` | `BackupPreviewStats` |
| `backup.delete` | `{ targetDir, path }` | `{ ok: true }`（移入隔离区） |

两个方法都校验目标路径必须位于 `targetDir` 内且目录名以 `workbench-` 开头。

### 2.3 主进程 IPC / preload

新增 `workbench:backup:preview`、`workbench:backup:delete`、`workbench:backup:open-backup-folder`；`restore` 参数增加可选 `modules: BackupModuleId[]`。

## 三、设计

### 3.1 历史与单份操作

- `BackupHistoryList` 移除 `slice(0, 6)`，列表容器限制最大高度并内部滚动。
- 每行新增「打开文件夹」与「删除」：
  - 打开：主进程校验路径后 `shell.openPath`。
  - 删除：行内二次确认；调用宿主 `backup.delete` 移入 `.workbench-trash`（复用隔离逻辑，`utimes` 记为当前时间）。
  - 删除的是 `status.lastPath` 时，确认区提示「这是最近一次成功备份，删除后健康状态会回退到更早的备份」。
- 删除成功后主进程按剩余备份重算 `lastSuccessAt/lastSize/lastPath`；无剩余备份则置空。
- 历史行展示来源版本与格式兼容状态维持现状。

### 3.2 速度与剩余时间

- 纯前端计算：`useRef` 保存上次采样 `{bytesDone, at}`，瞬时速度 = Δbytes/Δt，平滑为 `0.7*上次 + 0.3*瞬时`；剩余时间 = `(bytesTotal-bytesDone)/速度`。
- 仅在复制/数据库阶段且速度 > 0 时显示；不足 1 分钟显示秒，否则显示「X 分 Y 秒」。
- 不修改进度契约。

### 3.3 运行日志与占用

- `BackupSettingsStore` 新增 `runs.json`（`<profile>/data/backup/runs.json`），读取失败回退空数组，写入串行原子替换，最多保留 20 条。
- `create` 记录开始时间，在成功、失败、取消路径各追加一条；成功条目带 copied/linked/evicted/quarantined 统计。
- `getView` 读取 runs；同时计算 `storage`：备份份数与 `totalBytes/linkedBytes` 来自 manifest 列表，`trashCount` 来自 `.workbench-trash` 目录项数（读取失败按 0）。
- UI 在健康区下方显示占用摘要；新增 `BackupRunLog` 折叠区，展示最近 5 次（时间、手动/自动、结果、耗时、复制/复用字节、错误摘要）。

### 3.4 变更预览

- 从 `backup-create.ts` 抽出扫描逻辑到 `backup-plan.ts`：
  - `scanBackupPlan(profileDir, targetDir, mediaMode)` 返回 `sources`、上一份备份 `prev`、`databases`（含大小）与统计。
  - 统计口径：同路径且 `size+mtimeMs` 与上一份一致 → 复用；同路径但不一致 → 修改；无同路径 → 新增。
  - `copyBytes` 为需实际复制字节（不含可复用），`reusedBytes` 为可硬链接复用字节。
- `createBackup` 改用同一扫描函数，保证预览与真实备份口径一致。
- UI：「预览变更」按钮 → 加载统计面板（新增/修改/复用文件数、需复制大小、数据库数量），面板内「开始备份」；直接「立即备份」路径保持不变。
- 预览为只读扫描，不创建临时目录、不做空间预检。

### 3.5 按模块选择性恢复

- 可恢复模块固定为 `RESTORABLE_BACKUP_MODULES` 六个；插件配置（`plugins`）与根文件/共享库（`other`）只在完整恢复中处理。
- `planSelectiveRestore(backupDir, profileDir, manifest, stamp, modules)`：
  - 复用 `planRestore` 生成完整计划，再按 `moduleForPath` 过滤文件与数据库条目；
  - 计算受影响模块根目录（`data/notes-store` 等），无条目的模块忽略；
  - 返回 `SelectiveRestorePlan`（包含过滤后的 files/databases、modules、roots）。
- `applySelectiveRestore(profileDir, plan)`：
  1. 清理旧安全副本，创建 `data.restore-backup-<stamp>`；
  2. 把当前存在的受影响模块根目录 `rename` 进安全副本（未选中模块完全不动）；
  3. 严格写回选中的文件与数据库；
  4. 媒体模块且备份为 `no-videos/data-only` 时，从安全副本回填未备份的视频/媒体；
  5. 媒体模块恢复后删除对账标记；
  6. 任一步失败：删除新写入的模块根目录，把安全副本中的原目录 `rename` 回来。
- `RestoreMarker` 写入 `modules`；`restoreOnStartup` 有 `modules` 走选择性计划与回滚，否则走现有完整恢复。
- UI 恢复行提供两种模式：
  - 「完整恢复」：现有行为，含插件配置与根文件；
  - 「仅恢复部分模块」：勾选该备份中存在的可恢复模块（默认全选），确认按钮文案「恢复所选模块并重启」。
- 提示：部分恢复不会改动插件配置与根文件；媒体模块会整体替换媒体库。

## 四、文件与规模

新增：
- `apps/desktop-host/src/backup-plan.ts`（扫描与预览统计）
- `apps/desktop-host/src/backup-delete.ts`（删除校验与隔离）
- `apps/web/src/components/BackupRunLog.tsx`（运行记录）
- `apps/web/src/components/BackupRestorePanel.tsx`（完整/部分恢复选择，从历史行拆出）
- `tests/host/backup-plan.test.ts`、`tests/host/backup-delete.test.ts`
- `tests/e2e/backup-manage.spec.ts`

修改：
- shared：`backup.ts` 新类型与常量
- host：`backup-create.ts` 改用 `backup-plan`；`backup-cleanup.ts` 导出隔离函数；`index.ts` 注册两条路由
- main：`backup-service.ts`（runs/storage/delete/preview/恢复模块）、`backup-settings.ts`（runs 持久化）、`backup-restore.ts`（选择性计划与应用）、`backup-restore-prep.ts`、`backup-ipc.ts`、`preload/index.ts`
- web：`BackupHistoryList.tsx`、`BackupCard.tsx`、`lib/backup.ts`、`env.d.ts`
- `CHANGELOG.md`、`docs/handoff.md`

所有代码文件保持 ≤400 行；`backup-service.ts` 接近上限，新增逻辑优先拆到新模块。

## 五、测试 seam

| 测试 | 能抓 | 漏 |
|---|---|---|
| `tests/host/backup-plan.test.ts`：新增/修改/复用统计与 create 共用口径 | 预览数字与实际复制不一致 | 超大目录性能 |
| `tests/host/backup-delete.test.ts`：路径校验、移入隔离区、拒绝外部路径 | 误删/越界删除 | 文件被占用 |
| `tests/host/backup-restore.test.ts` 扩展：选择性计划过滤、应用后未选模块保持、失败回滚、媒体回填 | 部分恢复覆盖未选数据 | 真实断电 |
| `tests/main/backup-settings.test.ts` 扩展：runs 上限与并发写入 | 日志丢失/覆盖 | 跨进程 |
| E2E `backup-manage.spec.ts`：预览面板、删除一份备份、部分恢复笔记且保留其他数据 | 主进程↔UI 接线 | 长期运行 |

验证：每个提交 `pnpm check`；UI/接线提交跑 `pnpm build && node node_modules/@playwright/test/cli.js test tests/e2e/backup-manage.spec.ts`；收尾 `pnpm gate`。

## 六、实施顺序

1. 契约 + 宿主扫描抽离 + 预览 RPC + UI 预览面板。
2. 宿主删除 + 历史完整列表/打开/删除 + 删除后状态重算。
3. 运行日志 + 占用统计 + 速度/剩余时间 UI。
4. 选择性恢复（计划/应用/标记/IPC/UI）+ 测试 + E2E。
5. 文档、CHANGELOG、门禁。

## 七、回滚与兼容

- `runs.json` 为新增文件，旧版本忽略；删除后可重建为空。
- `RestoreMarker.modules` 为新增可选字段，旧标记按完整恢复处理；降级后旧版本忽略该字段。
- `backup.preview/delete` 为纯增量 RPC；旧 UI 不调用。
- 选择性恢复只影响选中的模块根目录，未选模块与根文件不动；失败回滚覆盖已写模块。
