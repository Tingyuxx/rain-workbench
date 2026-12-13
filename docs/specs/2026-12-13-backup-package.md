# 备份 · 整包导出 / 换机（方案）

- 日期：2026-12-13
- 分级：L2
- 状态：待用户确认

## 一、目标

把**一份已有备份**打成单个 `.zip` 包，便于换机或离线迁移；在新机器上导入 zip → 进入备份历史 → 用户手动确认恢复。包内是完整备份（含所选备份的媒体范围）。

已确认取舍：

1. 导出对象：从备份历史里选一份已有备份。
2. 格式：`.zip`（流式写入，允许新增轻量依赖）。
3. 媒体范围：跟随该备份自身范围（通常为全部媒体）。
4. 导入：解包校验后放入备份历史，再由用户手动恢复并重启。

## 二、不做什么

- 不做“新建备份并立即导出”（选已有备份即可）。
- 不做加密、压缩级别 UI、分卷、云上传。
- 导入不自动恢复；不覆盖当前数据。
- 不改现有备份/恢复/校验语义。

## 三、依赖

- `yazl`（流式 zip 写入，MIT）+ `yauzl`（流式 zip 读取，MIT），均支持 zip64。
- 开发期加 `@types/yazl`、`@types/yauzl`。
- 仅主进程使用；不进入渲染进程。

## 四、用户流程

**导出（旧机器）**
1. 设置页「数据备份」→ 备份历史某一行点「导出整包」。
2. 选择保存位置（默认 `听雨工作台备份-<createdAt>.zip`）。
3. 显示进度，可取消；完成后提示路径。

**导入（新机器）**
1. 设置页「数据备份」→ 点「导入整包」。
2. 选择 zip 文件。
3. 解包、校验 manifest 与文件大小，放入备份历史（命名 `workbench-<stamp>`）。
4. 用户在历史里点「恢复」，走现有恢复流程（重启生效）。

## 五、实现

### 1. 导出（主进程）

新增 `apps/desktop/src/main/backup/backup-package.ts`：

```ts
export async function exportBackupPackage(
  backupDir: string,
  destZip: string,
  hooks: { onProgress?; isCancelled? },
): Promise<{ files: number; bytes: number }>
```

- 递归列出 `backupDir` 下文件（不跟随符号链接），统计总数/总字节。
- `yazl` 写入临时文件 `<destZip>.tmp`，完成后改名；失败/取消清理临时文件。
- 压缩策略：`.json/.md/.txt/.csv/.yml/.yaml` 等文本 deflate；图片/视频/zip 等已压缩格式 store，省 CPU。
- 每处理一个文件回报进度，并检查取消。
- `backupDir` 先经 `resolveBackupFolder` 校验，必须是 targetDir 下的一级 `workbench-*` 备份。

### 2. 导入（主进程）

```ts
export async function importBackupPackage(
  zipPath: string,
  targetDir: string,
  hooks: { onProgress?; isCancelled? },
): Promise<{ dir: string }>
```

- 解压到 `targetDir/.workbench-import-<rand>`（与备份列表隔离）。
- **路径安全**：逐条目规范化，拒绝绝对路径、`..`、空段、盘符；只接受文件与目录；不创建符号链接。
- 解压后校验：`manifest.json` 存在、`format === 1`；manifest 中 `files[]`/`databases[]` 的每个路径都存在且大小一致。
- 用 manifest 的 `createdAt` 生成 `workbench-<stamp>`，经 `uniqueDir` 处理重名，改名落位。
- 任一步失败：删除临时目录并报错，绝不留下半成品。
- 成功后返回新的备份目录；服务层重新读取视图。

### 3. 进度与取消

- 新增事件 `workbench:backup:package-progress`，载荷：
  `{ kind: 'export' | 'import'; phase: 'scan' | 'zip' | 'extract' | 'verify'; filesDone; filesTotal; bytesDone; bytesTotal }`。
- 新增 `workbench:backup:package-cancel` 置位取消标记；导出删除临时 zip，导入删除临时目录。
- 与备份/校验/删除/恢复互斥（复用 `assertIdle`）。

### 4. 服务 / IPC / preload / env

`backup-service.ts`：
- `exportPackage(backupDir, destZip, hooks)`
- `importPackage(zipPath, hooks)` → 返回 `BackupView`
- `cancelPackage()`
- `subscribePackageProgress(listener)`

