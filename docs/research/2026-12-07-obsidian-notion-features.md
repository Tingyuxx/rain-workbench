# Obsidian 与 Notion 功能全景调研

- 日期：2026-12-07
- 目的：完整理解 Obsidian 与 Notion 的官方功能面，对照听雨工作台笔记现状，为后续选型提供依据
- 口径：仅采信两家官方一手来源（help.obsidian.md / obsidian.md / notion.com/help / notion.com/pricing / notion.com/security），访问日期均为 2026-12-07
- 置信度：标注「未查到」的点表示本次官方页面未给出可复核说明，不代表产品没有该能力；两家服务价格与套餐限制可能调整，以官方页面当时内容为准

## 结论摘要

- 两者是两种范式：Obsidian 是**本地 Markdown 文件 + 知识网络 + 插件生态**，Notion 是**云端块模型 + 数据库 + 协作/发布 + AI**。
- Obsidian 的护城河是数据主权（纯文本、本地、离线）与链接/反向链接/图谱/Canvas/Bases；Notion 的护城河是「记录即页面」的数据库多视图、Relations/Rollups/Formulas、实时协作与站点发布。
- 听雨工作台笔记当前已经具备 Obsidian 式内核的一部分：本地 Markdown、所见即所得、标签、搜索、`[[双链]]`、反向链接、大纲、媒体插入。缺口集中在模板/日记、属性（properties）与属性化检索、搜索语法、任务清单、历史快照、白板/画布、数据库视图；Notion 式的协作、云同步、发布、AI 暂不适合本地单用户定位。

## 一、功能矩阵

图例：✅ 官方具备；◐ 部分具备或需付费/插件；— 无官方能力；? 本次未查到官方说明。

| 功能域 | 能力 | Obsidian | Notion | 听雨工作台现状 |
|---|---|---|---|---|
| 内容 | 本地文件 / 云端 | 本地文件夹（Vault），纯文本 Markdown | 云端块模型 | 本地 Markdown 文件 |
| 内容 | 所见即所得编辑 | 源码/实时预览模式，非纯 WYSIWYG | 块编辑器（WYSIWYG） | Milkdown 所见即所得 |
| 内容 | 块/页面嵌套 | 笔记内可嵌入笔记 | 块 + 子页面无限嵌套 | 笔记平铺，无子页面 |
| 内容 | 表格 / 代码 / 数学 / Mermaid / Callout | ✅ 原生 Markdown | ✅ 块 | ◐ 代码高亮；数学块被关闭；表格/引用可用 |
| 内容 | 文件嵌入（PDF/音频/视频） | ✅（`![[文件]]`） | ✅（文件块/嵌入） | ◐ 图片/视频（媒体库引用） |
| 内容 | 画布 / 白板 | Canvas（`.canvas` JSON） | ? 无官方白板（以数据库/页面替代） | — |
| 组织 | 文件夹 | ✅ 文件浏览器 | 侧边栏页面树 | —（平铺列表） |
| 组织 | 标签 | ✅ 标签视图 | 页面属性/数据库 | ✅ 平级标签（无层级） |
| 组织 | 属性（properties） | ✅ YAML frontmatter + 属性视图 | ✅ 数据库属性 | ◐ 固定 frontmatter（title/tags/时间），不可自定义 |
| 组织 | 模板 | ✅ 模板插件 | ✅ 页面/数据库模板 | — |
| 组织 | 日记 | ✅ Daily notes | 用数据库/模板模拟 | — |
| 检索 | 全文搜索 | ✅ 丰富搜索语法（见 2.3） | ✅ 工作区搜索 | ◐ 标题/正文/标签子串匹配 |
| 检索 | 保存的搜索/书签 | ✅ Bookmarks | ✅ 收藏/视图 | — |
| 检索 | 快速切换 | ✅ Quick switcher | ✅ 快速查找 | — |
| 关系 | 双链 `[[...]]` | ✅（可链未存在笔记） | ✅ 页面链接 | ✅ `[[标题]]`，目标不存在可新建 |
| 关系 | 反向链接 / 未链接提及 | ✅ 两者都有 | ✅ 反向链接 | ◐ 反向链接；无未链接提及 |
| 关系 | 关系图谱 | ✅ 全局/局部 | —（以数据库关系替代） | — |
| 关系 | 页面预览 | ✅ Page preview | 悬停预览链接 | — |
| 结构化 | 数据库（记录=页面） | Bases（基于属性） | ✅ 核心能力 | — |
| 结构化 | 多视图 | Bases：表格/列表/卡片/看板/地图 | 表格/看板/画廊/日历/时间线/仪表盘/列表 | — |
| 结构化 | 关联与汇总 | Bases 公式/函数 | Relations + Rollups + Formulas | — |
| 结构化 | 筛选/排序/分组 | ✅ | ✅ | ◐ 笔记列表按标签筛选、更新时间排序 |
| 任务 | 待办/任务查询 | ✅ 搜索 `task:` 等 | ✅ 任务与依赖、数据库 | — |
| 自动化 | 规则/按钮 | 靠社区插件 | ✅ automations / buttons（分套餐） | — |
| 导入导出 | 导入 | Importer 插件 | 通用导入 + Confluence/Asana/Monday | — |
| 导入导出 | 导出 | 文件本身即 Markdown（无官方导出页） | Markdown&CSV / HTML / PDF；有保真限制 | —（文件即数据） |
| 采集 | 网页剪藏 | Web Clipper | Web Clipper | — |
| 多端 | 桌面/移动 | ✅ 桌面/移动/CLI | ✅ 桌面/Web/移动 | 仅 Windows 桌面 |
| 同步 | 跨设备同步 | Sync（付费，E2E 加密） | 云端原生 | —（本地单机） |
| 同步 | 版本历史 | File recovery + Sync 历史 | 页面历史（7/30/90 天/自定义） | — |
| 协作 | 实时协作 | Sync 共享库（付费） | ✅ 原生实时协作 | — |
| 分享 | 站点发布 | Publish（付费） | Notion Sites（自定义域名） | — |
| 权限 | 细粒度权限 | 未查到 | ✅ 页面/数据库/访客/团队空间 | — |
| 扩展 | 插件/API | ✅ 数千社区插件 + TS API | ✅ API/集成/自动化 | 自有插件体系（bundle/plugin） |
| AI | 写作/问答/Agent | 靠社区插件 | ✅ Notion AI / Agent / MCP | — |
| 安全 | 加密 | Sync 端到端加密；本地默认明文 | 传输/静态加密、SOC2、企业管控 | 本地磁盘，未内置加密 |

