# 全量数据备份与恢复规格

- 日期：2026-12-12
- 分级：L3（主进程 + 宿主 + preload + 设置页 + 启动恢复）
- 用户确认：全量含媒体；备份为文件夹；每日自动保留 7 份；应用内恢复、重启生效
- 调研：`docs/research/2026-12-12-data-backup-projects.md`
- 本版已按独立挑刺修订（见文末）。

## 一、目标与非目标

**目标**
- 一键备份整个工作台 profile：笔记、模板与历史、媒体原文件/缩略图、财务/媒体/导航/打卡数据、AI 会话、插件配置。
- 运行中备份，尽量得到近似一致快照；明确接受“备份窗口内正在导入的媒体可能落在本次或下次备份”，恢复后用媒体对账修正。
- 每日首次启动自动备份，保留最近 7 份；新备份校验通过后才删旧。
- 设置页可见状态，可手动立即备份；应用内恢复：选择备份 → 校验 → 重启后先恢复再加载。

**非目标（本期）**
- 不建增量/去重引擎、不做持续 WAL 复制、不做云上传/账号、不做 zip、不做加密备份（v1 依赖磁盘加密）。

## 二、数据清单与排除

备份根：`profile/`。

**包含**
- `package.json`、`workbench.patch.yml`
- `data/notes-store/**`（notes / templates / history）
- `data/media-store/media/{images,videos,thumbs}/**`
- `data/nav-store/data.json`、`data/habits-store/**`
- `data/ai-core/config.json`、`data/ai-core/sessions/*.jsonl`
- 其他 `data/<plugin>/config.json`
- `data/update/settings.json`
- 非活跃的界面偏好文件（如存在）

**排除**
- 所有 `*.db`、`*.db-wal`、`*.db-shm`（DB 改用快照回填）
- `data/media-store/media/.uploads/**`、`data/media-store/media/.reconciled-at`
- `data/update/cache/**`
- `data/backup/**`（备份设置/状态）
- 任意 `.*.tmp`
- **Chromium 活跃存储与缓存**（当 profile 根被 `WORKBENCH_PROFILE_DIR` 指向 userData 时）：`Local Storage/`、`Session Storage/`、`IndexedDB/`、`Network/`、`Cache/`、`Code Cache/`、`GPUCache/`、`DawnCache/`、`ShaderCache/`、`GrShaderCache/`、`GraphiteDawnCache/`、`Crashpad/`、`logs/`。**界面偏好不随备份**。
- `ai/key.bin`（换机不可复用，不备份）
- 恢复标记与安全副本：`.restore-pending.json`、`data.restore-backup-*`、`.workbench-tmp-*`

> 修正：媒体库 DB 实际在 `data/media-store/media/media.db`。

## 三、备份格式

目标目录默认 `<profile 同级>/backups`，可在设置修改；**禁止指向 profile 内部**（否则递归）。

```text
backups/
  workbench-20261212-130000/
    profile/                              # profile 文件副本（排除上述项）
    db/
      data/finance-store/finance.db       # VACUUM INTO 快照
      data/media-store/media/media.db
      data/_shared/storage.db
    manifest.json                         # 最后写入
  .workbench-tmp-<ts>/                    # 进行中；启动时清理残留
```

`manifest.json`：
```ts
{
  format: 1,
  kind: 'auto' | 'manual',
  appVersion: string,
  createdAt: string,
  totalBytes: number,
  databases: [{ path, size, sha256, integrity: 'ok' }], // 相对 profile
  files: [{ path, size, mtimeMs, sha256 }],
  excluded: string[]
}
```