IPC：
- `workbench:backup:export-package`（`dialog.showSaveDialog`；E2E 走环境变量覆盖）
- `workbench:backup:import-package`（`dialog.showOpenDialog`；E2E 覆盖）
- `workbench:backup:package-cancel`

preload / `env.d.ts` 同步：`exportPackage(path, destPath?)`、`importPackage(zipPath?)`、`cancelPackage()`、`onPackageProgress()`。

E2E 覆盖：`WORKBENCH_E2E=1` 时，若设置 `WORKBENCH_PACKAGE_EXPORT_PATH` / `WORKBENCH_PACKAGE_IMPORT_PATH`，跳过系统对话框直接使用该路径。

### 5. UI

- `BackupHistoryList.tsx`：每行加「导出整包」按钮（`backup-export-<i>`），不兼容备份禁用；导出中禁用并显示状态。
- 新增 `BackupPackageTools.tsx`：挂到 `BackupCard`，含「导入整包」按钮（`backup-import`）、导入/导出进度条（`backup-package-progress`）与取消按钮（`backup-package-cancel`）。
- `BackupCard` 已 390 行，仅新增组件挂载与 import，保持 <400。

## 六、测试 seam

- **`tests/main/backup-package.test.ts`（新增）**
  - 往返：构造备份目录（manifest + 若干文件）→ 导出 zip → 删除源 → 导入新 targetDir → 目录名 `workbench-*`、文件内容与 manifest 一致。
  - 路径穿越：构造含 `../evil.txt` 的 zip → 导入拒绝，targetDir 外无文件，临时目录已清理。
  - 缺 manifest / format 不符 / 文件大小不符 → 拒绝并清理。
  - 取消：`isCancelled` 为真时导出不产出最终 zip、导入不落位。
- **`tests/e2e/backup-package.spec.ts`（新增）**
  - 创建备份 → 导出到环境变量指定路径 → 删除该备份 → 导入 → 历史重新出现 1 份；不执行真实恢复。
- 其余相关 E2E：`backup`（创建/列表）回归。

每个 seam 抓：往返正确、路径安全、损坏包拒绝、取消清理；漏掉：超大包真实耗时（压缩策略与流式设计规避）。

## 七、风险与对策

| 风险 | 对策 |
|---|---|
| zip slip / 绝对路径 | 逐条目校验规范化路径与段；仅写 targetDir 内临时目录 |
| 半成品导入污染备份列表 | 临时目录名不以 `workbench-` 开头；失败即删；成功才改名 |
| 大媒体包体积/耗时 | 流式读写、已压缩格式不 deflate、进度+取消 |
| zip64 / >4GB | yazl/yauzl 原生支持 zip64 |
| 新依赖进入渲染层 | 仅在主进程导入；主进程打包外置 node_modules |
| 导入包版本不兼容 | 校验 `manifest.format===1`；不兼容直接拒绝并提示 |

## 八、验证命令

```sh
pnpm check
pnpm build && node node_modules/@playwright/test/cli.js test backup-package backup
```

发版前 `pnpm gate`。

## 八点五、审查加固（已实现）

- **互斥补全**：备份创建 / 每日自动备份 / 预览都检查整包操作；整包 busy 在任何 await 之前同步占位，避免 TOCTOU。
- **取消/失败清理**：导入解压跟踪在途写流，失败或取消时先关闭再删临时目录；临时目录改用 `.workbench-tmp-import-*`，可被宿主 stale 清理回收。
- **渲染层不传路径**：导出目标与导入源一律由系统对话框决定；仅 `WORKBENCH_E2E=1` 时用环境变量覆盖。
- **导入上限与校验**：限制条目数与解压总量；manifest 必须含 files/databases 数组、size 与 sha256、拒绝重复路径；数据库在 `db/` 下校验。
- **退出与进度**：`isBusy` / `waitIdle` 纳入整包操作；进度 200ms 节流、完成必发。
- **许可**：`THIRD_PARTY_NOTICES.md` 补充 yazl / yauzl。

## 九、实施顺序

1. 安装 `yazl`/`yauzl` 与类型，写 `backup-package.ts` + 单测（TDD）。
2. service + IPC/preload/env（含进度/取消、E2E 路径覆盖）。
3. 历史列表导出按钮 + `BackupPackageTools` 导入区。
4. E2E 与门禁。