## 二、Obsidian 功能要点（官方一手）

### 2.1 数据与编辑

- Vault 就是本地文件夹，笔记为纯文本 Markdown，附件是普通文件，配置在 `.obsidian`，Canvas 为 JSON 开放格式。数据在用户磁盘、离线可用。来源：<https://obsidian.md/help/Getting+started/Glossary>、<https://obsidian.md/help/Plugins/Canvas>
- 属性（Properties）为笔记提供 YAML frontmatter 结构化元数据，属性视图可汇总全库属性。来源：<https://obsidian.md/help/Plugins/Properties+view>
- 编辑器支持表格、代码块、LaTeX 数学、Mermaid、Callouts；可嵌入笔记、PDF、音频、视频。来源：<https://obsidian.md/help/Editing+and+formatting/Basic+formatting+syntax>、<https://obsidian.md/help/Editing+and+formatting/Advanced+formatting+syntax>、<https://obsidian.md/help/Editing+and+formatting/Callouts>、<https://obsidian.md/help/Embeds/Embed+files>
- 核心插件约 30 个：文件浏览器、搜索、快速切换、图谱、反向链接、标签视图、属性视图、大纲、书签、工作区、模板、日记、唯一笔记、Canvas、Bases、幻灯片、录音机、Importer、文件恢复、页面预览、命令面板、斜杠命令、笔记组合器等。来源：<https://obsidian.md/help/Plugins>

### 2.2 链接、图谱与视图

- `[[笔记名]]` 双链，可指向尚不存在的笔记，`|` 后可写显示文本。来源：<https://obsidian.md/help/link-notes>
- 反向链接面板同时展示入链与「未链接提及」。来源：<https://obsidian.md/help/Plugins/Backlinks>
- 关系图谱提供全局/局部视图；页面预览可悬停查看目标笔记。来源：<https://obsidian.md/help/Plugins/Graph+view>、<https://obsidian.md/help/Plugins/Page+preview>
- Canvas 是无限画布，用于研究、头脑风暴、画图与排版。来源：<https://obsidian.md/help/Plugins/Canvas>
- Bases 把文件与属性做成数据库式视图：表格、列表、卡片、看板、地图；支持公式/函数、排序、筛选；可保存为 `.base` 文件或嵌入代码块。来源：<https://obsidian.md/help/bases>

