# 数据备份增强规格（进度取消 / 增量 / 预览体检 / 策略与可靠性）

- 日期：2026-12-12
- 分级：L3（宿主 RPC 通道扩展 + 主进程 + preload + 设置页）
- 基线：v2026.12.12.x 已交付的备份/恢复（见 `2026-12-12-data-backup.md`）
- 用户确认：
  - 增量采用**硬链接增量快照**（未变文件硬链接到上一份；实际限制是同盘/同文件系统）
  - **不做** RealTimeSync 式实时监控
  - 自动备份：启动后触发，延迟可调
  - 同时要：备份进度与取消、恢复预览与体检、策略可配置、可靠性/空间检查
- 本版已按独立挑刺修订（见文末）。

## 一、目标与非目标

**目标**
1. 备份复制阶段显示进度（阶段、已完成/总文件、已复制/总字节、当前文件），可中途取消；取消后清理进行中的临时目录。
2. 自动备份策略可配：保留份数、启动后延迟、全量/仅数据（不含媒体）。
3. 可靠性：备份前磁盘空间预检；自动备份失败桌面通知；恢复前可校验（体检）备份完整性。
4. 增量：同一备份目录内，未变文件用硬链接复用上一份，备份仍为完整可读文件夹，恢复逻辑不变。
5. 恢复预览：选择备份后先展示摘要（时间/类型/大小/文件数/库数），可执行 SHA-256 校验并展示结果，再确认恢复。

**非目标**
- 不做实时文件监控、不做内容去重仓库、不做云上传/加密备份。
- 不改变备份产物为普通文件夹、不改变恢复“重启生效”的语义。

## 二、数据与接口变更

### settings（`profile/data/backup/settings.json`，向后兼容）
在现有 `enabled`、`targetDir`、`lastAutoDate` 基础上新增：
- `retainAuto: number` 默认 7，范围 1..30（`auto` 备份保留份数；`manual` 永不删）。
- `autoDelayMs: number` 默认 30000，范围 0..3600000（启动后延迟执行每日备份）。**环境变量 `WORKBENCH_BACKUP_AUTO_DELAY_MS` 若存在则优先**（E2E 依赖）。
- `includeMedia: boolean` 默认 true（false=仅数据，排除整个 `data/media-store/media/`，含 media.db 与 WAL）。

`normalizeBackupSettings` 对缺失字段补默认，旧文件自动升级。

### manifest（备份目录 `manifest.json`，向后兼容）
新增字段：
- `media: boolean` 本份是否含媒体（必填，新写入；旧文件缺失按 true 处理）。
- `linkDest?: string` 上一份备份目录名（本份硬链接来源，仅记录用途）。

### 进度与取消协议（宿主 ↔ 主进程）
- 宿主 → 主进程新增消息：`{ type: 'rpc:progress', id, progress: BackupProgress }`。
- 主进程 → 宿主新增消息：`{ type: 'rpc:cancel', id }`。
- `BackupProgress`：`{ phase: 'scan'|'copy'|'db'|'finalize', filesDone, filesTotal, bytesDone, bytesTotal, currentPath? }`。
- 进度节流：复制阶段每 200ms 或每 50 个文件上报一次；`db`/`finalize` 各一次。
- 主进程 `callHostStream` 超时或用户取消时，向宿主发送 `rpc:cancel`，避免宿主继续跑。

## 三、硬链接增量快照（宿主 `backup-create`）

复制文件前，选取“上一份可用备份”：`targetDir` 内 `workbench-*` 中 manifest `format===1`、`media` 与本次一致、目录存在、`createdAt` 最大且非本次的备份。

对每个源文件（已通过排除规则）：
1. 查上一份 manifest 是否有同相对路径条目，且 `size===srcStat.size && mtimeMs===srcStat.mtimeMs`，对应文件存在 → 尝试 `fs.link(prevFile, destFile)`。
2. 成功：沿用上一份记录的 `sha256`（未变，不重算）。
3. 失败（`EPERM`/`ENOTSUP`/`EXDEV`/`EACCES`，如 FAT32/exFAT/权限限制）或未命中 → 回退 `copyFile` 并计算 sha256。因上一份就在同一 `targetDir`，`EXDEV` 极少但保留防御。
4. 数据库快照不硬链接（每次 `VACUUM INTO`，内容随库变化）。

**删除安全性**：硬链接使未变文件在新旧备份间共享 inode；删除最旧 auto 备份只减链接计数，新备份文件仍有效。
**删除一致性**：仅当某份备份引用同一 inode 的所有副本都被删除，实际内容才释放。

## 四、进度与取消

- `createBackup` 增加 `hooks: { onProgress?, isCancelled? }`：
  - `scan`：walk 得到文件列表与总字节，并累计“可硬链接”的文件与被复制字节（供空间预检与增量），上报一次。
  - `copy`：逐文件（复制或链接）后按节流上报；每步检查 `isCancelled()`。
  - `db`：每个数据库快照上报。
  - `finalize`：写 manifest / rename 前上报。