流程（宿主执行）：
1. 在目标目录内建同级临时目录 `.workbench-tmp-<ts>/{profile,db}`。
2. **先复制文件**（排除项跳过；`sha256` 记录）。
3. **再做 DB 快照**：对 `profile/data/**/*.db` 用第二连接 `VACUUM INTO db/<相对路径>`；遇 `SQLITE_BUSY` 退避重试 3 次（200ms）；对快照执行 `PRAGMA integrity_check`，必须 `ok`；记录 sha256。
4. 写 manifest；把临时目录原子 rename 为 `workbench-<ts>`。
5. 清理 `kind=auto` 旧备份，保留 7 份；`kind=manual` 永不自删。清理前必须确认新备份 manifest 完整。
6. 备份期间加宿主内互斥锁，禁止并发 create/cleanup。

**一致性说明**：文件先复制、DB 后快照，备份窗口内正在导入的媒体可能出现“文件在/行不在”或“行在/文件不在”。恢复后删除 `.reconciled-at` 触发一次媒体对账：缺文件的行删除、无行的托管文件清理。备份窗口内编辑的笔记/流水以快照时刻为准。

## 四、职责划分

### 宿主（执行备份）
新增 `apps/desktop-host/src/backup-*.ts`，在 `desktop-host/src/index.ts` 显式路由表新增内部方法：
- `backup.create { targetDir, kind, appVersion }` → `BackupResult`（不写 settings/status）。
- 仅主进程调用，不加入插件白名单。

要点：
- DB 枚举 `profile/data/**/*.db`；快照用 `process.getBuiltinModule('node:sqlite')` 第二连接。
- 排除规则抽 `backup-exclude.ts`（纯函数）。
- walk/复制/sha256 抽 `backup-files.ts`；备份流程 `backup-create.ts`。
- 备份目录内残留临时目录在下次启动由主进程清理。

### 主进程（编排/调度/恢复/状态）
`apps/desktop/src/main/backup/`：
- `backup-ipc.ts`：sender 校验；`backup.status/create/list/pickFolder/openFolder/restore`。
- `backup-settings.ts`：**唯一写入方**；读写 `profile/data/backup/settings.json`（enabled、targetDir、lastAutoDate）与 `status.json`（lastSuccessAt、lastError、size、path）。
- 手动/自动备份调用宿主 `backup.create`，**超时 10 分钟**（现有 `callHost` 30s 不够，新增可传 timeout 的调用）。
- 每日自动：启动后延迟 30 秒（`WORKBENCH_BACKUP_AUTO_DELAY_MS` 可覆盖，测试用）；当天未备份则执行。
- 退出时若备份进行中：`before-quit` 最多等待 60 秒，超时终止；残留临时目录下次启动清理。
- 文件夹选择：`dialog.showOpenDialog({ properties:['openDirectory','createDirectory'] })`；打开目录：`shell.openPath`。

### 恢复（主进程）
1. 校验：`format===1`、manifest 完整、所有文件/DB 的 SHA-256、路径安全（拒绝绝对路径、`..`、符号链接/junction）。
2. 写 `profile/.restore-pending.json`（备份绝对路径、时间、manifest 摘要）。
3. `app.relaunch(); app.quit()`。
4. 下次启动 `whenReady` 内、创建 update service 与宿主之前执行：
   - 再次校验；
   - 当前 `profile/data` 重命名 `data.restore-backup-<ts>`（只保留最近 1 份，旧的删除）；
   - 复制备份 `profile/**` 到 profile 根（含 package.json / patch）；
   - 按 manifest `databases[].path` 把 `db/<path>` 放回 `profile/<path>`；
   - 删除 `.reconciled-at` 触发媒体对账；
   - 删除标记；
   - 失败：删除已写入内容，回滚 `data.restore-backup-*` 为 `data`，`dialog.showErrorBox`，继续用旧数据启动。
5. `WORKBENCH_E2E=1` 时不自动重启，仅写标记，供 E2E 模拟重启。

### preload / web
- preload 增 `backup` 命名空间白名单；`env.d.ts` 类型。
- 新增 `apps/web/src/components/BackupCard.tsx` + `apps/web/src/lib/backup.ts`；设置页 UpdateCard 之后插入。
- 展示上次成功时间/大小/路径/错误；开关“每日自动备份”；按钮“立即备份 / 选择目录 / 打开目录 / 从备份恢复”。
- 恢复二次确认（红色按钮，说明覆盖并重启）。

