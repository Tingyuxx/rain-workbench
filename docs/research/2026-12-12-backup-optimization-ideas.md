# 备份进一步优化：同类项目调研与建议

- 日期：2026-12-12
- 类型：外部一手调研（官方文档为主）+ 对本工作台的落地建议
- 访问日期：2026-12-12（全部来源）
- 现状（已具备，不再重复做）：整目录备份（文件夹 + manifest + SHA-256）、硬链接增量快照、每日/手动、GFS 保留（7 日 + 4 周 + 6 月）、进度与取消、备份/校验互斥、SQLite VACUUM 快照、空间预检、桌面通知、媒体三态、恢复前校验、恢复失败回滚与安全副本。

## 一、方法

三路并行核对官方资料：①开源备份工具（Restic/Kopia/Duplicati/Borg）②本地优先/桌面应用（Obsidian/Joplin/Actual/Standard Notes/Immich/Paperless）③系统与商业备份（Time Machine/文件历史/Backblaze 存档/Arq/Veeam/Synology）。只采信官方页面；抓取失败或页面未明示的标注「未核实」。

## 二、可借鉴点（去重合并）

| # | 能力/机制 | 代表项目 | 对本项目 | 置信度 |
|---|---|---|---|---|
| 1 | 保留策略「按或合并」、最后一个成功快照永不删、清理前 dry-run 预览 | Restic `forget --dry-run`、Duplicati、Borg prune | **值得做**：GFS 之上加「最近一次成功快照保护 + 删除清单预览」 | 高 |
| 2 | 清理后校验、清理纳入互斥、过期快照先隔离再物理删除 | Restic（prune 后 check）、Kopia（维护独占） | **值得做**：清理加入互斥；删除前隔离，下次备份+校验成功后再删 | 高 |
| 3 | 分批 scrub：普通 check 不读数据，需按比例读校验 | Restic `--read-data-subset`、Kopia 每日抽 1% | **值得做**：每周抽 1/7 文件比对 SHA-256，月度全量 | 高 |
| 4 | 自动恢复演练（抽样恢复到临时目录并验证） | Duplicati restore-test、Veeam SureBackup | **值得做**：每月抽样恢复 + SQLite integrity + 通知结果 | 高 |
| 5 | 恢复后完整性报告、恢复默认「另存副本」 | Immich、Actual Budget | **值得做**：恢复后给校验报告；覆盖式恢复保留二次确认（已有） | 高 |
| 6 | 单文件整包迁移（换机） | Joplin JEX、Paperless export + manifest | **可选**：增加「导出整包」用于换机，而非日常备份 | 中高 |
| 7 | manifest 记录版本/格式、升级前强制备份提醒 | Actual Budget、Paperless | **值得做**：恢复时校验 format/appVersion，旧数据提示先备份 | 高 |
| 8 | 高频短保留的应急快照（如 5 分钟、7 天） | Obsidian File recovery | **可选**：与整库备份定位不同，优先级低 | 高 |
| 9 | 恢复点差异浏览 | Obsidian Show changes | **可选**：恢复预览加与当前文件差异，工程量中等 | 高 |
| 10 | RPO/健康面板：上次成功、下次计划、恢复点年龄、可恢复状态 | Time Machine、Backblaze | **值得做**：设置页健康面板 + 「超 N 天未成功」告警 | 高 |
| 11 | 开机补跑、失败退避重试、失败告警 | Arq、Backblaze | **值得做**：错过自动备份的补偿；失败退避重试 | 高 |
| 12 | 空间-保留联动：空间不足先淘汰最旧自动备份再预检 | Time Machine 盘满删最旧 | **值得做**：预检失败时先按 GFS 收缩再重试 | 高 |
| 13 | 分层恢复点（小时级） | Time Machine | **待定**：与每日触发策略冲突，价值中等 | 高 |
| 14 | 加密备份 + 恢复密钥警示 | Time Machine、Standard Notes、Arq | **待定（二期）**：密钥管理成本高；当前依赖 BitLocker | 高 |
| 15 | 第二副本/异地引导（3-2-1），只读/离线月归档（3-2-1-1） | Kopia/Duplicati、Veeam | **待定（二期）**：可加「导出最近完整快照到外置盘」引导；不要直接镜像硬链库 | 中 |
| 16 | 快照挂载浏览 | Restic/Kopia | **不做**：Windows 挂载支持差，现有恢复预览够用 | 高 |
| 17 | 压缩/仓库式去重/纠错码 PAR2 | Restic/Kopia/Duplicati | **不做**：压缩会破坏硬链接共享（工程推断），改变「打开即读」形态 | 中 |
| 18 | VSS 卷影复制 | Restic/Duplicati | **不做（暂）**：现有 VACUUM 已够；锁失败频发再评估（对 SQLite 适用性未核实） | 中 |

