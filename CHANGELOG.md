# 更新日志

版本号使用时间样式：`vYYYY.MM.DD.N`，同一天第 N 个版本由脚本自动计算。格式参考 Keep a Changelog，按版本倒序记录，已发布版本不覆盖。

## [Unreleased]

### 优化

- 笔记正文输入时只刷新大纲面板，侧边栏与编辑区不再跟随每次输入整树重渲
- 笔记与媒体插件共用一份 iframe RPC、基础样式与弹层行为（对话框语义、Esc 关闭）
- 批量删除媒体时只扫描一次笔记，不再逐项重复读取引用
- 媒体列表快速切换筛选只采纳最后一次结果；标签选项改用摘要接口
- 没有缩略图的视频滚动到附近才加载元数据，媒体网格与卡片减少重渲染
- 笔记列表分块并发读取元数据，大库加载更快
- profile 与插件补丁改为原子写入，降低异常中断留下半截文件的风险
- release 脚本先完成全部校验再改写版本号，失败不再留下脏工作区
- 媒体导入接口增加 base64 长度上限

### 修复

- UI 插件不再被误当作宿主机插件加载，启动时不再产生错误诊断

### 变更

- 媒体功能包目录 `bundles/media-poc` 改名为 `bundles/media`；旧 profile 里的 `media-poc` 启用状态会自动映射，无需重新启用

## [v2026.12.07.2] - 2026-12-07

### 新增

- 笔记支持把图片文件拖进编辑器：自动存入图片库并插入到拖动位置
- 笔记自定义属性：在 frontmatter 中编辑键值，并按属性键/值筛选笔记
- 笔记模板与日记：模板管理、从模板新建、`{{date}}`/`{{time}}`/`{{title}}` 占位符，一键打开当天日记
- 笔记任务清单：`- [ ]` / `- [x]` 聚合到侧边栏待办面板，勾选会同步改写 Markdown
- 笔记搜索语法：支持 `"短语"`、`-排除`、`tag:`、`title:`/`path:`、`[属性:值]` 与 `/正则/`
- 笔记反向链接下方新增「未链接提及」，列出正文提到标题但未加双链的笔记
- 笔记历史快照：最多每 5 分钟一份、保留 7 天，工具条可查看并整份恢复（标题/标签/属性/正文）
- 笔记视图：侧边栏「视图」打开属性表格/看板；表格支持排序、筛选与内联编辑属性，看板按属性分组
- 看板支持卡片内联修改分组值，并可拖拽卡片换列（拖到「未设置」即删除属性）

### 修复

- 笔记表格内联编辑改为宿主原子更新单个属性，避免读整篇再写回覆盖并发改动
- 勾选当前笔记的任务时原位更新编辑器，不再重载丢失焦点
- 删除笔记时同步清理该笔记的历史快照
- 搜索正则支持 `/pattern/i` 大小写开关；视图筛选与看板分组统一大小写处理

### 移除

- 删除示例功能包 `example-ping` / `example-shared`，以及 ping、greeter、示例 UI、echo worker 四个演示插件
- 移除设置页「开发调试」面板与对应调试方法（`app.ping` / `app.greet` / `worker.echo` / `worker.crash`）

## [v2026.12.07.1] - 2026-12-07

### 新增

- 图片/视频库：全屏灯箱，支持左右切换与 Esc 关闭
- 图片/视频库：批量选择后加标签、收藏/取消收藏、删除（删除前二次确认，沿用笔记引用检查，被引用项跳过并提示）
- 图片/视频库：标签管理，支持汇总计数、重命名（合并到已有标签）与删除
- 图片/视频库：按导入时间、名称、大小排序
- 媒体详情：打开所在文件夹、复制路径、用系统程序打开

### 变更

