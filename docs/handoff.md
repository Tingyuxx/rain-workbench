# 项目交接

- 最后更新：2026-12-06
- 对应版本：`v2026.12.06.7`（package `2026.12.6-7`）
- 对应提交：`69a2f26`
- 仓库：<https://github.com/Tingyuxx/rain-workbench>（公开）

## 一、当前状态

Windows 个人自用「功能聚合型」桌面工作台，Electron + Cordis，薄内核 + 功能包（bundle）+ 插件（host / worker / ui）。

已上线可用：

- 工作台首页：运行状态、插件概览
- 侧边栏：工作台 / 笔记 / 图片 / 视频 / 插件 / 设置，可收起为图标栏
- 笔记：本地 Markdown、WYSIWYG（Milkdown Crepe）、标签、搜索、自动保存、`[[双链]]`、反向链接、大纲
- 图片库 / 视频库：导入、网格、搜索、标签、收藏、详情编辑、视频播放与拖动、删除引用检查
- 媒体缩略图：导入时生成图片/视频小图，网格与笔记选择器使用；视频卡显示封面与时长
- 笔记与媒体：从媒体库插入图片/视频、视频卡片预览、粘贴截图自动入库
- 应用更新：electron-updater，安装版启动自动检查 GitHub Release

## 二、目录地图

| 路径 | 作用 |
|---|---|
| `apps/desktop/src/main/` | Electron 主进程：窗口、IPC、插件协议、`workbench-media://`、更新 |
| `apps/desktop/src/preload/` | preload 白名单桥 |
| `apps/desktop-host/src/` | 纯 Node 宿主：内核、bundle 装配、RPC 路由、插件实现 |
| `apps/web/src/` | 主界面 React（侧边栏、工作台、插件页、设置页） |
| `apps/notes-ui/src/` | 笔记 UI 插件（独立 Vite 应用，构建进插件资源目录） |
| `apps/media-ui/src/` | 图片/视频 UI 插件（同一套代码，按 build mode 输出两份） |
| `packages/` | kernel、app-boot、ipc、storage、shared 等基础设施 |
| `bundles/notes/` | 笔记功能包：`notes-store` + `notes-ui` |
| `bundles/media-poc/` | 媒体功能包：`media-store` + 图片/视频 UI（目录名是历史遗留，见「已知问题」） |
| `bundles/example-*` | 示例功能包 |
| `tests/host/` | 宿主/纯逻辑单测（Vitest） |
| `tests/e2e/` | Playwright Electron 端到端 |
| `tests/fixtures/` | E2E 样本（`flower.mp4` 为 MDN CC0 示例视频） |
| `docs/specs/` | 架构与功能规格 |
| `docs/research/` | 外部调研报告 |

## 三、数据位置

安装版与开发版共用同一 profile：

```text
%APPDATA%/tingyu-workbench/profile/
  data/notes-store/notes/<uuid>.md          # 笔记，frontmatter + Markdown
  data/<插件id>/config.json                 # 插件配置（使用 configService 的插件）
  data/_shared/storage.db                   # 跨插件 KV（workbench.storage 服务）
  data/media-store/media/
    images/YYYY/MM/<uuid>-<原名>.<ext>
    videos/YYYY/MM/<uuid>-<原名>.<ext>
    thumbs/images/<uuid>.jpg                 # 图片缩略图
    thumbs/videos/<uuid>.jpg                 # 视频封面
    media.db                                # SQLite 媒体索引
```

- 备份整个 `profile/` 即可包含笔记与媒体。
- 媒体删除前会扫描笔记正文中的媒体 URL，被引用时要求二次确认。
- 媒体文件不复制进笔记；笔记只保存 `workbench-media://asset/...` 引用。

## 四、常用命令

```sh
pnpm install
pnpm dev                 # 构建宿主/笔记 UI/媒体 UI，然后启动 Electron
pnpm typecheck:host
pnpm typecheck:web
pnpm lint
pnpm test --run
pnpm test:e2e            # 内部先 pnpm build
pnpm package:win         # 本地 NSIS 安装包（约 1-1.5 分钟）
```

门禁顺序：

```sh
pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run
pnpm test:e2e
pnpm package:win         # 改动打包/依赖/协议时必做
```

日常提交按 `AGENTS.md` 的「测试范围选择」只跑快测 + 相关 E2E；全量 E2E 在发版前跑（3 workers 并行，约 40 秒）。

## 五、发版流程

1. 工作区干净；`CHANGELOG.md` 的 `## [Unreleased]` 写好本次变更。
2. 门禁通过（按改动范围至少快测 + E2E）。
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

## 六、最近提交

