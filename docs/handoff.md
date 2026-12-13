# 项目交接

- 最后更新：2026-12-13 09:10
- 当前开发：`main @ 5fa44f4`（v2026.12.13.1 已发版，含备份运维与管理全套能力）
- 上次发布：`v2026.12.13.1`（package `2026.12.13-1`，提交 `5fa44f4`，Release 工作流已触发）
- 仓库：<https://github.com/Tingyuxx/rain-workbench>（公开）

## 一、当前状态

Windows 个人自用「功能聚合型」桌面工作台，Electron + Cordis，薄内核 + 功能包（bundle）+ 插件（host / worker / ui）。

已上线可用：

- 工作台首页：今日概览（未完成任务 / 最近笔记 / 常用站点 / 最近媒体 / 今日打卡）、运行状态、插件概览
- 打卡 v4：所有打卡项统一为用户可管理习惯（名称/图标/颜色/分组、每天/指定星期/每周 N 次/每隔 N 天；完成/至少 N/不超过 N/时长/自由数值）；今日页支持完成/数值/跳过/备注/快捷记录/即时撤销/键盘；管理页含模板库、排序、停用与删除撤销；回顾页含月历、单习惯月历、完成率、连续天数与年度热力图；数据页支持 JSON 导出导入（预览/合并/替换）、CSV 导出与自动备份；旧 v3 数据首次启动自动迁移并备份
- 财务：现金/银行卡/信用卡/贷款/投资账户与净资产；支出/收入/转账快速记账；月度收支、分类占比、每日趋势、净资产趋势、账单日历；CSV 导入（UTF-8/GBK/UTF-16、列映射、去重、批次撤销）；首页暂未加财务卡片
- AI：设置页「AI 模型」配置（Base URL / 模型 / API Key / 超时）+ 一键连通测试；侧边栏「AI」页支持流式多轮对话、停止、会话列表与本地保存；API Key 用系统安全存储加密；工具调用（读写笔记/财务）留到下一阶段
- 侧边栏：工作台 / AI / 笔记 / 媒体 / 导航 / 打卡 / 财务 / 设置，可收起为图标栏；插件入口顺序固定，不受目录名影响
- 笔记：本地 Markdown、WYSIWYG（Milkdown Crepe）、标签、搜索、自动保存、`[[双链]]`、反向链接、大纲
- 笔记数据管理：自定义属性（frontmatter 编辑与筛选）、模板与日记（`{{date}}/{{time}}/{{title}}`）、任务清单（侧边栏聚合、勾选同步改写正文）
- 笔记搜索与历史：搜索语法（短语/排除/`tag:`/`title:`/`path:`/`[属性:值]`/`/正则/`）、未链接提及、历史快照（5 分钟/7 天/200 份，整份恢复）
- 笔记视图：属性表格（排序/筛选/内联编辑）与看板（按属性分组、卡片内联改值、拖拽换列）
- 媒体库：侧边栏单个「媒体」入口，页内「图片 / 视频」标签切换；导入、网格、搜索、标签、收藏、详情编辑、视频播放与拖动、删除引用检查；导入改为 2MB 分片上传，大文件不再整份转文本，显示百分比进度
- 体验与可用性：界面调用/宿主启动/插件桥接失败均可见；导航站点与模板删除二次确认；媒体库区分加载/失败/无结果/空态；通用弹窗焦点进入与归还、Tab 圈定；图标按钮补齐读屏名称；插件界面加载占位；空态文案、主按钮与弹窗样式、窄窗口布局统一
- 媒体增强：灯箱、批量选择（标签/收藏/删除，删除二次确认）、标签管理（重命名/合并/删除）、按时间/名称/大小排序、打开文件夹/复制路径/系统程序打开
- 媒体缩略图：导入时生成图片/视频小图，网格与笔记选择器使用；视频卡显示封面与时长
- 笔记与媒体：从媒体库插入图片/视频、视频卡片预览、粘贴截图与拖拽图片自动入库
- 网址导航：侧边栏「导航」页，分组与站点增删改、搜索、跨组拖拽排序、favicon 自动抓取与本地缓存、系统浏览器打开；站点在线状态点、图标库选择、分组列数/紧凑/折叠；支持本地程序/文件夹/文件（选择路径后用系统默认方式打开）
- 性能：笔记数据层按 mtime+size 增量读取（保存/删除即时失效）；笔记/媒体 iframe 常驻，切页不卸载；笔记编辑器按需加载（首屏约 270KB，编辑器独立 chunk）；保存后列表/任务刷新合并为 800ms 一次，自动保存防抖 600ms；媒体库启动对账每天最多一次；AI 流式输出按 40ms 合并推送且历史消息 memo；笔记列表与媒体网格启用 `content-visibility` 离屏渲染
- 应用更新：electron-updater，安装版启动自动检查 GitHub Release；自动检查默认开启并按 24 小时节流，可切换自动下载；支持稍后提醒、跳过版本、更新说明/发布时间/安装包大小、下载大小/速度/剩余时间、侧边栏红点、全局横幅与升级后提示；安装需二次确认或选择退出时安装，下载 90 秒无进度判超时，网络类中断自动重试一次且失败后可「重试下载」；下载支持暂停/继续/取消与断点续传（应用内下载器走系统代理、完成后校验 sha512 并由应用调起安装），默认 4 段并发（设置可调 1–8，不支持时降级单连接），可配置 https 备用镜像前缀（主源失败自动重试一次）；说明缺失时从 GitHub Release API 补全
- 数据备份：设置页「数据备份」整库备份与恢复；文件夹 + manifest + SHA-256、硬链接增量、每日自动 + GFS 保留（日/周/月）、媒体三态、进度与取消、备份/校验互斥、恢复前校验与失败回滚；健康面板（上次成功/下次计划/最近校验/最近演练）与超期提醒、错过整天立即补跑、失败 15 分钟/1 小时/4 小时退避；每 30 天（可配）自动恢复演练（抽样复制比对 SHA-256 + 数据库完整性）；清理前可预览，过期备份先进隔离区 7 天后删除，最新一份自动备份永不删；空间不足时先清隔离区、再淘汰最旧自动备份后重试；历史与恢复确认显示备份来源版本；备份进度按功能模块分别显示；历史支持全部浏览/打开文件夹/删除（隔离），新增变更预览、速度与剩余时间、运行记录与占用摘要，并支持按模块选择性恢复