- 取消：`isCancelled()` 真时抛 `BackupCancelledError`；`backup-create` catch 清理临时目录后上抛；主进程把取消视为“已取消”，不写 lastError，不弹失败通知。

**宿主路由**：
- 新增 `apps/desktop-host/src/routes.ts`：承载现有 router 映射表（从 `index.ts` 迁出），`index.ts` 只装配。
- 新增 `apps/desktop-host/src/backup-rpc.ts`：`isBackupMethod`、`handleBackupRequest(request, profileDir, send)`（创建 cancel token 注册到 Map，`onProgress` 经 `send({type:'rpc:progress', id, progress})` 上报，完成移除 token）、`cancelBackupRequest(id)`。
- `apps/desktop-host/src/index.ts` 的 message handler：先处理 `rpc:cancel`，再对 `backup.create`/`backup.verify` 走 `handleBackupRequest`，其余走 router。装配层保持精简。

**宿主互斥**：`create` 与 `verify` 共用同一互斥锁，清理旧 auto 备份也在锁内，避免删除正在校验的备份。

**主进程**：
- 新增 `apps/desktop/src/main/host-client.ts`：把 `startHost`/`host`/`pending`/`callHost` 迁出 `index.ts`，新增 `callHostStream(method, params, { timeoutMs, onProgress })` → `{ promise, cancel }`，处理 `rpc:progress` 分发与超时发 `rpc:cancel`。`index.ts` 改为从该模块 import，减少体量。
- `backup-service`：`create` 用 `callHostStream`，进度经 `subscribeProgress` 广播；暴露 `cancelCreate()`；`inspect`/`verify` 复用。
- `backup-ipc`：新增 `workbench:backup:cancel`；进度事件 `workbench:backup:progress`。
- preload/env：`backup.onProgress(listener)`、`backup.cancel()`。
- web：`BackupCard` 复制时显示进度条 + 取消按钮；阶段文案（扫描/复制/数据库/收尾）。

## 五、恢复预览与体检

- 新增共享纯函数 `packages/shared/src/backup/manifest.ts`：`safeRelative`、`parseManifestEntries(manifest, backupDir, profileDir)` 等，供宿主 verify 与主进程 restore 共用，避免两套路径校验。
- 宿主方法 `backup.verify { path }`：读 manifest，复用共享校验（拒绝绝对路径/`..`/重复路径），逐文件 SHA-256；数据库用**只读**连接（`new DatabaseSync(file, { readOnly: true })`）执行 `PRAGMA integrity_check`；不写入任何文件。返回 `{ ok, files, databases, error? }`，支持进度与取消。
- 主进程：`backup.inspect { path }` 返回摘要；`backup.verify { path }` 转发宿主校验。
- web：备份列表项增加「预览」→ 摘要 + 「校验完整性」→ 结果；「恢复」仍在二次确认后执行。
- 恢复启动校验（基线 `restoreOnStartup`）改为复用 `shared/backup/manifest.ts`，与 verify 同源。

## 六、可靠性：空间预检与通知

- 空间预检（宿主 create，scan 后）：估算需写入字节 = **需复制字节**（不可硬链接者）+ 数据库快照估算 + 64MB 余量；用 `fs.statfs(targetDir)` 取 `bavail*bsize`，不足则抛“磁盘空间不足”。`statfs` 不可用时跳过。若中途 `link` 回退导致空间不足，`ENOSPC` 会触发取消并清理临时目录。
- 失败通知（主进程）：自动备份失败且非 E2E、`Notification.isSupported()` 时弹系统通知（标题“备份失败”+原因摘要）；取消不算失败；手动失败沿用 UI 提示。
- 自动备份失败不影响使用，下次启动重试（lastAutoDate 未写则重试）。

## 七、文件规划

