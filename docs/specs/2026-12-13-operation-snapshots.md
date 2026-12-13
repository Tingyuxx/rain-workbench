# 备份 · 操作前自动快照（方案）

- 日期：2026-12-13
- 分级：L2
- 状态：待用户确认

## 一、目标

在不可逆操作执行前，自动对**受影响的单个功能模块**做一次快照；快照失败则**阻止操作并提示**。提供独立的「操作快照」区，可查看、恢复、删除，并自动清理旧快照。

已确认取舍：

1. 首批触发：财务 CSV 导入、导入批次撤销；笔记单条删除、模板覆盖/删除。
2. 快照范围：仅受影响模块（finance / notes）。
3. 失败处理：快照失败则中止操作，错误可见。
4. 存放与入口：`profile/data/backup/operations/` 独立区，自动清理。
5. 笔记「批量删除」当前不存在，本期不新增批量删除；「历史恢复」不纳入（已有笔记级强制快照）。

## 二、不做什么

- 不做媒体批量删除、导航导入、打卡导入等触发（后续可扩展）。
- 不新增笔记批量删除功能。
- 不改现有整库备份/恢复语义；操作快照是独立目录与独立列表。
- 不做操作快照的异地/换机迁移（它在 `data/backup` 下，不随整库备份走）。

## 三、快照格式（复用备份布局）

```
profile/data/backup/operations/
  op-20261213-120102-4f2a/
    manifest.json
    profile/data/finance-store/...      # 受影响模块的文件（profile 相对路径）
    db/data/finance-store/finance.db    # 模块内数据库的 VACUUM 快照
```

`manifest.json` 沿用备份格式（`format:1`、`files[]`、`databases[]`、`mediaMode`），额外记录：

```ts
operation: {
  trigger: string;   // 'finance.importCsv' | 'finance.undoImport' | 'notes.delete' | 'notes.templates.save' | 'notes.templates.delete'
  label: string;     // '财务导入' | '撤销导入' | '删除笔记' | '覆盖模板' | '删除模板'
  modules: BackupModuleId[];
}
```

这样可直接复用 `planRestore` / `planSelectiveRestore` 与现有恢复执行链路。

## 四、触发与阻断

| 操作 | 插件位置 | 时机 |
|---|---|---|
| `finance.importCsv` | `finance-plugin.ts` | `dryRun` 直接返回；`rows.length>0` 时、调用 `store.importBatch` 之前 |
| `finance.undoImport` | `finance-plugin.ts` | 调用 `store.undoImport` 之前 |
| `notes.delete` | `notes-plugin.ts` | `store.delete` 之前 |
| `notes.templates`（save 且带 id） | `notes-plugin.ts` | 覆盖模板前 |
| `notes.templates`（delete） | `notes-plugin.ts` | 删除模板前 |

快照同步 `await`；抛错即中止后续修改，RPC 返回错误给 UI。

## 五、实现分层

1. **宿主快照核心**：新增 `apps/desktop-host/src/op-snapshot.ts`
   - `createOperationSnapshot({ profileDir, modules, trigger, label })`：模块级扫描（`walkFiles` + `makeSkipFilter('all')` + `moduleForPath` 过滤；`findDbFiles` 过滤模块；`snapshotDatabase` 做一致性快照），写临时目录后原子改名。
   - 模块级串行队列，避免并发快照与清理竞争。
   - 创建后清理：保留最近 20 份（按目录名时间排序）。
   - `listOperationSnapshots(profileDir)`、`deleteOperationSnapshot(profileDir, dir)`。
2. **插件注入**：`apps/desktop-host/src/index.ts` 在 `kernel.load` 配置里补 `profileDir`；`finance-plugin.ts` / `notes-plugin.ts` 读取并在危险操作前调用快照（无 `profileDir` 时跳过，保证单测可独立构造）。
3. **主进程服务**：`backup-service.ts` 增加
   - `listOperations()`、`restoreOperation(dir)`、`deleteOperation(dir)`、`openOperationFolder(dir)`。
   - `restoreOperation` 只允许 `operations/` 内的目录；读取 manifest 的 `operation.modules`（缺失则按条目推导），调用 `prepareRestorePlan(profileDir, dir, modules)` 后重启，避免误清其它模块。