注：示例插件（ping/greeter/demo/echo-worker 与 `bundles/example-*`）已删除，设置页「开发调试」面板同步移除。

注：新增的 `habits` 与 `finance` 功能包不会出现在旧 profile 里，升级后需在设置页「功能包」勾选启用并重启。打卡 v4 不再依赖代码内置项：模板库与自定义习惯都在界面完成；旧 v3 数据首次启动自动迁移到 `data/habits-store/data.json`（version 4），迁移前生成 `data.v3.backup.*.json`。`WORKBENCH_HABITS_E2E=1` 仅用于 E2E 注入测试项。

## 二、目录地图

| 路径 | 作用 |
|---|---|
| `apps/desktop/src/main/` | Electron 主进程：窗口、IPC、插件协议、`workbench-media://`、更新、媒体文件操作 |
| `apps/desktop/src/preload/` | preload 白名单桥 |
| `apps/desktop-host/src/` | 纯 Node 宿主：内核、bundle 装配、RPC 路由、插件实现 |
| `apps/desktop-host/src/notes-*.ts` | 笔记后端模块：`store`（读写/缓存）、`cache`、`format`、`properties`、`templates`、`tasks`、`search`、`history`、`links`（提及）、`plugin`（路由注册）、`ui-plugin` |
| `apps/desktop-host/src/media-*.ts` | 媒体后端模块：`store`（索引/导入/删除）、`upload`（分片上传临时文件状态机）、`schema`、`format`、`magic`、`batch`、`tags`、`usage` |
| `apps/desktop/src/main/update/` | 应用更新：状态机/偏好/调度/IPC/假 updater；`UpdateCard`/`UpdateBanner` 为设置页与全局提示 |
| `apps/web/src/` | 主界面 React（侧边栏、工作台、插件页、设置页） |
| `apps/notes-ui/src/` | 笔记 UI 插件（独立 Vite 应用）；`App`/`useNotesSession`/`useNotesList`/`useTemplates`/`useFlushOnExit` 为状态层，`NoteEditor`/`NotesSidebar`/`NotesToolbar`/`PropertiesPanel`/`TemplateManager`/`TemplatePicker`/`TasksPanel`/`HistoryModal`/`DatabaseView`/`NotesTable`/`NotesBoard`/`NotesLinks`/`NotesOverlays` 为组件，`notes-views.ts` 为视图纯函数 |
| `apps/media-ui/src/` | 媒体 UI 插件（页内「图片 / 视频」标签共用一套代码与组件） |
| `apps/shared-ui/src/` | 插件 UI 共享：iframe RPC、弹层行为 hook、基础样式 |
| `packages/` | kernel、app-boot、ipc、storage、shared 等基础设施 |
| `bundles/notes/` | 笔记功能包：`notes-store` + `notes-ui`（RPC 白名单在 `workbench.patch.yml`） |
| `bundles/media/` | 媒体功能包：`media-store` + 单个「媒体」UI（页内图片/视频标签） |
| `bundles/navigation/` | 导航功能包：`nav-store` + `navigation-ui` |
| `bundles/habits/` | 打卡功能包：`habits-store`（v4 宿主插件）+ `habits-ui` |
| `apps/desktop-host/src/habits-v4-*.ts` | 打卡 v4 后端：`types`（领域模型）、`migrate`/`parse`（v3→v4）、`store`（读写/CRUD/备份）、`schedule`（频率/完成/连续）、`stats`（今日/月/年）、`export`（JSON/CSV/导入合并）、`plugin`（RPC） |
| `apps/desktop-host/src/habits-{types,presets,parse}.ts` | 旧 v3 兼容：类型、预设与解析，仅用于迁移旧数据 |
| `apps/habits-ui/src/` | 打卡 UI：`TodayView`/`HabitCardV4`/`QuickLogPanel`/`ValueDialog`（今日）、`ManageView`/`HabitEditorDialog`/`v4-templates`（管理）、`ReviewView`（回顾）、`DataView`（数据）、`ProgressRing` |
| `bundles/finance/` | 财务功能包：`finance-store` + `finance-ui` |
| `apps/desktop-host/src/finance-*.ts` | 财务后端：`format`（金额/日期）、`schema`（SQLite 迁移）、`accounts`（账户/分类/余额）、`ledger`（交易/分录/调整）、`import`（导入批次）、`report`（月报/趋势）、`csv`（解析/映射/去重）、`plugin`/`store` |
| `apps/finance-ui/src/` | 财务 UI：概览、流水、资产、报表、记一笔、账户/分类管理、CSV 导入、账单日历 |
| `bundles/ai/` | AI 功能包：`ai-core`（非敏感模型配置） |
| `apps/desktop-host/src/ai-plugin.ts` | AI 宿主插件：模型配置读写（`ai.config.get/set`） |
| `apps/desktop/src/main/ai/` | AI 主进程：`safeStorage` 密钥、连通测试、流式对话（`llm-stream`/`chat-service`/`session-store`）、`LOCAL_AI*_METHODS` |
| `apps/web/src/pages/AiPage.tsx` | 内置 AI 对话页（流式渲染、会话列表、停止生成） |
| `apps/navigation-ui/src/` | 网址导航 UI（分组区块、卡片、跨组拖拽、编辑弹窗） |
| `tests/host/` | 宿主/纯逻辑单测（Vitest，63 个文件 407 例） |
| `tests/e2e/` | Playwright Electron 端到端（20 个 spec、26 例；打卡 4 条、更新 4 条） |
| `tests/fixtures/` | E2E 样本（`flower.mp4` 为 MDN CC0 示例视频） |
| `docs/specs/` | 架构与功能规格；笔记分批 `2026-12-07-notes-batch1..4.md`、图片库 `2026-12-07-image-library-batch1.md`、打卡重做 `2026-12-10-habits-redesign.md`、财务 `2026-12-10-finance.md` |
| `docs/research/` | 外部调研报告（Obsidian/Notion 全景、媒体库同类工具、习惯打卡、个人财务等） |

