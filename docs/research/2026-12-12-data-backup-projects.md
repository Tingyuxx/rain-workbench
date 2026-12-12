# 数据备份相关项目调研

- 日期：2026-12-12
- 类型：外部工具/产品调研 + 本工作台落地建议
- 方法：优先官方文档与官方页面；抓取失败标注「未核实」，不凭印象补
- 背景：听雨工作台 profile 含 Markdown 笔记、媒体文件、多个 SQLite（财务库为 WAL）；需要一致备份、校验、恢复与版本保留

## 一、需求锚点

本工作台的数据特点：

- **文件型**：笔记 `.md`、模板、历史快照、媒体原文件与缩略图。
- **SQLite**：导航、打卡、财务（WAL 模式）、媒体索引等，运行中直接复制不安全。
- **单用户、本地、Windows**：无云依赖，数据自持；备份失败/恢复不可用的代价高。

因此需要的不是“同步”，而是：**一致性快照 + 校验 + 版本保留 + 可验证恢复 + 异地副本引导**。

## 二、开源备份/同步工具

| 工具 | 形态 | 关键能力 | 注意 |
|---|---|---|---|
| Restic | CLI 单文件 | 增量去重、压缩、全程加密、GFS 保留、快照/挂载、check 校验、多后端（本地/SFTP/S3/B2 等）、Windows VSS | 面向脚本；数据库建议先 dump/快照 |
| BorgBackup | CLI | 去重、压缩、AES-256 加密、GFS prune、可挂载恢复、borg check | Windows 支持弱（WSL 实验性） |
| Kopia | CLI + GUI + 仓库服务器 | 去重、压缩、E2E 加密、纠错码、按时/日/周/月/年保留、有效性测试、多后端、Windows WebDAV 挂载 | 功能全，学习成本中 |
| Duplicati | GUI + CLI | 块级增量去重、压缩+加密、GFS 保留、内置调度/文件监视、多后端、恢复校验 | 面向家庭；长期稳定性口碑需自评 |
| UrBackup | 客户端/服务器 | 文件+整机镜像、增量、跨客户端文件去重、运行中备份、裸机恢复 | 适合有 NAS 的家庭；偏整机 |
| Rclone | CLI | 70+ 云后端、crypt 加密、check 校验、mount | 同步/复制，**不是版本化备份** |
| Syncthing | 持续双向同步 | 去中心、TLS、简单版本保留 | **同步不是备份**（Obsidian 官方亦强调） |

结论：Restic/Kopia 适合“本地文件夹 → 加密增量版本库”；Duplicati 适合图形化；Syncthing/Rclone 只能作为异地副本通道，不能替代版本化备份。

## 三、SQLite 与本地优先应用

### SQLite 官方要点
- **不要只复制 `.db`**：WAL 是持久状态的一部分；`.db` 与 WAL 分离可能丢已提交事务或损坏。
- **在线备份 API**：源库可继续读写，读取页时持共享锁；外部连接写入会重启备份，过频可能永不完成。
- **`VACUUM INTO`**：为活库生成一致性快照，产物更小、清除已删痕迹；目标文件必须不存在；中断可能留下损坏文件；完成后会 fsync。
- **校验**：`PRAGMA integrity_check` 返回 `ok`；`quick_check` 更快但不校验全部一致性。
- **`.backup` CLI** 是否走在线 API 文档未明说；`.dump` 为 SQL 文本；`.recover` 用于损坏库抢救。

### 工程取舍（Electron/Node）
- 主进程保持**单一写连接**，所有写入串行。
- 备份：`VACUUM INTO` 新临时文件 → `integrity_check` → 原子改名/打包。简单、产物小；成本是一次全量。
- 或 better-sqlite3 `.backup()`（在线备份 API）→ 临时文件 → 校验。省 CPU，但实现复杂些。
- **恢复必须停写**：先关闭数据库/宿主，再替换文件；恢复后重启应用。

### 应用级备份做法
| 应用 | 官方做法 |
|---|---|
| Actual Budget | 桌面自动备份 + 手动「Back up now」；zip 整包导入/恢复；可选 E2E 加密，本地数据默认未加密 |
| Joplin | JEX tar 整包无损；RAW 逐文件目录 |
| Obsidian | 明确「同步不是备份」，需要单向副本；版本历史不等于备份 |
| Standard Notes | 纯文本备份，可加密单文件或 zip；桌面每日自动备份 |

Litestream：持续复制 WAL 页，默认 24h 全量快照，异步灾备；适合服务器，个人桌面应用收益有限。

## 四、商业与系统备份