| 路径 | 作用 |
|---|---|
| `packages/shared/src/backup/backup.ts` | settings 扩字段、BackupProgress、normalize |
| `packages/shared/src/backup/manifest.ts` | 清单路径校验/解析（verify 与 restore 共用） |
| `apps/desktop-host/src/routes.ts` | router 映射表（自 index.ts 迁出） |
| `apps/desktop-host/src/backup-rpc.ts` | 宿主路由：backup.create/backup.verify + cancel token |
| `apps/desktop-host/src/backup-create.ts` | 硬链接增量、进度/取消钩子、空间预检、includeMedia、retain 参数 |
| `apps/desktop-host/src/backup-verify.ts` | 备份校验（SHA-256 只读 + integrity），进度/取消 |
| `apps/desktop-host/src/backup-link.ts` | 硬链接决策与回退（纯函数，控制体量） |
| `apps/desktop-host/src/index.ts` | 接入 rpc:cancel、backup 路由与 routes 装配（保持精简） |
| `apps/desktop/src/main/host-client.ts` | 宿主连接/callHost/callHostStream/pending（自 index.ts 迁出） |
| `apps/desktop/src/main/backup/backup-service.ts` | 进度广播、cancel、inspect/verify、策略 |
| `apps/desktop/src/main/backup/backup-ipc.ts` | progress/cancel/inspect/verify 通道 |
| `apps/desktop/src/main/backup/backup-settings.ts` | 新字段读写 |
| `apps/desktop/src/main/backup/backup-schedule.ts` | autoDelayMs（env 优先）、失败通知 |
| `apps/desktop/src/main/backup/backup-restore.ts` | 复用 shared/backup/manifest 校验 |
| `apps/desktop/src/preload/index.ts`、`env.d.ts` | onProgress/cancel/inspect/verify |
| `apps/web/src/components/BackupCard.tsx` | 进度条/取消、预览/校验、策略设置项 |
| `apps/web/src/lib/backup.ts` | 进度/阶段文案与格式化 |

各文件 ≤400 行。`backup-create.ts` 现有 333 行，增量与进度逻辑若逼近上限，拆 `backup-link.ts` 与 `backup-scan.ts`。

## 八、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/backup-create.test.ts`（扩展） | 第二份未变文件为硬链接（`fs.stat(..., {bigint:true})` 比较 `dev+ino`）、变化文件重算 sha256、`fs.link` 抛 `ENOTSUP`/`EPERM` 回退复制、includeMedia=false 不含媒体（含 media.db）、retain 参数、取消 token 抛错且清理临时目录、进度单调、空间不足抛错 | 真实非 NTFS 卷、真实磁盘满 |
| `tests/host/backup-verify.test.ts` | 通过/篡改失败、只读打开、路径穿越拒绝、进度 | 大文件耗时 |
| `tests/host/backup-manifest.test.ts` | safeRelative/parseManifestEntries 复用 | — |
| 主进程逻辑单测（可选） | 进度解析、cancel id 路由、超时发 cancel | 真实 Electron |
| `tests/e2e/backup*.spec.ts`（扩展） | 进度出现并完成、仅数据模式不含媒体、保留份数生效、预览摘要与校验结果、恢复仍可用；用可控的慢速/大文件 seam 观察进度与取消 | 真实空间不足/通知 |

## 九、实施批次

- **批次 A：策略与可靠性**：`shared` settings 扩字段、includeMedia（copyTree 与 findDbFiles 共用同一 exclude 谓词）、retain、autoDelayMs（env 优先）、空间预检（保守：scan 后按全量总字节估算，先不依赖硬链接）、失败通知、UI 设置项。注意：改 `packages/shared` 属高风险，按高风险审查。
- **批次 B：硬链接增量快照**：link-dest 决策、sha256 复用、权限/文件系统回退、manifest `linkDest`/`media`；空间预检升级为“需复制字节”。
- **批次 C：进度与取消**：`routes.ts`/`host-client.ts` 拆分、宿主 progress/cancel 通道、主进程 callHostStream、preload、UI 进度与取消。
- **批次 D：恢复预览与体检**：`shared/backup/manifest.ts`、inspect/verify、验证只读、UI 预览与校验。

批次 C 依赖 A/B 的 `createBackup` 钩子；D 依赖 C 的进度通道。按 A→B→C→D 顺序，每批 `pnpm check` + 相关 E2E。

## 十、兼容与风险

- settings/manifest 新字段均向后兼容，旧数据可读。
- 硬链接受同盘/文件系统限制，失败自动回退复制，结果仍正确。
- 进度/取消为宿主↔主进程内部协议，随应用同版本打包，无外部兼容面。
- 取消只中止本次备份，不改动已有备份与数据；verify 只读。
- 恢复语义不变。

## 内审修订记录

- 拆分 `index.ts`（主进程 456 行 / 宿主 399 行）：新增 `host-client.ts`、`routes.ts`，避免接入即超 400。
- includeMedia=false 必须让 `copyTree` 与 `findDbFiles` 共用同一排除谓词，否则 media.db 仍被快照。
- verify 复用共享 `shared/backup/manifest.ts` 路径校验，数据库只读打开；启动恢复同源。
- `autoDelayMs` 保留环境变量最高优先级，避免破坏 E2E。
- 硬链接回退条件改为权限/文件系统（EPERM/ENOTSUP/EXDEV），因源恒在 targetDir 内。
- 空间预检按“需复制字节”估算，中途 ENOSPC 触发取消清理。
- `create`/`verify` 共用互斥锁；主进程超时向宿主发 `rpc:cancel`。
- 测试改用 `{bigint:true}` 比较 dev+ino；批次 A 改 shared 属高风险，预检先按全量保守。