## 三、数据位置

安装版与开发版共用同一 profile：

```text
%APPDATA%/tingyu-workbench/profile/
  data/notes-store/notes/<uuid>.md          # 笔记，frontmatter + Markdown
  data/notes-store/templates/<id>.json      # 笔记模板
  data/notes-store/history/<noteId>/<ts>.md # 历史快照（5 分钟/7 天/200 份，删除笔记时清理）
  data/<插件id>/config.json                 # 插件配置（使用 configService 的插件）
  data/_shared/storage.db                   # 跨插件 KV（workbench.storage 服务）
  data/nav-store/data.json                 # 导航分组与站点（图标为 data URL）
  data/habits-store/data.json              # 打卡 v4：习惯/记录/快捷记录/分组/设置
  data/habits-store/data.backup.*.json     # 导入前自动备份
  data/habits-store/data.v3.backup.*.json  # v3→v4 迁移前自动备份
  data/update/settings.json                 # 更新偏好（自动检查/自动下载/跳过/稍后/上次检查）
  data/finance-store/finance.db            # 财务 SQLite（账户/分类/交易/分录，WAL 模式）
  data/ai-core/config.json                 # AI 模型配置（Base URL/模型/超时，不含 Key）
  data/ai-core/sessions/<id>.jsonl         # AI 对话会话（一行一条消息）
  data/media-store/media/
    images/YYYY/MM/<uuid>-<原名>.<ext>
    videos/YYYY/MM/<uuid>-<原名>.<ext>
    thumbs/images/<uuid>.jpg                 # 图片缩略图
    thumbs/videos/<uuid>.jpg                 # 视频封面
    media.db                                # SQLite 媒体索引
    .uploads/<uploadId>.part                 # 分片导入临时文件（启动时清空）
```

