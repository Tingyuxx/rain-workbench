# 数据备份 · 恢复差异预览（方案）

- 日期：2026-12-13
- 分级：L2
- 状态：待用户确认

## 一、目标

在恢复确认前，展示「该备份 vs 当前工作台数据」的文件级差异，让用户在覆盖前看清将**新增 / 修改 / 删除**哪些文件，避免误覆盖。

已定取舍（用户确认）：

1. 展示粒度：**文件清单**（不展开内容 diff）。
2. 变化判定：**折中**——大小不同即判修改；大小相同再算 SHA-256；大媒体按大小快速判定。
3. 覆盖范围：**跟随恢复范围**——完整恢复预览整库，部分恢复只预览所选模块。

## 二、不做什么

- 不做文本行级 diff、媒体预览、数据库逐行对比。
- 不改变现有恢复执行流程（仍为「预检写标记 → 重启后套用」），只在确认前加一层只读预览。
- 不做加密、整包导出、第二副本（后续批次）。

## 三、判定规则

对恢复范围内的每个备份条目（manifest 的 `files[]` + `databases[]`）：

| 当前磁盘状态 | 结论 |
|---|---|
| 文件不存在 | `added`（恢复会新增） |
| 存在且大小不同 | `modified` |
| 存在且大小相同，文件属媒体路径且 ≥ 8 MiB | 视为 `unchanged`（只比大小，避免大文件全量哈希） |
| 存在且大小相同，其它文件 | 算 SHA-256 与 manifest 比较：不同 `modified`，相同 `unchanged` |
| 哈希读取失败（权限等） | 保守记为 `modified`，并计入告警计数 |

**数据库说明**：备份存的是 `VACUUM INTO` 压缩快照，与当前活动 `.db` 的页布局/大小通常不同，因此数据库条目多数会显示为 `modified`；这是文件级替换的事实，UI 用「数据库」标记并附说明，避免误解为数据一定改过。

**删除判定**：扫描当前 profile，找出属于恢复范围、但不在备份清单里的文件 → `deleted`（完整恢复会清除）。

- 扫描必须复用备份时的跳过规则 `makeSkipFilter(mediaMode)`（排除运行时/缓存 + 媒体三态），否则会把「本来就没备份的视频」误报为删除。
- 额外排除：`data.restore-backup-*` 安全副本、`.restore-pending.json`、`.tmp` 临时文件。
- 完整恢复：walk 整个 profile；部分恢复：只 walk 所选模块的根目录（`moduleRoot`），不读无关大目录。

## 四、接口与分层

新增只读预览通路，与现有 `backup:restore` 并行：

1. **shared 排除规则迁移**（可复用，消除主进程重复）
   - 新建 `packages/shared/src/backup/exclude.ts`，迁入 `toPosix / isDatabaseFile / isMediaPath / isVideoPath / isExcludedPath / EXCLUDED_PATTERNS` 与 `makeSkipFilter`（原在 `backup-plan.ts`）。
   - 更新 `apps/desktop-host/src/{backup-create,backup-db,backup-plan}.ts` 的 import；删除 `apps/desktop-host/src/backup-exclude.ts`；同步 `tests/host/backup-exclude.test.ts` 的 import。
2. **shared 类型**：在 `packages/shared/src/backup/backup.ts` 增加
   `RestoreDiffStatus`、`RestoreDiffEntry`、`RestoreDiffSummary`（见第六节）。
3. **主进程计算**：新增 `apps/desktop/src/main/backup/backup-restore-diff.ts`
   `computeRestoreDiff({ profileDir, backupDir, modules? }): Promise<RestoreDiffSummary>`。
   - 复用 `planRestore` / `planSelectiveRestore` 得到条目、`mediaMode` 与模块根。
   - 复用/导出 `backup-restore.ts` 的 `sha256File`；本地实现轻量递归 walk（不跟随符号链接）。