4. **IPC / preload / env.d.ts**：新增
   - `workbench:backup:operations-list`
   - `workbench:backup:operations-restore`（校验路径 + 重启）
   - `workbench:backup:operations-delete`
   - `workbench:backup:operations-open-folder`
   - `window.workbench.backup.listOperations/restoreOperation/deleteOperation/openOperationFolder`
5. **UI**：新增 `apps/web/src/components/OperationSnapshots.tsx`，挂到 `BackupCard.tsx`（BackupCard 保持 <400 行）。
   - 列表：时间、触发标签、模块、大小、文件数；操作：恢复（二次确认，重启）、打开文件夹、删除（二次确认）。
   - E2E 友好：`backup-operation-<i>`、`backup-operation-restore-<i>`、`backup-operation-delete-<i>`、`backup-operations-empty`。

## 六、类型

```ts
export interface OperationSnapshotSummary {
  path: string;
  createdAt: string;
  trigger: string;
  label: string;
  modules: BackupModuleId[];
  totalBytes: number;
  fileCount: number;
  dbCount: number;
}
```

## 七、测试 seam

- **`tests/host/op-snapshot.test.ts`（新增）**
  - finance 模块：只复制 `data/finance-store`，数据库生成 VACUUM 快照，其它模块不入快照。
  - notes 模块：包含 `notes/`、`templates/`、`history/`。
  - 清理：超过 20 份时删最旧、保留最新。
  - 失败：目标不可写时抛错（用于「阻止操作」）。
  - 不留临时目录（原子改名）。
- **`tests/main/backup-operations.test.ts`（新增）**
  - list 读取操作快照摘要；路径越界（operations 外）拒绝恢复/删除。
  - restore 使用 `operation.modules` 生成选择性恢复计划（不触发整库覆盖）。
- **插件阻断测试**：`tests/host/finance-import-snapshot.test.ts` / 笔记侧用例，确认快照抛错时导入/删除不执行。
- **E2E**：扩展或新增一条——新建并删除一篇笔记后，设置页「操作快照」出现「删除笔记」条目；不执行真实恢复。

每个 seam 抓：模块边界、失败阻断、清理、路径安全；漏掉：超大笔记库的复制耗时（先按模块整体复制，后续可加硬链接增量）、真实硬盘写满（用小盘/权限测试近似）。

## 八、风险与对策

| 风险 | 对策 |
|---|---|
| 每次删除笔记都复制整个 notes 模块，库大时慢 | 首版接受；后续用上一份操作快照做硬链接增量 |
| finance.db 导入前 VACUUM 增加延迟 | 仅在真实导入（非 dryRun、有行）时触发 |
| 并发快照/清理竞争 | 宿主内串行队列 |
| 快照目录被误删/越界 | 所有 restore/delete 校验路径在 `operations/` 内 |
| 快照自身被整库备份递归包含 | `data/backup` 已在排除表，不会进入整库备份 |
| 单测中插件无 profileDir | 跳过快照，保持插件可独立测试；生产由宿主注入 |

## 九、验证命令

```sh
pnpm check
pnpm build && node node_modules/@playwright/test/cli.js test notes
```

发版前 `pnpm gate`。

## 九点五、审查加固（已实现）

- **通用恢复口加固**：`prepareRestorePlan` 检测到 manifest 带 `operation` 且未显式传 modules 时，自动采用快照自带模块走选择性恢复，杜绝把部分快照当整库备份覆盖。
- **空快照阻断**：模块内没有扫到任何文件或数据库时报错，避免“假成功”放过危险操作。
- **一致性**：文件大小/SHA 以副本为准，避免复制期间源文件变动导致快照校验失败；`prune` 顺带清理崩溃残留的 `.tmp-*`。
- **互斥**：操作快照的恢复与删除都经过与备份/校验互斥的 idle 预检。

## 十、实施顺序

1. `op-snapshot.ts` + 宿主单测（TDD）。
2. index.ts 注入 `profileDir`，财务/笔记插件接入 + 阻断测试。
3. main service + IPC/preload/env 通路 + 单测。
4. `OperationSnapshots.tsx` 接入 BackupCard。
5. E2E 与门禁。