### 2.3 搜索语法（官方确认）

- 默认多词 AND，支持 `OR`、括号分组、`"精确短语"`、`-排除`、`[属性:值]`、`/正则/`。
- 操作符：`file:`、`path:`、`content:`、`match-case:`/`ignore-case:`、`tag:`、`line:`、`block:`、`section:`、`task:`/`task-todo:`/`task-done:`，并支持嵌套查询。
- 结果可按文件名/修改时间/创建时间排序；`query` 代码块可把搜索结果嵌入笔记（Publish 不支持嵌入结果）。
- 来源：<https://obsidian.md/help/Plugins/Search>

### 2.4 同步、发布与服务

- Sync：跨设备同步，AES-256 端到端加密、选择性同步、共享库协作、版本历史。来源：<https://obsidian.md/sync>、<https://obsidian.md/security>
- Sync 套餐（官方定价页与 Sync 页）：Standard $4/用户/月（年付，月付 $5），1 个库、1 GB、单文件 5 MB、历史 1 个月；Plus $8/用户/月（年付，月付 $10），10 个库、10 GB、单文件 200 MB、历史 12 个月，可升级到 100 GB。来源：<https://obsidian.md/sync>、<https://obsidian.md/pricing>（注：另一个官方帮助页未列出配额，存在信息分散，以 Sync 页为准）
- Publish：把笔记发布为网站/wiki/文档，支持自定义主题、图谱与全文搜索；$8/站点/月（年付，月付 $10）。来源：<https://obsidian.md/publish>、<https://obsidian.md/pricing>
- 免费版：应用本体免费、官方称「Free without limits」、无需注册；Sync/Publish 为付费附加。Catalyst $25 一次性；Commercial 许可 $50/用户/年。来源：<https://obsidian.md/pricing>
- 多端：桌面、移动、CLI、Web Clipper。来源：<https://obsidian.md/download>、<https://obsidian.md/clipper>、<https://obsidian.md/help/>

### 2.5 扩展与恢复

- 社区插件与主题数量庞大，插件基于官方 TypeScript API；官方提示第三方插件需自行评估安全与兼容性，移动端并非全部可用。来源：<https://obsidian.md/help/Extending+Obsidian/Community+plugins>、<https://community.obsidian.md>
- File recovery 核心插件周期性保存快照并可恢复。来源：<https://obsidian.md/help/Plugins/File+recovery>
- 导入由 Importer 插件负责；官方没有独立「导出」帮助页，因为数据本身就是本地 Markdown 文件。来源：<https://obsidian.md/help/Plugins/Importer>

## 三、Notion 功能要点（官方一手）

### 3.1 内容模型与编辑

- 页面由可拖拽、可转换类型的块组成；页面可嵌套子页面；页面可设图标与封面。来源：<https://www.notion.com/help/customize-and-style-your-content>、<https://www.notion.com/help/pages-and-blocks>、<https://www.notion.com/help/guides/page-icons-and-covers>
- 支持页面链接与反向链接、数学公式块、图片/文件/媒体块、代码块（含 Mermaid）、Callout、嵌入。来源：<https://www.notion.com/help/create-links-and-backlinks>、<https://www.notion.com/help/math-equations>、<https://www.notion.com/help/images-files-and-media>、<https://www.notion.com/help/code-blocks>、<https://www.notion.com/help/callouts>、<https://www.notion.com/help/embeds>
- Synced blocks：同一块在多处复用，任一实例修改会同步到所有副本；需要原页面权限；超过 10 个副本时「Unsync all」或删除原块会移除全部副本且 Undo 无法恢复。来源：<https://www.notion.com/help/synced-blocks>
- 删除内容可恢复。来源：<https://www.notion.com/help/duplicate-delete-and-restore-content>

### 3.2 数据库（核心差异点）