## 五、兼容与安全

- 备份不含 AI 密钥与 Chromium 界面偏好；换机需重填 Key。
- 不加密：提示放受控磁盘，或用 Restic/Kopia 对备份目录做加密异地副本（3-2-1）。
- 恢复保留最近一次 `data.restore-backup-*`；所有恢复路径经安全校验。
- 备份进行中不阻塞正常使用；恢复必须停写（重启）。

## 六、文件规划

| 路径 | 作用 |
|---|---|
| `apps/desktop-host/src/backup-exclude.ts` | 排除/DB 识别（纯函数） |
| `apps/desktop-host/src/backup-files.ts` | walk / 复制 / sha256 |
| `apps/desktop-host/src/backup-create.ts` | 快照 + 复制 + manifest + 保留 |
| `apps/desktop-host/src/index.ts` | 新增 `backup.create` 路由 |
| `apps/desktop/src/main/backup/backup-ipc.ts` | IPC + sender 校验 |
| `apps/desktop/src/main/backup/backup-settings.ts` | settings/status 单一写入 |
| `apps/desktop/src/main/backup/backup-schedule.ts` | 每日调度 |
| `apps/desktop/src/main/backup/backup-restore.ts` | 标记 + 启动恢复 + 回滚（纯函数 `planRestore` 可测） |
| `apps/web/src/components/BackupCard.tsx` | 设置面板 |
| `apps/web/src/lib/backup.ts` | 格式化与文案 |
| `preload/index.ts`、`env.d.ts` | backup API |

各文件 ≤400。

## 七、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/backup-exclude.test.ts` | 排除规则、DB 识别、路径归一、Chromium 目录 |
| `tests/host/backup-create.test.ts` | 临时目录、DB VACUUM INTO 可打开且 integrity ok、media.db 路径、.uploads/.db-wal 排除、manifest 校验、auto 保留 7、manual 不删 |
| 主进程 `planRestore` 单测 | 路径安全、文件/DB 放回顺序、回滚计划 | 真实重启 |
| `tests/e2e/backup.spec.ts` | 设置页状态；立即备份生成目录/manifest；恢复流程：备份→改数据→写标记→重启应用→数据还原 | 真实用户环境 |
| 手动验收 | 真机备份/恢复；媒体对账 | — |

## 八、实施批次

**批次 1：备份核心 + 手动 + 状态**
宿主 backup 模块 + 主进程 IPC/目录选择 + web 手动备份与状态 + 单测/E2E。

**批次 2：每日自动 + 保留**
调度、settings、auto 保留 7、退出等待、E2E 开关。

**批次 3：恢复**
恢复标记、启动恢复、安全副本与回滚、web 恢复确认、E2E 模拟重启。

## 九、待确认

- 默认目录 `<profile 同级>/backups`，设置可改，禁止指向 profile 内部。
- 自动备份启动后延迟 30 秒；失败不影响使用，下次启动重试。
- 手动备份永久保留；仅 `auto` 按 7 份滚动。

---

## 内审修订记录

- 修正媒体 DB 路径为 `data/media-store/media/media.db`。
- 恢复补齐 DB 回填（`db/<rel>` → `profile/<rel>`）与顺序、回滚。
- 备份流程改为先文件后 DB，明确并发窗口与恢复后媒体对账；BUSY 重试。
- 宿主新增 `backup.create` 路由；主进程备份超时改 10 分钟；settings/status 由主进程单一写入。
- Chromium 活跃存储全部排除并披露界面偏好不备份。
- 恢复路径做穿越/符号链接校验；统一安全副本命名并纳入排除。
- 备份互斥、目标目录禁入 profile、临时目录同级 rename。
- 补 `planRestore` 单测与 E2E 模拟重启覆盖；退出时等待备份结束。