| 方案 | 关键能力 | 价格/备注 |
|---|---|---|
| Backblaze Personal | 持续自动、旧版 30 天/1 年/永久、浏览器或邮寄恢复、可选私钥加密 | $9/月起/台；**官网 403，使用存档快照核对** |
| Arq | 按小时/天计划、多时间点、应用内恢复、端到端加密、文件系统快照 | 永久授权 $49.99 级，含 1 年更新 |
| Windows 文件历史 | 持续监视、以前版本、还原原位置或其他位置 | 系统内置；无加密/校验说明 |
| Time Machine | 每小时/天/周分层、盘满删最旧、可异机恢复、可选加密 | 内置；校验未说明 |
| AOMEI Backupper | 定时/事件触发、保留清理、整盘/热备份、完整性检查、异机还原 | Standard 免费，Pro $39.95 起 |

**3-2-1 原则**（Veeam 官方）：3 份副本、2 种介质、1 份异地；进阶 **3-2-1-1-0** 增加 1 份不可变/气隙副本与“0 恢复错误”，后者依赖完整性检查 + 定期恢复演练。

## 五、对听雨工作台的落地建议

### 必做（应用内，最小可用）
1. **一键完整备份**：把 profile 打成 zip/tar，同时：
   - 每个 SQLite 先 `VACUUM INTO` 临时文件并 `PRAGMA integrity_check`；
   - 生成 `manifest.json`（应用版本、时间、文件数/大小、每个文件 SHA-256）；
   - 写入前先到临时目录，完成后原子改名。
2. **自动备份与保留**：启动后/每日定时；本地保留按 **日/周/月** 分层（例如最近 7 日 + 4 周 + 6 月）；**新备份校验通过后才删旧**。
3. **状态可见**：设置页显示上次成功备份时间、大小、目标目录；失败显示原因并可重试。
4. **恢复与验证**：导入备份包 → 预览 manifest（版本/时间/文件数）→ 解压到临时目录校验 SHA-256 → 提示“需要重启应用”后替换；支持恢复演练（不替换，仅校验）。

### 建议做
- 备份范围可选：**仅数据（不含媒体）** / **完整（含媒体）**，避免媒体让备份体积过大。
- 目标目录可选：默认 profile 同级 `backups/`，可改到外置盘/USB；提供“打开备份文件夹”。
- 可选密码加密：若做，必须明确“忘记密码无法恢复”，并妥善保管；否则默认依赖 Windows BitLocker/磁盘加密。
- 外部工具指引：文档化“用 Restic/Kopia 指向 profile 做加密增量异地备份”，并说明**不要直接备份运行中的 `.db`**（先退出应用或用应用备份包）。

### 不做
- 自研增量/去重存储引擎、持续 WAL 复制（Litestream 级）——对个人桌面应用成本过高。
- 把 Syncthing/网盘同步当作备份——只作为额外副本通道。
- 用整机镜像替代应用级备份——媒体与数据库需要应用一致性。

### 关键风险
- 运行中复制 WAL 库不安全；恢复必须停写。
- 备份包无校验则可能在恢复时才发现损坏；必须写入与恢复两端都校验。
- 只有本地副本无法防勒索/火灾；应用层应引导至少一份异地/离线副本（3-2-1）。
- 加密备份的密钥管理比备份本身更难；v1 可不加密，明确依赖系统盘加密。

## 六、未查清缺口

- Backblaze 官网 403，功能/价格来自 Internet Archive 存档（2025-01/2026），可能非最新。
- CISA/US-CERT 的 3-2-1 原文未解析成功；采用 Veeam 官方表述。
- Restic/Borg/Kopia/UrBackup 的部分能力（校验细节、打开文件、维护状态）页面未全部明示，标为未核实。
- Firefly III 导出页、KeePass 备份页抓取失败，未核实。

## 七、来源（访问 2026-12-12）

- SQLite：https://www.sqlite.org/backup.html ，https://www.sqlite.org/lang_vacuum.html ，https://www.sqlite.org/wal.html ，https://www.sqlite.org/pragma.html#pragma_integrity_check
- Litestream：https://litestream.io/how-it-works/ ，https://litestream.io/reference/config/
- Actual：https://actualbudget.org/docs/backup-restore/backup ，/restore
- Joplin：https://joplinapp.org/help/apps/import_export/
- Obsidian：https://obsidian.md/help/backup
- Standard Notes：https://standardnotes.com/help/14/how-do-i-create-and-import-backups-of-my-standard-notes-data
- Restic：https://restic.readthedocs.io/en/stable/
- Borg：https://borgbackup.readthedocs.io/en/stable/
- Kopia：https://kopia.io/docs/
- Duplicati：https://docs.duplicati.com/
- UrBackup：https://www.urbackup.org/features.html
- Rclone：https://rclone.org/docs/
- Syncthing：https://docs.syncthing.net/users/versioning.html
- Backblaze（存档）：https://web.archive.org/web/20250120074309/https://www.backblaze.com/cloud-backup/personal
- Arq：https://www.arqbackup.com/
- Windows 文件历史：https://support.microsoft.com/en-us/windows/experience/backup-recovery/backup-and-restore-with-file-history
- Time Machine：https://support.apple.com/en-us/104984
- AOMEI：https://www.ubackup.com/free-backup-software.html
- Veeam 3-2-1：https://www.veeam.com/blog/321-backup-rule.html