- 数据库是带属性的页面集合，每条记录本身就是一个页面。来源：<https://www.notion.com/help/intro-to-databases>
- 属性支持文本、数字、选择、日期、人员、文件等类型；支持 Relations 与 Rollups 跨库关联与聚合。来源：<https://www.notion.com/help/guides/database-properties-help-organize-your-teams-information>、<https://www.notion.com/help/relations-and-rollups>
- Formulas 提供完整函数语法；数据库可保存模板。来源：<https://www.notion.com/help/formulas>、<https://www.notion.com/help/formula-syntax>、<https://www.notion.com/help/database-templates>
- 视图：表格、看板、画廊、日历、时间线、仪表盘、列表；视图支持筛选、排序、分组。来源：<https://www.notion.com/help/tables>、<https://www.notion.com/help/boards>、<https://www.notion.com/help/galleries>、<https://www.notion.com/help/calendars>、<https://www.notion.com/help/guides/timeline-view-unlocks-high-output-planning-for-your-team>、<https://www.notion.com/help/dashboards>、<https://www.notion.com/help/lists>、<https://www.notion.com/help/views-filters-and-sorts>
- 任务支持子项与依赖关系。来源：<https://www.notion.com/help/tasks-and-dependencies>
- 图表（Charts）从 Plus 起提供；表单 Free 为基础、Plus 可自定义、Business 起支持条件逻辑。来源：<https://www.notion.com/pricing>

### 3.3 协作、分享与站点

- 实时多人协作、评论/@提及/提醒、成员/访客/群组、团队空间。来源：<https://www.notion.com/help/category/sharing-and-collaboration>、<https://www.notion.com/help/comments-mentions-and-reminders>、<https://www.notion.com/help/add-members-admins-guests-and-groups>、<https://www.notion.com/help/create-and-manage-groups>、<https://www.notion.com/help/intro-to-teamspaces>
- 页面权限覆盖 Full access / Can edit / Can comment / Can view；公开链接可设过期；数据库页级权限需 Business/Enterprise。来源：<https://www.notion.com/help/sharing-and-permissions>、<https://www.notion.com/pricing>
- Notion Sites 可把页面发布为网站，支持自定义域名与外观；当前不支持密码保护。来源：<https://www.notion.com/help/public-pages-and-web-publishing>、<https://www.notion.com/help/connect-a-custom-domain-with-notion-sites>、<https://www.notion.com/help/category/notion-sites>

### 3.4 AI 与 Agent

- Notion AI 提供工作区搜索、问答与写作；Notion Agent 为工作区内智能代理；支持 Skills、MCP、AI 图片生成/编辑。来源：<https://www.notion.com/help/notion-ai-faqs>、<https://www.notion.com/help/notion-agent>、<https://www.notion.com/help/create-and-manage-skills>、<https://www.notion.com/help/notion-mcp>、<https://www.notion.com/help/create-and-edit-images-with-notion-ai>
- Enterprise Search、AI Connectors、Notetaker、Custom/External Agents（Claude、Cursor 接入 Beta）为官方分类。来源：<https://www.notion.com/help/enterprise-search>、<https://www.notion.com/help/category/notion-ai-connectors>、<https://www.notion.com/help/category/notion-notetaker>、<https://www.notion.com/help/category/custom-agents>、<https://www.notion.com/help/category/external-agents>、<https://www.notion.com/help/use-claude-agents-in-notion>、<https://www.notion.com/help/connect-cursor-to-notion>

### 3.5 离线、版本历史与限制

- 离线：官方指南称所有用户都能在桌面/移动端离线查看、编辑和创建页面，按设备下载；数据库仅自动下载前 50 行，内联数据库为首个视图前 50 页；嵌入/表单/按钮离线不可用；文本修改自动合并，图片等非文本修改可能需人工检查；离线时不能分享或改权限。来源：<https://www.notion.com/help/guides/working-offline-in-notion-everything-you-need-to-know>
- 版本历史：Free 7 天、Plus 30 天、Business 90 天、Enterprise 自定义。来源：<https://www.notion.com/pricing>
- 导入：通用导入，并支持 Confluence / Asana / Monday.com；导出：Markdown & CSV、HTML、PDF。数据库只导出当前/默认视图，表单不可导出；Markdown 中 callout 会变成 HTML；仅 HTML 导出保留评论；PDF 导出子页需 Business/Enterprise；整库导出链接 7 天过期、可能耗时 30 小时，官方明确不是可原地恢复的备份。来源：<https://www.notion.com/help/import-data-into-notion>、<https://www.notion.com/help/import-from-confluence>、<https://www.notion.com/help/asana>、<https://www.notion.com/help/monday>、<https://www.notion.com/help/export-your-content>、<https://www.notion.com/help/back-up-your-data>
- API/集成：官方 API 可读写页面与数据库，集成只能访问被显式连接的内容；数据库 automations 分套餐。来源：<https://www.notion.com/help/create-integrations-with-the-notion-api>、<https://www.notion.com/help/database-automations>