- 备份整个 `profile/` 即可包含笔记、模板、历史、媒体、导航、打卡与财务数据；复制前先关闭应用（财务库为 WAL 模式）。
- AI 的 API Key 不存 profile：主进程用 Electron `safeStorage` 加密后存 `userData/ai/key.bin`；备份到新机器后需重新填写 Key。
- 媒体删除前会扫描笔记正文中的媒体 URL，被引用时要求二次确认；批量删除沿用同一检查，被引用项跳过并提示。
- 媒体文件不复制进笔记；笔记只保存 `workbench-media://asset/...` 引用。

## 四、常用命令

```sh
pnpm install
pnpm dev                 # 构建宿主/笔记/媒体/导航/打卡/财务 UI，然后启动 Electron
pnpm typecheck:host
pnpm typecheck:web
pnpm lint
pnpm test --run
pnpm build               # 构建宿主与各 UI 资源（E2E 前必须先跑）
pnpm test:e2e            # 内部先 pnpm build；直调 node node_modules/@playwright/test/cli.js
pnpm package:win         # 本地 NSIS 安装包（约 1-1.5 分钟）
```

门禁顺序：

```sh
pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run
pnpm build && node node_modules/@playwright/test/cli.js test <相关 spec>   # 提交前
pnpm test:e2e                                                              # 发版前全量
pnpm package:win                                                           # 改动打包/依赖/协议时必做
```

日常提交按 `AGENTS.md` 的「测试范围选择」：快测 + 最相关 1 条 E2E；全量 E2E 在发版前跑（3 workers 并行，本机约 55–60 秒）。快测用 `pnpm check`（并行 + 本地缓存，63 文件 407 例），完整门禁用 `pnpm gate`；已构建过时用 `pnpm test:e2e:run` 跳过重复构建。E2E 可后台运行，期间不要改源码或重新构建。

## 五、发版流程

1. 工作区干净；`CHANGELOG.md` 的 `## [Unreleased]` 写好本次变更。
2. 门禁通过（发版前跑全量：快测 + `pnpm build` + 全量 E2E）。
3. `pnpm release` → 自动计算 `vYYYY.MM.DD.N`、更新版本、收拢 CHANGELOG、提交、打 tag。
4. 推送：
   ```sh
   HTTPS_PROXY= HTTP_PROXY= https_proxy= http_proxy= \
     git -c http.schannelCheckRevoke=false push origin main
   HTTPS_PROXY= HTTP_PROXY= https_proxy= http_proxy= \
     git -c http.schannelCheckRevoke=false push origin vYYYY.MM.DD.N
   ```
5. 推送 tag 后 Release 工作流构建安装包并创建 Release；核对 4 个资产与 `latest.yml` 版本。

注意：本机代理会导致 git/gh 的 TLS 握手失败，命令里必须清空代理变量。

失败处理（2026-12-11 的教训）：

- CI 失败后不要连续自动递增版本重发；先定位失败、修好并本地跑全量门禁，再**向用户说明并确认**是否发下一个版本。
- 失败 tag 不会产生 Release；经用户确认后可删除远端失败 tag，并在 CHANGELOG 里合并掉未发布的中间版本段落。

## 六、最近提交