4. **服务**：`backup-service.ts` 增加 `previewRestore(backupDir, modules?)`。
5. **IPC**：`backup-ipc.ts` 增加 `workbench:backup:restore-diff`，参数校验与 `workbench:backup:restore` 一致（抽一个小的模块参数解析函数复用）。
6. **preload**：`window.workbench.backup.previewRestore(backupPath, modules?)`。
7. **UI**：
   - `apps/web/src/lib/backup.ts`：状态/模块标签、字节格式化复用现有 `formatBytes`。
   - 新增 `apps/web/src/components/BackupRestoreDiff.tsx`：摘要行 + 可滚动文件清单（仅列变化项；`max-height` + `overflow-y` 适配小屏）。
   - `BackupRestorePanel.tsx` 在展示时拉取预览，切换「完整/部分」与勾选模块时刷新（防抖），显示加载/失败态；`BackupRestorePanel` 保持精简，逻辑放新组件。

## 五、交互

- 摘要：`将新增 A、修改 B、删除 C 个文件（合计约 X）`；`unchanged` 只给数量。
- 清单每行：`[新增/修改/删除] 模块名 · 相对路径 · 大小`（修改显示 `旧→新`）。
- 超过上限（2000 项）时只展示前 2000，并提示「仅显示前 2000 项」。
- 预览失败不阻止恢复，但明确提示「无法生成差异预览」。

## 六、类型草案

```ts
export type RestoreDiffStatus = 'added' | 'modified' | 'deleted';
export interface RestoreDiffEntry {
  relative: string;
  module: BackupModuleId;
  status: RestoreDiffStatus;
  backupSize?: number;
  currentSize?: number;
  /** 数据库按整库快照替换，内容比对参考价值较低 */
  database?: boolean;
}
export interface RestoreDiffSummary {
  added: number;
  modified: number;
  deleted: number;
  unchanged: number;
  addedBytes: number;
  modifiedBytes: number;
  deletedBytes: number;
  truncated: boolean;
  /** 读取失败而保守处理（计入 modified 或无法扫描）的数量 */
  unverified: number;
  entries: RestoreDiffEntry[];
}
```

## 七、测试 seam

- **`tests/main/backup-restore-diff.test.ts`（新增）**
  - 新增 / 大小变化 / 同大小哈希变化 / 未变化 / 删除 五类齐全。
  - 部分恢复：只统计所选模块，未选模块的文件不进入结果。
  - 媒体范围：`no-videos` 备份下，当前未备份视频不计删除；`data-only` 同理。
  - 大媒体同大小按大小判为未变（可注入阈值）。
  - 排除项（缓存、`.tmp`、`data.restore-backup-*`）不计入差异。
  - 数据库参与新增 / 修改 / 删除，且条目标注 `database=true`。
  - 目标不可读（如被目录占用）保守记为 `modified` 并计入 `unverified`。
  - 被新请求取代时抛 `RestoreDiffCancelledError` 中止。
  - 上限截断：超过 2000 项时 `truncated=true`。
- **`tests/host/backup-exclude.test.ts`（改 import）**：迁移后仍通过。
- **`tests/e2e/backup-restore.spec.ts`（扩展）**：打开某备份的恢复面板，断言出现差异摘要 `data-testid="backup-restore-diff"`；不改真实恢复断言。

每个 seam 抓什么：判定正确性、范围过滤、排除一致性；漏掉什么：真实大文件哈希性能（靠大媒体按大小规避）、跨盘权限异常（按保守记 modified）。

## 八、风险与对策

| 风险 | 对策 |
|---|---|
| 预览时哈希大量同大小文件变慢 | 媒体大文件按大小；UI 显示「正在比对…」；仅变化项返回 |
| 删除判定与备份排除不一致 | 统一走 shared `makeSkipFilter(mediaMode)`，用测试锁定 |
| 迁移 exclude 影响宿主构建 | 改 import 后跑 `pnpm typecheck:host` + host 单测 |
| 清单过长撑爆弹窗 | 2000 项上限 + 容器滚动 |

## 九、验证命令

```sh
pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run
pnpm build && node node_modules/@playwright/test/cli.js test backup-restore
```

发版前再跑 `pnpm gate` 全量。

## 十、实施顺序

1. 迁移 shared exclude（含 host import 与测试）。
2. shared 类型 + 主进程 diff 计算 + 单测。
3. service / IPC / preload 通路。
4. UI 组件与面板接入。
5. 扩展 E2E，跑门禁。