- 笔记数据层加入内存缓存：列表/搜索/双链按文件修改时间增量读取，保存与删除即时失效，减少重复全量读盘
- 笔记界面在无搜索条件时只做一次列表查询
- 笔记/图片/视频 iframe 常驻：切换到工作台或设置后不再卸载重载，切回即时恢复
- 媒体库：导入时生成图片/视频缩略图，网格与笔记选择器改用缩略图；视频卡显示封面与时长
- 插件配置持久化：`configService` 写入 `data/<插件id>/config.json`，防抖原子写、重启可恢复
- 内部重构：新增 `@workbench/storage` 工具包（插件数据目录、原子写、SQLite 迁移、JSON 存储、路径校验），笔记/媒体/插件配置已迁移，磁盘格式不变
- 新增 `workbench.storage` 跨插件 KV 服务：按命名空间隔离、JSON 值上限 1MB；暂无插件使用
- 内部重构：拆分笔记存储为 `notes-format` / `notes-cache` / `notes-store` 三个模块，主文件回到 400 行内（无行为变化）

### 修复

- 修复 E2E 在本机 pnpm 环境因 `.bin` shim 造成 Playwright 模块重复实例、测试无法收集的问题（`test:e2e` 改为直接调用 cli.js）
- 修复笔记插入视频的 E2E 偶发断言（补充等待视频落盘的轮询）

## [v2026.12.06.7] - 2026-12-06

### 新增

- 笔记支持 `[[笔记标题]]` 双链：编辑器内可直接点击跳转，笔记下方显示反向链接与链接到；目标笔记不存在时可一键新建
- 笔记大纲面板：从正文标题生成目录，可点击跳转，支持显示/隐藏并记住状态
- 媒体库：图片库、视频库两个独立入口，共用 SQLite 索引与本地读取协议；网格浏览、导入、搜索、标签、收藏、详情编辑
- 视频播放：支持本地流式播放与拖动进度
- 笔记插入媒体：从图片/视频库选择插入；视频以卡片形式点击预览播放；粘贴截图自动入库并插入图片
- 删除媒体时检查笔记引用，被引用时二次确认

## [v2026.12.06.6] - 2026-12-06

### 变更

- 安装包精简：构建期依赖不再打入安装包，仅保留中文语言包（安装包约 126MB → 111MB）
- 发版准备提速：CI 直接使用运行器预装的 Node 24，减少下载等待

## [v2026.12.06.5] - 2026-12-06

### 新增

- 笔记插件：本地 Markdown、WYSIWYG（Milkdown Crepe）、标签、搜索、自动保存
- `notes` 功能包：`notes-store` 宿主存储插件 + `notes-ui` 界面插件

### 变更

- 侧边栏新增「笔记」导航入口，并支持一键收起为图标栏（状态本地记忆）
- 工作台首页移除「快捷入口」，保留运行状态与插件概览
- 插件页移除重复的插件列表，多个插件界面时改为页面右上角下拉切换
- Release 工作流缓存 Electron 与 electron-builder 工具，缩短云端打包时间

### 修复

- 笔记自动保存：保存过程中继续输入再切换笔记不再丢失最后一次修改；切换插件或隐藏窗口前会先落盘
- 笔记文件解析：兼容 UTF-8 BOM，正文以 `---` 开头或 frontmatter 解析失败时不再被误删；保留自定义 frontmatter 字段

### 安全

- 插件界面调用宿主方法增加白名单，UI 插件只能调用 bundle 中声明的方法
- 插件 iframe 禁止跳转到自定义协议以外的地址；插件资源按扩展名返回 `Content-Type` 并禁止 MIME 嗅探

## [v2026.12.06.4] - 2026-12-06

### 变更

- 移除独立标题栏，窗口控制移到右上角，页面顶部兼作拖动区

## [v2026.12.06.3] - 2026-12-06

### 新增

- 接入 `lucide-react` 图标库，统一导航、状态与操作图标

### 变更