## 三、结论与推荐顺序

**不建议**改成 Restic/Kopia 式仓库：会失去「普通文件夹 + 打开即读 + 硬链接省空间」的核心优势。应借鉴它们的**运维习惯**。

按「性价比 × 与本项目契合度」排序，建议下一批做：

1. **备份健康面板 + 超期告警**（#10/#11）：上次成功/下次计划/恢复点年龄/最近校验结果；「超过 N 天未成功」桌面通知；自动备份错过则下次启动补跑、失败退避重试。
2. **自动恢复演练**（#4/#3）：每月（可配）抽样恢复到临时目录，逐文件比对 SHA-256，数据库跑 `integrity_check`，结果进通知与健康面板。比只做字节校验更能证明「真能恢复」。
3. **清理安全与校验**（#1/#2）：清理前显示将删除的备份清单与释放空间；「最近一次成功快照」永不删；清理纳入备份/校验互斥；删除前移入隔离区，下次备份+校验成功后再物理删除。
4. **空间-保留联动**（#12）：空间预检不足时，先按 GFS 淘汰最旧自动备份（保留最近成功快照）再重试，而不是直接失败。
5. **恢复版本兼容**（#7）：恢复前校验 manifest `format`/`appVersion`，跨大版本提示「先备份再升级/恢复」。

中期可选：单文件整包导出（换机，JEX 式）、恢复差异预览、加密备份、第二副本引导。
不做：仓库式去重/压缩、快照挂载、PAR2、实时同步。

## 四、未核实缺口

- Backblaze 帮助中心 403、新版 features 页 404；仅用 2025-01-20 官方存档，细节可能非最新。
- Paperless-ngx 官方站 403，经其官方仓库 docs 核验，版本兼容细节未全部展开。
- 「压缩会破坏硬链接共享」「镜像硬链库会展开多份」为工程推断，未在官方文档明示。
- VSS 对 SQLite/WAL 的一致性保证未核实。
- Duplicati 恢复测试的默认抽样比例（文中 5%/10 个文件）来自文档描述，具体默认值以版本为准。

## 五、来源

- Restic：https://restic.readthedocs.io/en/stable/060_forget.html ，/045_working_with_repos.html ，/047_tuning_parameters.html ，/040_backup.html ，/050_restore.html
- Kopia：https://kopia.io/docs/reference/command-line/common/policy-set/ ，/advanced/maintenance/ ，/advanced/consistency/ ，/features/ ，/mounting/
- Duplicati：https://docs.duplicati.com/configuration-and-management/retention-settings.md ，/duplicati-console/restore-test-policies.md ，/database-and-storage/parity-error-correction.md ，/platform-specific-guides/using-duplicati-with-windows.md
- Borg：https://borgbackup.readthedocs.io/en/stable/usage/prune.html ，/usage/check.html ，/usage/compact.html
- Obsidian：https://obsidian.md/help/backup ，https://obsidian.md/help/plugins/file-recovery
- Joplin：https://joplinapp.org/help/apps/import_export/ ，https://joplinapp.org/help/faq/
- Actual Budget：https://actualbudget.org/docs/backup-restore/backup ，/restore
- Standard Notes：https://standardnotes.com/help/14
- Immich：https://docs.immich.app/administration/backup-and-restore
- Paperless-ngx：官方仓库 docs/administration.md（官网 403）
- Time Machine：https://support.apple.com/en-us/104984
- Windows 文件历史：https://support.microsoft.com/en-us/windows/experience/backup-recovery/backup-and-restore-with-file-history
- Backblaze（存档）：https://web.archive.org/web/20250120074309/https://www.backblaze.com/cloud-backup/personal
- Arq：https://www.arqbackup.com/
- Veeam 3-2-1：https://www.veeam.com/blog/321-backup-rule.html
- Veeam SureBackup：https://helpcenter.veeam.com/docs/backup/vsphere/surebackup_recovery_verification.html
- Synology Hyper Backup：https://www.synology.com/en-us/dsm/feature/hyper_backup
