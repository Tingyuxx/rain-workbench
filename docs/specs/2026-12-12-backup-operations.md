# 备份运维能力：健康面板 / 恢复演练 / 清理安全 / 空间联动 / 版本兼容

- 日期：2026-12-12
- 状态：已实现（2026-12-12）
- 依据：`docs/research/2026-12-12-backup-optimization-ideas.md`（同类项目调研）
- 前置：`docs/specs/2026-12-12-data-backup.md`、`docs/specs/2026-12-12-data-backup-enhancements.md`

## 一、要解决什么

当前备份已能「备份、保留、校验、恢复」，但用户无法一眼回答四个问题：**最近一次成功是什么时候、下次什么时候自动跑、备份真的能恢复吗、磁盘满了会怎样**。本次补齐运维层：

1. **健康面板 + 告警**：设置页显示上次成功/下次计划/最近校验/最近演练；超过 N 天未成功发桌面通知；错过自动备份启动后立即补跑；失败按 15 分钟 / 1 小时 / 4 小时退避重试。
2. **自动恢复演练**：每 30 天（可配）从最近一份备份抽样恢复到临时目录，逐文件比对 SHA-256、数据库跑 `integrity_check`，证明「真能恢复」，结果进面板与通知。
3. **清理安全**：清理前可预览将删除的备份与释放空间；最近一份自动备份永不删；过期备份先进隔离区，7 天后再物理删除。
4. **空间联动**：空间不足时先清隔离区、再按「最旧优先」淘汰自动备份（保留最新一份与全部手动备份）后重试，而不是直接失败。
5. **版本兼容**：历史与恢复确认显示备份创建时的应用版本；备份格式不兼容时给出明确指引。

**本期不做**：加密备份、异地/第二副本、单文件整包导出、恢复差异预览、仓库式去重压缩（见调研报告结论）。

## 二、外部可见变化

- 设置页「数据备份」卡片顶部新增**健康区**：状态徽标（从未备份 / 正常 / 超期 / 上次失败）、上次成功（含「N 天前」）、下次自动备份提示、最近校验、最近恢复演练。
- 新增「立即演练」按钮；演练中禁用其他备份操作。
- 新增「查看下次清理」按钮：列出将移入隔离区的备份（日期、大小）与合计释放空间；无删除时显示「不会删除任何备份」。
- 保留策略下新增两项设置：超期提醒天数（默认 3 天，0 关闭）、恢复演练开关与间隔（默认开启、30 天）。
- 自动备份失败在 3 次退避重试都失败后才弹桌面通知；超期未成功每天最多提醒一次。
- 历史行显示备份来源版本（如 `v2026.12.11.5`）；恢复确认提示「此备份创建于 vX（当前 vY）」。
- 空间不足自动淘汰旧备份后，界面显示一行提示：「空间不足，已删除 N 份最旧自动备份（保留最新一份）」。

## 三、数据与契约变化（向后兼容，不改 manifest 格式）

### 3.1 `BackupSettings` 新增（`packages/shared/src/backup/backup.ts`）

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `staleAlertDays` | number | 3 | 超 N 天未成功提醒；0 关闭；范围 0–30 |
| `drillEnabled` | boolean | true | 自动恢复演练开关 |
| `drillIntervalDays` | number | 30 | 演练间隔天数；范围 7–90 |

`normalizeBackupSettings` 为旧 `settings.json` 补默认值，无迁移动作。

### 3.2 `BackupStatus` 新增

| 字段 | 类型 | 说明 |
|---|---|---|
| `lastAttemptAt` | string \| null | 最近一次备份尝试（含失败） |
| `lastVerifyAt` / `lastVerifyOk` | string \| null / boolean \| null | 最近手动校验结果（持久化，原来只在内存） |
| `lastDrillAt` / `lastDrillOk` / `lastDrillError` | string/boolean/string \| null | 最近恢复演练结果 |
| `lastDrillFiles` / `lastDrillBytes` | number \| null | 演练抽样文件数与字节数 |
| `lastStaleNoticeDate` | string \| null | 超期通知去重（本地日期） |
| `lastNotice` | string \| null | 一次性提示（如空间不足淘汰备份） |

`normalizeBackupStatus` 同样补默认值；旧 `status.json` 直接可读。

### 3.3 `BackupSummary` 新增

- `appVersion?: string`：从 manifest 读取并展示。
- 顺带修复既有缺口：`listBackups` 未填充已声明的 `mediaMode`。