```text
69a2f26 chore(release): v2026.12.06.7
6b42583 docs: 整理本次发版更新日志
9b904dd feat(notes): 从媒体库插入图片/视频与粘贴截图入库
cdbeb3c feat(media): 视频库 M2 与图片/视频双界面
8e8ff26 feat(media): 图片库 M1 与媒体搜索/标签/引用检查
2542637 feat(media): 媒体库 PoC 与图片/视频方案规格
c7e0427 docs: 调研开源媒体库并给出图片/视频方案
46349d6 feat(notes): 增加大纲面板与标题跳转
65f2f2b feat(notes): 支持 [[标题]] 双链与反向链接
```

## 七、待办与优先级

### 媒体库

1. **导出笔记时打包引用媒体**（规格 M3 剩余项）——否则离开工作台后媒体断链。
2. **大文件流式导入**——现在 base64 上限 200MB。
3. **bundle 目录改名**：`bundles/media-poc` → `bundles/media`，并处理旧 profile 的启用状态。
4. 视频全格式：目前只保证 Chromium 能播放的 MP4/WebM 等；MKV/HEVC 需转码。
5. 缩略图旧资产回填：现只对新导入生成；以后若有大量旧媒体可加一次性重建。

### 笔记（Obsidian 调研建议）

6. 快速切换（Ctrl+O 模糊搜标题、无结果新建）
7. 未链接提及（正文出现当前标题但没加 `[[ ]]`）
8. 文件快照恢复（定时版本，误删/写坏可还原）
9. 模板 + 日记
10. 搜索语法增强（精确短语、标签、路径、属性）
11. 属性面板、书签；更远的 Bases / 图谱 / 画布

## 八、已知问题与开发陷阱

1. **`node:sqlite` 不能直接 import**：esbuild 会把 `node:sqlite` 误写成第三方 `sqlite`。宿主里使用
   `process.getBuiltinModule('node:sqlite')`，不要改回静态 import。
2. **Vite 偶发缓存旧模块**：快速连续修改后页面不更新，先重启 `pnpm dev`，不要怀疑代码。
3. **bundle 启用状态持久化**：profile 里保存了启用的 bundle；新增 bundle 不会自动出现在旧 profile，需要在设置里启用。
4. **媒体协议**：`workbench-media://` 注册了 `stream`，视频拖动依赖 Range 206；改动协议或 CSP 后必须跑媒体 E2E。
5. **iframe 权限**：UI 插件只能调用 bundle 中声明的 `methods`；新增 RPC 时同时改 bundle 白名单，否则报 `method not allowed`。
6. **媒体 bundle 目录名仍是 `media-poc`**：显示名已经是「媒体库」，只是历史目录名，改名时注意 profile 中记录的是 bundle id。
7. **E2E 数据隔离**：每个 E2E 用独立 profile；视频测试依赖 `tests/fixtures/flower.mp4`。
8. **SQLite 文件句柄**：测试里删除临时目录前要先 `store.close()`，Windows 上否则会占用文件。
9. **自动保存防抖**：Crepe 的 `markdownUpdated` 有约 200ms 防抖；笔记切换/点击链接前通过 `editorRef.flush()` 主动取最新 Markdown。
10. **发布耗时**：云端约 2 分钟，其中打包约 1 分钟；安装包约 115MB，压缩 Electron 本体是主要成本。
11. **Playwright 与 pnpm shim**：含中文的路径下，`pnpm` 生成的 `.bin/playwright` shim 会让 Playwright 出现双模块实例，测试加载即报 `No tests found`。`test:e2e` 已改为 `node node_modules/@playwright/test/cli.js test` 绕过，不要改回 `playwright test`。
12. **视频缩略图依赖 blob**：导入时用 `<video>` 抓帧需要 blob URL，插件页 CSP 的 `media-src` 必须保留 `blob:`，否则视频导入没有封面（图片走 data URL，不需要 `img-src blob:`）。
13. **宿主持久化统一入口**：新插件写数据请用 `@workbench/storage` 的 `pluginDataDir` / `atomicWriteFile` / `openDatabase` / `JsonStore`；SQLite 迁移用 `PRAGMA user_version` 顺序迁移，不要再手写临时文件或直接 `new DatabaseSync`。跨插件小数据走 `workbench.storage` 服务（`config.getService(SHARED_STORAGE_SERVICE)`）；worker 插件暂不可用；`_shared` 为保留插件 id。

## 九、接手检查清单

- [ ] `pnpm install` 成功
- [ ] `pnpm dev` 能打开窗口，侧边栏有笔记/图片/视频
- [ ] `pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run` 通过
- [ ] `pnpm test:e2e` 通过
- [ ] 阅读 `docs/specs/2026-12-06-media-library.md` 与 `docs/specs/2026-12-06-notes-plugin.md`
- [ ] 确认 `CHANGELOG.md` 的 `## [Unreleased]` 状态
- [ ] 修改高风险目录前先看 `AGENTS.md` 的红线与禁改目录