```text
6cdb7a0 docs: 合并失败的中间版本记录，只保留实际发布的 v2026.12.11.5
477d14b chore(release): v2026.12.11.5
a45fc71 fix: 更新设置开关改为本地即时生效
0e03ecc fix: 取消下载后等待文件流关闭再清理分片
dc35b1b fix: 导航弹窗支持内部滚动
3359faf feat: 统一界面空态、按钮与窄窗样式
5b0f10b fix: 修正界面统一审查发现的细节
ab89c3e feat: 媒体导入改为分片上传
d0e460f perf: 合并 AI 流式推送并优化长列表滚动
f2aa639 fix: 修正审查发现的加载态与焦点边界问题
e2e5054 feat: 插件界面加载占位并统一界面文案
b22f8a4 feat: 完善加载态、弹窗焦点与错误可见性
d41e818 perf: 笔记编辑器懒加载与保存刷新合并
38a8aa2 fix: 补齐错误可见性与误删防护（P0）
1c5c570 fix(update): 修复检查失败退避与更新说明可读性
6ca7bcb chore(release): v2026.12.11.1
b45dbb1 fix(habits): 修复审查发现的迁移备份、撤销恢复与周目标问题
f1782be feat(habits): 收口 v4（迁移 E2E、旧实现清理与文档，批次 5）
```

## 七、待办与优先级

### 媒体库

1. **导出笔记时打包引用媒体**（规格 M3 剩余项）——否则离开工作台后媒体断链。
2. 视频全格式：目前只保证 Chromium 能播放的 MP4/WebM 等；MKV/HEVC 需转码。
3. 缩略图旧资产回填：现只对新导入生成；以后若有大量旧媒体可加一次性重建。
4. 图片缩略图仍可能在渲染进程解码超大图；如需进一步降内存可迁到主进程 `nativeImage`。

### 导航

5. 书签 HTML 导入（Chrome/Edge）、图标手动指定、访问统计与常用排序。

### 笔记

6. 快速切换（Ctrl+O 模糊搜标题、无结果新建）——调研建议，尚未实现
7. 书签、文件夹层级、关系图谱
8. Canvas 白板
9. 模板占位符扩展（当前仅 `{{date}}/{{time}}/{{title}}`）与属性类型扩展（当前均为文本）
10. 协作/云同步/发布/AI：明确不纳入（本地单用户离线优先）

### 财务

11. 分类预算与订阅/周期提醒（本轮用户未选，后续可加）
12. CSV 模板记忆、更多银行格式与自动分类规则
13. 导出 CSV/JSON，以及运行中用 `VACUUM INTO` 做一致性备份
14. 投资持仓明细与行情（当前仅账户 + 「调整余额」）
15. 多币种与汇率（当前仅人民币，结构保留 `currency`）

### 工程与质量

16. `apps/desktop-host/src/media-store.ts` 已有 668 行（历史遗留超 400 行上限），分片逻辑已拆到 `media-upload.ts`；后续可把资产入库/缩略图写入再拆一层。
17. 设计令牌与暗色主题：宿主与插件各有一套颜色变量，尚未支持跟随系统深浅色；属于大改，需要单独立项。
18. 长列表彻底虚拟化：目前用 `content-visibility` 离屏渲染过渡；数据量达到数千条时再评估。
19. AI 工具调用（读写笔记/财务）仍待实现；当前只有对话与流式输出。
20. CI 上的 E2E 偶发不稳定（笔记列表刷新时序、更新开关），发版前以本地全量门禁为准；若再次出现先定位原因，不要靠重跑掩盖。

## 八、已知问题与开发陷阱

1. **`node:sqlite` 不能直接 import**：esbuild 会把 `node:sqlite` 误写成第三方 `sqlite`。宿主里使用
   `process.getBuiltinModule('node:sqlite')`，不要改回静态 import。