### 3.4 Manifest

**不变**，仍为 `format: 1`，继续记录 `appVersion`。兼容性以 `format` 为边界（本项目版本号是日期式 `2026.12.12-1`，无主版本语义，不做版本号大小比较）。

## 四、功能设计

### 4.1 健康面板、补跑与退避（主进程）

- **状态持久化**：`create` 开始时写 `lastAttemptAt`；成功/失败沿用现有 `lastSuccessAt`/`lastError`；`verify` 结束后写 `lastVerifyAt/Ok`；演练写 `lastDrill*`。仍走 `backup-settings.ts` 的原子写与串行队列。
- **补跑**：启动时若 `lastSuccessAt` 早于「昨天 00:00」（即至少错过一整天），跳过启动延迟立即执行；否则按现有 `autoDelayMs`。
- **跨午夜**：调度器改为「启动尝试 + 每日 00:01 定时巡检」循环（`unref`）。应用连续运行跨天也会触发当天备份；系统休眠错过定时器时，下次触发按 `lastAutoDate` 判断补跑。
- **退避重试**：自动备份失败（非取消）后按 `[15 分钟, 1 小时, 4 小时]` 重试，最多 3 次；仅当天内有效，成功或跨天重置。全部失败才调用现有 `onFailure` 发桌面通知。
- **超期告警**：启动尝试结束与每日巡检时检查：`enabled && staleAlertDays > 0` 且（从未成功或距上次成功超过 N 天）且当天未提醒过 → 桌面通知并写 `lastStaleNoticeDate`。
- **下次计划提示**：纯函数按 `enabled + lastAutoDate + autoDelayMs` 生成「今天（启动后约 N 秒）/ 明天 / 已关闭」。
- 互斥：沿用 `busy`/`verifying`；`verify` 增加 `busy` 检查，避免与演练并发。

### 4.2 自动恢复演练（主进程，新增 `backup-drill.ts`）

- **选备份**：取 `createdAt` 最新的 `format===1` 备份；无备份则跳过。
- **抽样**：manifest 中文件按路径均匀抽取最多 200 个、单文件 ≤ 64MB、合计 ≤ 512MB；数据库快照全部纳入（通常很小）。抽样文件复制到 `os.tmpdir()/workbench-drill-<stamp>/`，复制时计算 SHA-256 与 manifest 比对。
- **数据库**：复制后对副本跑 `PRAGMA integrity_check`（复用 `backup-verify.ts` 的 `sqliteIntegrity`）。
- **结果**：`{ ok, files, bytes, databases, error? }`，持久化到 `lastDrill*`；`finally` 删除临时目录。失败发桌面通知（成功默认静默，面板可见）。
- **触发**：启动后 10 分钟检查一次是否到期（`drillEnabled` 且 `lastDrillAt` 为空或超过 `drillIntervalDays`），到期则在无备份/校验任务时执行；支持「立即演练」手动触发。
- 演练占用 `busy`，期间禁止备份/校验/再次演练。

### 4.3 清理安全与隔离删除（宿主 + 主进程预览）

- **保留选择纯函数上移**：`selectAutoKeep` 移到 `packages/shared/src/backup/retention.ts`，宿主与主进程预览共用，避免两套算法。
- **最近成功保护**：清理时始终保留 `createdAt` 最新的自动备份（防御损坏日期），手动备份照旧永不删。
- **隔离区**：`<备份目录>/.workbench-trash/`。过期备份用 `rename` 移入（同卷秒级、不占额外空间），命名 `<原目录名>-<时间戳>`；`rename` 失败则跳过本次删除并记录日志（宁可不删，不直接 `rm`）。
- **物理删除时机**：每次成功生成新备份后，删除隔离区中**超过 7 天**的条目；空间不足时清空隔离区（见 4.4）。清理仍在备份流程内完成，天然与备份互斥；校验与演练因 `busy`/`verifying` 不并发。
- **预览**（主进程 `backup-cleanup-preview.ts`）：扫描备份目录，加入一份「虚拟的新自动备份」后套用同一保留算法，返回 `{ remove: [{path, createdAt, totalBytes}], freedBytes }`。`freedBytes` 为上限估计（硬链接共享时实际释放更少），界面标注「最多约」。
- 历史列表只扫描 `workbench-*`，`.workbench-trash` 天然不出现在历史中。

### 4.4 空间联动（宿主，新增 `backup-space.ts`）

空间预检失败时按顺序处理，而不是直接报错：