### 3.6 价格与硬限制（官方定价页）

- Free：0 元；单文件 5 MB、工作区 512 MB、页面历史 7 天、10 个访客、1 个 notion.site 域名、基础按钮/表单、AI 有限试用、AI 数据保留 30 天。
- Plus：$12/人/月（月付）或 $10/人/月（年付）；单文件 5 GB、256 GB + 5 GB/席位、历史 30 天、自定义自动化与表单、图表、5 个站点域名、离线自选页面。
- Business：$24/人/月（月付）或 $20/人/月（年付）；单文件 5 GB、512 GB + 10 GB/席位、历史 90 天、每席位每月 1,500 standard + 500 select AI credits、离线自动下载、Agent/Custom Agents/Notetaker/Enterprise Search Beta、SAML SSO。
- Enterprise：定制报价；零数据保留、SCIM、审计日志、DLP/SIEM、自定义 AI 额度。
- 学生/教育免费（Plus 限 1 名成员）；自定义域名 $8/域名/月（年付）或 $10（月付）；访客免费，Free 上限 10 人。
- 来源：<https://www.notion.com/pricing>

## 四、各自最强项

### Obsidian

1. 数据主权：本地纯文本 Markdown、离线可用、几乎无锁定。来源：<https://obsidian.md/>
2. 知识网络：双链 + 未链接提及 + 全局/局部图谱 + 页面预览。来源：<https://obsidian.md/help/Plugins/Backlinks>、<https://obsidian.md/help/Plugins/Graph+view>
3. Bases：用属性直接生成数据库式视图，数据仍在本地。来源：<https://obsidian.md/help/bases>
4. 扩展生态：约 30 个核心插件 + 数千社区插件/主题。来源：<https://community.obsidian.md>
5. 一体化服务：端到端加密 Sync、Publish 建站、Web Clipper、桌面/移动/CLI。来源：<https://obsidian.md/sync>、<https://obsidian.md/publish>、<https://obsidian.md/pricing>

### Notion

1. 块 + 页面 + 数据库记录统一抽象，记录即页面。来源：<https://www.notion.com/help/intro-to-databases>
2. 同一数据集多视图切换与 Relations/Rollups/Formulas 计算。来源：<https://www.notion.com/help/category/database-views>、<https://www.notion.com/help/relations-and-rollups>
3. 实时协作、细粒度权限、团队空间。来源：<https://www.notion.com/help/sharing-and-permissions>
4. Notion Sites 一键发布并支持自定义域名。来源：<https://www.notion.com/help/public-pages-and-web-publishing>
5. AI/Agent/MCP 深度嵌入工作区。来源：<https://www.notion.com/help/notion-agent>、<https://www.notion.com/help/notion-mcp>

## 五、对听雨工作台的启示（候选，未拍板）

结合听雨工作台「本地单用户、离线优先、个人自用」的定位：

### 5.1 低成本高价值（更贴合现状）

| 候选 | 参考来源 | 与现状的关系 |
|---|---|---|
| 自定义属性（frontmatter）编辑 + 属性筛选 | Obsidian Properties | 已有固定 frontmatter，可扩展为任意键值 |
| 模板与日记 | Obsidian Templates / Daily notes | 全新，但可基于现有笔记创建流程 |
| 任务清单（- [ ]）与任务聚合视图 | Obsidian `task:` 搜索 / Notion 任务 | 需要编辑器扩展 + 检索 |
| 搜索语法增强（tag:/path:/正则/排除） | Obsidian Search | 现有子串搜索的升级 |
| 笔记历史快照与恢复 | Obsidian File recovery | 与现有自动保存互补 |
| 未链接提及 | Obsidian Backlinks | 在现有反向链接上扩展 |
| 笔记文件夹/层级 | Obsidian 文件浏览器 | 现在只有平铺列表 |

### 5.2 中成本（需要新视图或新数据模型）

| 候选 | 参考来源 | 说明 |
|---|---|---|
| 属性数据库视图（表格/看板） | Obsidian Bases / Notion 数据库 | 需要属性查询层与视图组件 |
| Canvas 白板 | Obsidian Canvas | 独立画布文件与渲染器 |
| Markdown 文件夹导入/导出 | Obsidian Importer / Notion 导出 | 迁移与备份能力 |
| 附件管理与未引用清理 | Obsidian 附件模型 | 媒体库已有删除引用检查，可延伸到笔记附件 |