2. **Vite 偶发缓存旧模块**：快速连续修改后页面不更新，先重启 `pnpm dev`，不要怀疑代码。
3. **bundle 启用状态持久化**：profile 里保存了启用的 bundle；新增 bundle 不会自动出现在旧 profile，需要在设置里启用。目录改名时要在 `apps/desktop-host/src/profile-store.ts` 的 `BUNDLE_ID_ALIASES` 补旧 id 映射，否则旧 profile 会静默丢失该 bundle。
4. **媒体协议**：`workbench-media://` 注册了 `stream`，视频拖动依赖 Range 206；改动协议或 CSP 后必须跑媒体 E2E。
5. **iframe 权限**：UI 插件只能调用 bundle 中声明的 `methods`；新增 RPC 时同时改 `bundles/notes/workbench.patch.yml`（或媒体包）白名单，否则报 `method not allowed`。笔记新方法 `notes.setProperty` / `notes.templates` / `notes.tasks` / `notes.history` 与媒体的 `media.importBegin/Chunk/Finish/Abort` 均已加白名单，同时要在 `apps/desktop-host/src/index.ts` 路由登记。
6. **E2E 数据隔离**：每个 E2E 用独立 profile；视频测试依赖 `tests/fixtures/flower.mp4`。iframe 的 localStorage 共用同一分区，依赖视图设置的测试要先 `localStorage.clear()`。
7. **SQLite 文件句柄**：测试里删除临时目录前要先 `store.close()`，Windows 上否则会占用文件。
8. **自动保存防抖**：Crepe 的 `markdownUpdated` 有约 200ms 防抖；笔记切换/点击链接前通过 `editorRef.flush()` 主动取最新 Markdown。
9. **发布耗时**：云端约 2 分钟，其中打包约 1 分钟；安装包约 111MB，压缩 Electron 本体是主要成本。
10. **Playwright 与 pnpm shim**：含中文的路径下，`pnpm` 生成的 `.bin/playwright` shim 会让 Playwright 出现双模块实例，测试加载即报 `No tests found`。`test:e2e` 已改为 `node node_modules/@playwright/test/cli.js test` 绕过，不要改回 `playwright test`。
11. **缩略图与 CSP**：视频缩略图用 `<video>` 抓帧，插件页 CSP 的 `media-src` 必须保留 `blob:`。图片优先 `createImageBitmap(file)`，极少数解不了的图回退 FileReader data URL；不要改成 `URL.createObjectURL` + `<img>`，插件 CSP 的 `img-src` 没有 `blob:`。
12. **宿主持久化统一入口**：新插件写数据请用 `@workbench/storage` 的 `pluginDataDir` / `atomicWriteFile` / `openDatabase` / `JsonStore`；SQLite 迁移用 `PRAGMA user_version` 顺序迁移，不要再手写临时文件或直接 `new DatabaseSync`。跨插件小数据走 `workbench.storage` 服务（`config.getService(SHARED_STORAGE_SERVICE)`）；worker 插件暂不可用；`_shared` 为保留插件 id。
13. **笔记历史快照**：默认 5 分钟间隔、保留 7 天、最多 200 份；E2E 用环境变量 `WORKBENCH_HISTORY_INTERVAL_MS=0` / `WORKBENCH_HISTORY_RETENTION_MS` 控制。删除笔记会同步清理该笔记历史。
14. **搜索正则限制**：正则 200 字符上限、最多 100 个搜索条件，防止灾难回溯；`/pattern/i` 支持大小写开关。
15. **笔记数据缓存**：`notes-cache` 按 mtime+size 增量读取；保存与删除会主动失效。改动笔记磁盘格式时要同步检查缓存失效路径。
16. **属性原子更新**：表格/看板内联编辑统一走 `notes.setProperty`（宿主原子更新单个属性），不要在 UI 读整篇再写回，否则会覆盖并发改动。
17. **看板拖拽**：`dataTransfer` 优先于组件状态，避免 dragstart 状态尚未提交时丢事件；编辑中卡片禁用拖拽。
18. **打卡 v4**：数据在 `data/habits-store/data.json`（version 4），习惯通过界面管理，模板定义在 `apps/habits-ui/src/v4-templates.ts`；旧 v3 自动迁移并写 `data.v3.backup.*.json`，导入前写 `data.backup.*.json`。新增 RPC 要同步 `bundles/habits/workbench.patch.yml` 与 `apps/desktop-host/src/index.ts`。月报总览与年度热力图只统计每日/指定星期项，周频率按项单独计算；`WORKBENCH_HABITS_E2E=1` 仅用于 E2E 注入测试项。
19. **财务 SQLite**：数据在 `data/finance-store/finance.db`，迁移在 `finance-schema.ts`；打开后启用 WAL 与 `foreign_keys`。金额一律整数「分」，信用卡/贷款在宿主统一存负数。运行中不要直接复制 WAL 库备份，关闭应用后复制 `profile/`，或后续用 `VACUUM INTO`。
20. **AI 密钥、网络与对话**：API Key 用主进程 `safeStorage` 加密存 `userData/ai/key.bin`（宿主子进程用不了 safeStorage）；模型配置存 `data/ai-core/config.json`；会话存 `data/ai-core/sessions/<id>.jsonl`。连通测试与对话都走主进程（`LOCAL_AI_METHODS` / `LOCAL_AI_CHAT_METHODS`），流式事件经 `workbench:ai:stream` 推送，不改 CSP。新增的 `ai` bundle 不会自动进入旧 profile，需在设置页启用并重启。流式 delta 在主进程按 40ms 合并，`done`/`error` 前必须 `flushDelta()`，改这段时保持末尾文字不丢。
21. **弹窗在 CI 小屏可用**：GitHub Windows runner 屏幕比本机小，链接/图标较多的弹窗必须给容器 `max-height: calc(100vh - 40px)` + `overflow-y: auto`，否则底部按钮会移出视口，E2E 报 `element is outside of the viewport`。
22. **受控开关要乐观更新**：更新设置等 `Switch` 受控于宿主状态，`onChange` 必须先本地 `setState` 再等 IPC；否则慢环境下浏览器会把勾选弹回，E2E 报 `Clicking the checkbox did not change its state`。
23. **Windows 文件删除**：取消下载/导入时要先等写入流 `close` 再 `fs.rm`，直接删会因句柄占用失败并残留 `.part`。相关测试用轮询等待清理，不要改成固定 `sleep`。
24. **媒体分片导入**：每次 2MB，宿主上限 4MB/片、200MB/文件；临时文件在 `media/.uploads`，启动时清空；`(sha256, kind)` 唯一索引兜底并发查重。新增导入入口要同时保留旧 `media.import`（笔记粘贴图片仍用它）。
25. **`content-visibility` 占位**：笔记项/媒体卡用 `contain-intrinsic-size: auto <px>`，数值要接近真实高度（当前 64/168）；改卡片结构后同步调整，避免滚动条抖动。
26. **发布节奏**：CI 失败时不要自动连续 `pnpm release` 递增版本；先修复并在本地跑 `pnpm gate`，再向用户确认是否发下一版。失败 tag 无 Release，确认后可删除。