1. 清空 `.workbench-trash`（真正释放）；
2. 重新 `statfs`，仍不足则按 `createdAt` 从旧到新永久删除自动备份（**跳过最新一份自动备份与全部手动备份**），每删一份重新检查可用空间，达到需求即停；
3. 重试预检，仍不足则抛错：`磁盘空间不足：需要约 X，可用 Y；已清理 N 份最旧自动备份仍不足，请更换备份目录或手动清理`；
4. 返回 `evicted[]`，主进程写入 `status.lastNotice`，下次正常成功时清空。

说明：空间紧急场景必须真实删除（隔离区不释放空间），因此第 2 步为永久删除；这是「保留最新成功快照」原则下的最后手段。`ensureFreeSpace` 一并移入 `backup-space.ts`，`backup-create.ts` 保持 ≤400 行。

### 4.5 版本兼容

- 历史行与恢复确认展示 `manifest.appVersion`；缺失显示「未知版本」。
- `planRestore` 对 `format !== 1` 的报错改为可操作文案：「备份格式 vN 与当前应用不兼容，请先升级应用或使用对应版本恢复」。
- 不做版本号大小比较（日期式版本无主版本语义）；`format` 是唯一兼容边界。恢复前用户已可先手动备份当前数据，文案中提示。

## 五、文件与模块改动

### 新增

| 文件 | 约行数 | 内容 |
|---|---|---|
| `packages/shared/src/backup/retention.ts` | 90 | `RetentionEntry`、`selectAutoKeep`（从宿主上移） |
| `packages/shared/src/backup/health.ts` | 90 | `computeBackupHealth`、`nextAutoHint`、`retryDelaysMs`、`isMissedDay` 纯函数 |
| `apps/desktop/src/main/backup/backup-drill.ts` | 160 | 抽样恢复演练（不依赖 electron，便于单测） |
| `apps/desktop/src/main/backup/backup-cleanup-preview.ts` | 80 | 清理预览 |
| `apps/desktop-host/src/backup-space.ts` | 130 | 空间预检、清隔离区、淘汰旧备份 |
| `apps/web/src/components/BackupHealthPanel.tsx` | 130 | 健康区 + 立即演练 |
| `apps/web/src/components/BackupHistoryList.tsx` | 160 | 从 `BackupCard` 抽出的历史列表（校验/恢复） |
| `apps/web/src/components/BackupCleanupPreview.tsx` | 90 | 清理预览面板 |

### 修改（均控制在 400 行内）

- `packages/shared/src/backup/backup.ts`：新增字段、默认值、normalize、`appVersion`。
- `apps/desktop/src/main/backup/backup-schedule.ts`（60 → 约 130）：补跑、每日巡检、退避、超期告警。
- `apps/desktop/src/main/backup/backup-service.ts`（364 → 约 395）：`lastAttemptAt`、校验结果持久化、`runDrill`、`previewCleanup` 委托、`lastNotice`。
- `apps/desktop/src/main/backup/backup-bootstrap.ts`：演练调度与失败通知、超期通知。
- `apps/desktop/src/main/backup/backup-ipc.ts` + `apps/desktop/src/preload/index.ts`：新增 `drill`、`preview-cleanup` 两个通道。
- `apps/desktop/src/main/backup/backup-restore.ts`（366 → 约 385）：返回 `appVersion`/当前版本，改进 format 报错。
- `apps/desktop-host/src/backup-cleanup.ts`（148 → 约 200）：隔离移动、最新保护、trash 清理、预览所需返回结构。
- `apps/desktop-host/src/backup-create.ts`（381 → 约 390）：调用 `backup-space`，返回 `evicted`/`quarantined`。
- `apps/web/src/components/BackupCard.tsx`（353 → 约 190）：组合健康区、历史列表、预览。
- `apps/web/src/components/BackupPolicyFields.tsx`（121 → 约 165）：新增三项设置。
- `apps/web/src/lib/backup.ts`：健康状态与相对时间格式化。
- `CHANGELOG.md`：`## [Unreleased]` 补条目。

### 复用

- 原子写/JSON 持久化：沿用 `backup-settings.ts` 现有实现（不引入新存储）。
- UI 原语：`ui.tsx` 的 `Card`、`Switch`、`StatusPill`、`EmptyState`；确认交互沿用行内确认模式。
- 校验：`backup-verify.ts` 的 `verifyEntry`/`sqliteIntegrity`；路径安全：`backup-restore.ts` 的 `planRestore`/`safeRelative`。
- 测试：沿用真实临时目录 + `mkdtemp` 模式，不 mock fs。