### 5.3 高成本 / 与定位冲突（暂不建议）

- 实时协作、云同步、公开发布站点、AI 助手：与「本地单用户、离线」定位冲突，且成本高。
- 插件市场：听雨工作台已有自有插件体系，但面向个人使用，无需对标数千插件生态。

## 六、未查清缺口

- Notion 的 API 速率限制、块数/页面数硬上限：官方帮助未给出可复核数值。
- Notion 离线指南中「自动下载」适用套餐表述前后不一致（Business/Enterprise vs Plus/Business/Enterprise），以官方页面为准并标注不确定。
- Obsidian 官方未提供独立「导出」帮助页；导出能力以其文件格式本身为准。
- Obsidian 本地 vault 的规模上限、插件安全模型细节：官方未给出数值。
- Obsidian Sync 配额在定价页与 Sync 页信息分散，本文采用 Sync 页数值，置信度中。

## 七、一手出处清单

访问日期均为 2026-12-07。

Obsidian：
- <https://obsidian.md/>、<https://obsidian.md/download>、<https://obsidian.md/pricing>、<https://obsidian.md/sync>、<https://obsidian.md/publish>、<https://obsidian.md/clipper>、<https://obsidian.md/security>
- <https://obsidian.md/help/>、<https://obsidian.md/help/Plugins>、<https://obsidian.md/help/Plugins/Search>、<https://obsidian.md/help/Plugins/Backlinks>、<https://obsidian.md/help/Plugins/Graph+view>、<https://obsidian.md/help/Plugins/Canvas>、<https://obsidian.md/help/bases>、<https://obsidian.md/help/Plugins/Properties+view>、<https://obsidian.md/help/Plugins/File+recovery>、<https://obsidian.md/help/Plugins/Importer>、<https://obsidian.md/help/Editing+and+formatting/Advanced+formatting+syntax>、<https://obsidian.md/help/Embeds/Embed+files>、<https://obsidian.md/help/link-notes>、<https://obsidian.md/help/Extending+Obsidian/Community+plugins>
- <https://community.obsidian.md>、<https://community.obsidian.md/plugins>、<https://community.obsidian.md/themes>、<https://docs.obsidian.md/>

Notion：
- <https://www.notion.com/help>、<https://www.notion.com/pricing>、<https://www.notion.com/security>
- <https://www.notion.com/help/pages-and-blocks>、<https://www.notion.com/help/customize-and-style-your-content>、<https://www.notion.com/help/create-links-and-backlinks>、<https://www.notion.com/help/synced-blocks>、<https://www.notion.com/help/images-files-and-media>、<https://www.notion.com/help/math-equations>、<https://www.notion.com/help/code-blocks>、<https://www.notion.com/help/callouts>、<https://www.notion.com/help/embeds>
- <https://www.notion.com/help/intro-to-databases>、<https://www.notion.com/help/relations-and-rollups>、<https://www.notion.com/help/formulas>、<https://www.notion.com/help/formula-syntax>、<https://www.notion.com/help/database-templates>、<https://www.notion.com/help/views-filters-and-sorts>、<https://www.notion.com/help/tables>、<https://www.notion.com/help/boards>、<https://www.notion.com/help/galleries>、<https://www.notion.com/help/calendars>、<https://www.notion.com/help/dashboards>、<https://www.notion.com/help/lists>、<https://www.notion.com/help/tasks-and-dependencies>
- <https://www.notion.com/help/sharing-and-permissions>、<https://www.notion.com/help/public-pages-and-web-publishing>、<https://www.notion.com/help/connect-a-custom-domain-with-notion-sites>、<https://www.notion.com/help/comments-mentions-and-reminders>、<https://www.notion.com/help/intro-to-teamspaces>
- <https://www.notion.com/help/notion-ai-faqs>、<https://www.notion.com/help/notion-agent>、<https://www.notion.com/help/notion-mcp>、<https://www.notion.com/help/create-and-manage-skills>、<https://www.notion.com/help/category/external-agents>
- <https://www.notion.com/help/import-data-into-notion>、<https://www.notion.com/help/export-your-content>、<https://www.notion.com/help/back-up-your-data>、<https://www.notion.com/help/guides/working-offline-in-notion-everything-you-need-to-know>、<https://www.notion.com/help/create-integrations-with-the-notion-api>