## 九、接手检查清单

- [ ] `pnpm install` 成功
- [ ] `pnpm dev` 能打开窗口，侧边栏有笔记/媒体/导航/打卡/财务
- [ ] `pnpm check`（63 文件 407 例）与 `pnpm gate`（26 例 E2E）通过
- [ ] 阅读 `docs/specs/2026-12-06-workbench-architecture.md`、`2026-12-06-notes-plugin.md`、`2026-12-06-media-library.md`、`2026-12-07-storage.md`、`2026-12-10-finance.md`；打卡看 `docs/design/2026-12-10-habits-rewrite-plan.md`
- [ ] 笔记功能看 `docs/specs/2026-12-07-notes-batch1..4.md` 与 `docs/research/2026-12-07-obsidian-notion-features.md`
- [ ] 打卡与财务看 `docs/research/2026-12-07-habit-checkin.md`、`docs/research/2026-12-10-personal-finance-bookkeeping.md`
- [ ] 旧 profile 升级后，在设置页启用 `habits`、`finance` 与 `ai` 功能包并重启
- [ ] 确认 `CHANGELOG.md` 的 `## [Unreleased]` 状态；当前发布 `v2026.12.11.5`，今天仅保留 `.1` 与 `.5` 两个 tag
- [ ] 修改高风险目录前先看 `AGENTS.md` 的红线与禁改目录

## 十、给下一位 Agent 的建议

- 接到新需求先用 `dev-workflow` 判断分级并更新 `.claude/dev-workflow/STATE.md`；当前状态文件已归档，任务为「待定」。
- 仓内盘点用 `oil-explore`；方案用 `oil-plan`；实现按 `tdd`；L2 以上审查用 `oil-code-review`；外部调研用 `oil-research`（报告落 `docs/research/`）。
- 发版严格按 `docs/release-guide.md`：先 `pnpm gate`，再 `pnpm release`；CI 失败先修复并沟通，不要自动连续递增版本号。
- 本机 git push 优先用系统代理；若 TLS 失败，按 `docs/handoff.md` 第五节清空代理变量重试。