- UI 改为 Windows Fluent 浅色布局：自定义标题栏与窗口控制、左侧导航、全宽内容区
- 工作台首页改为快捷入口、运行状态与插件概览；调试按钮收进设置页「开发调试」
- 插件页改为全高工作区，插件 iframe 不再固定在 220px 卡片内
- 设置页改为分组卡片与开关，应用更新、功能包、插件、运行状态分区展示

## [v2026.12.06.2] - 2026-12-06

### 新增

- 应用自动更新（`electron-updater`）：安装版启动 5 秒后自动检查 GitHub Release
- 设置页「应用更新」：显示当前版本、检查更新、下载进度、重启并安装
- 更新 IPC 通过 preload 白名单暴露，主进程校验 senderFrame
- Release 工作流上传 `latest.yml`，供客户端发现新版本

### 修复

- 修复安装包未包含运行依赖（`zod`、`electron-updater` 等）导致脱离开发目录后启动报错
- 宿主进程内联 `yaml`，不再依赖外部 `node_modules`

## [v2026.12.06.1] - 2026-12-06

### 新增

- 项目工作流与治理文件：Git、版本脚本、CHANGELOG、发版指南、CI 与 Release 工作流
- L3 架构规格 v3 与两份技术调研报告
- M0 脚手架：pnpm workspace、Host/Web tsconfig、electron-vite、React、ESLint、Vitest
- M0.5 垂直切片：Electron main → desktop-host（Cordis）→ 插件 → renderer，以及自定义协议下 iframe 插件通信
- Playwright Electron E2E：验证「界面 → 主进程 → 宿主 → 插件」整条链
- Windows NSIS 安装包构建（electron-builder），产物输出到 `release/`
- M1：bundle/patch 加载器（显式 `insert`、按 id 覆盖 config/disabled、重复 id 与未知 id 诊断）
- desktop-host 通过 bundle 加载插件，并向插件提供 `logger`、`configService` 内置服务
- 示例 bundle `bundles/example-ping/workbench.patch.yml`
- M2：profile 的 bundle 选择持久化到用户目录 `package.json`
- 插件启用/禁用写回 `workbench.patch.yml`（按 id upsert override）
- 设置页展示功能包与插件列表，开关即时保存并提示“重启后生效”
- M2.5：跨 bundle 共享插件去重（同 id 同名只加载一次，记录引用来源）
- 插件服务注册表：插件可 `provideService` / `getService`，缺失服务时记录可读诊断
- 示例双插件 bundle：`ping`（service）+ `greeter`（consumer），并新增复用 ping 的 `example-shared` bundle
- M3：界面增加「工作台 / 插件 / 设置」三页导航
- 插件 UI 贡献点：bundle row 可声明 `ui.entry` / `ui.title`，界面按插件 id 动态加载独立源 iframe
- 示例 UI 插件 `demo`，可在插件页切换与调用；设置页继续管理 bundle/插件
- M4：worker 插件以独立 Node 进程运行（`child_process.fork`），JSON-RPC 调用
- worker 崩溃后自动重启（默认最多 3 次），pending 请求立即 reject
- 示例 `echo-worker`：`worker.echo` / `worker.crash`，界面可验证崩溃重启
- M5：应用图标 `assets/icon.png`，安装包内附 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`
- 新增干净 Windows 发版检查清单 `docs/release-checklist.md`

### 变更

- 许可证由 MIT 改为 `AGPL-3.0-only`（最严格的主流开源 copyleft）

### 修复

- 修复 desktop-host 启动前退出/超时导致 Promise 永久挂起，并在退出时清理 pending 请求
- 修复 Cordis 适配层 handler 未随 dispose 释放、加载失败泄漏 handler
- 修复自定义协议 `workbench-plugin://` 的 `..` hostname 可越出插件目录
- 修复 CI 使用 `pnpm -r` 在无 workspace 包时空跑；改为显式根脚本
- 主进程 IPC 增加 senderFrame 校验；宿主 shutdown 增加 try/finally

### 移除

- 无