## 六、关键取舍（已定默认）

1. **空间紧急永久删除**：隔离区不释放空间，紧急时只能真删；限制为「最旧优先、保留最新自动备份与全部手动备份」。用户若更希望「只提示不删」，需在确认时提出。
2. **演练成功静默、失败通知**：成功只进面板，避免每月一次噪音；失败立即通知。
3. **隔离期固定 7 天**：不做成设置项，减少选项负担；物理删除只发生在下次成功备份后。
4. **兼容性看 `format`**：日期式版本无法可靠判断语义兼容，只展示 `appVersion` 供用户判断。

## 七、测试 seam（能抓什么 / 漏什么）

| Seam | 能抓 | 漏 |
|---|---|---|
| `tests/shared/backup-health.test.ts`：健康级别、下次提示、退避序列、演练到期、新字段 normalize | 纯逻辑与旧配置兼容 | 调度器真实定时行为 |
| `tests/shared/retention.test.ts`：GFS 选择、时间戳回退 | 保留/异常日期口径 | 真实目录操作 |
| `tests/host/backup-cleanup.test.ts`：隔离移动、7 天清理、保护目录、trash 不可用保留 | 隔离与物理删除边界 | 断电等异常时序 |
| `tests/host/backup-space.test.ts`：淘汰顺序、跳过 manual/最新/保护目录、注入可用空间 | 空间联动决策 | 真实磁盘耗尽 |
| `tests/host/backup-create.test.ts` 扩展：注入低可用空间触发淘汰并重试成功 | 端到端接线 | statfs 平台差异 |
| `tests/main/backup-schedule.test.ts`：补跑、退避、跨天重置、busy 不误报超期 | 调度分支逻辑 | 真实系统时钟/休眠 |
| `tests/main/backup-settings.test.ts`：并发 mutate 合并 | 状态写回不互相覆盖 | 跨进程并发 |
| `tests/main/backup-list.test.ts`：不兼容格式仍展示 | 版本提示入口 | 真实旧版本产物 |
| `tests/main/backup-drill.test.ts`：完好备份演练通过、篡改文件失败、DB 副本 integrity | 抽样复制与校验真实性 | 超大数据量性能 |
| `tests/host/backup-restore.test.ts` 扩展：`appVersion` 透出、format 报错文案 | 版本信息与错误提示 | 跨真实版本升级 |
| `tests/main/backup-cleanup-preview.test.ts`：预览与真实清理口径一致 | 两套实现不漂移 | 并发备份 |
| E2E `backup-ops.spec.ts`：健康区渲染、立即演练成功、清理预览空态、恢复版本提示 | 主进程↔UI 接线 | 长期定时（跨天）行为 |

验证命令：每个提交 `pnpm check`；UI/接线提交跑 `pnpm build && node node_modules/@playwright/test/cli.js test tests/e2e/backup-ops.spec.ts`；发版前 `pnpm gate`。

## 八、实施顺序与提交拆分

1. **C1 契约与纯函数**：shared 新字段/normalize、`retention.ts`、`health.ts` 及单测；宿主改从 shared 导入。
2. **C2 清理安全**：隔离区、最新保护、trash 清理、预览模块及测试。
3. **C3 空间联动**：`backup-space.ts`、create 接线、`evicted`/`lastNotice` 及测试。
4. **C4 调度与告警**：补跑、每日巡检、退避、超期通知、校验结果持久化。
5. **C5 恢复演练**：`backup-drill.ts`、IPC、启动调度、测试。
6. **C6 版本兼容**：`appVersion` 展示、恢复确认、format 报错。
7. **C7 UI**：拆分 `BackupCard`，新增健康区/预览/设置项，preload 接线。
8. **C8 收尾**：E2E、CHANGELOG、文档。

## 九、回滚与兼容

- 旧 `settings.json`/`status.json`：normalize 补默认值，无需迁移；降级回旧版本时多余字段被忽略，备份与恢复不受影响。
- manifest 格式不变（`format: 1`），旧备份可直接使用；`.workbench-trash` 对旧版本不可见，旧版本仍按原逻辑直接删除。
- 新增 IPC 通道为纯增量；preload 未更新前 UI 不调用。
- 回滚单个提交即可；C2/C3 涉及删除策略，若需回退优先回退 C3 再 C2。
