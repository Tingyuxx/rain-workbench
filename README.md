# 听雨工作台

Windows 个人自用的「功能聚合型」桌面工作台。薄内核 + 插件 + 功能包（bundle），功能按需添加；大型功能可以是由多个插件组成的 bundle。

## 已有功能

- **工作台首页**：今日概览（未完成任务 / 最近笔记 / 常用站点 / 最近媒体 / 今日打卡）、运行状态、插件概览
- **笔记**：本地 Markdown、所见即所得编辑、标签、搜索语法、双链与反向链接、大纲、模板与日记、任务清单、历史快照、属性表格与看板
- **图片库 / 视频库**：导入、缩略图、搜索、标签、收藏、批量操作、灯箱、视频播放
- **网址导航**：分组与站点管理、favicon 缓存、跨组拖拽、在线状态、本地程序/文件夹启动
- **打卡**：清爽卡片今日清单、12 周热力图补卡、月报
- **财务**：账户与净资产、快速记账、月报与趋势、账单日历、CSV 导入
- **AI**：OpenAI 兼容模型配置、一键连通测试、流式多轮对话与会话保存（工具调用尚未接入）
- **设置与更新**：功能包/插件启停、electron-updater 自动更新

## 技术路线

- **Electron 主进程**：窗口、IPC、本地协议、更新、AI 请求与会话
- **desktop-host（纯 Node 子进程）**：Cordis 内核、插件、配置分层（profile / bundle / patch）
- **Web 界面**：React，只做 UI，通过 preload → main → host 调用功能
- **插件形态**：`host`（进程内）、`worker`（独立进程）、`ui`（独立源 iframe）
- 技术选型：Electron + Cordis（`cordis@4.0.0-rc.14`）、TypeScript、React、pnpm workspace

## 文档

- 接手与现状：`docs/handoff.md`
- 架构规格：`docs/specs/2026-12-06-workbench-architecture.md`
- 功能规格：`docs/specs/`（笔记、媒体、导航、打卡、财务、AI）
- 技术调研：`docs/research/`
- 发版指南与检查清单：`docs/release-guide.md`、`docs/release-checklist.md`
- 变更日志：`CHANGELOG.md`
- 第三方许可：`THIRD_PARTY_NOTICES.md`
- 协作入口：`AGENTS.md`

## 开发

```sh
corepack enable
pnpm install
pnpm dev          # 构建宿主与各 UI 插件，然后启动 Electron

pnpm typecheck:host
pnpm typecheck:web
pnpm lint
pnpm test --run   # Vitest 单元/集成测试
pnpm test:e2e     # 构建后运行 Playwright Electron E2E
pnpm build
pnpm package:win  # 构建 Windows NSIS 安装包到 release/
```

## 发版

版本号使用时间样式：显示与 tag 为 `vYYYY.MM.DD.N`，`package.json` 为 `YYYY.M.D-N`（semver 合法）。同一天第 N 个版本由脚本自动计算。

```sh
pnpm release          # 计算版本 → 更新 CHANGELOG → 提交 → 打 tag
git push origin main
git push origin <tag> # 触发 GitHub Actions 构建并创建 Release
```

详细流程见 `docs/release-guide.md`。

## 许可

GNU Affero General Public License v3.0（`AGPL-3.0-only`），见 `LICENSE`。

这是最严格的主流开源 copyleft 许可证：修改后分发，或通过网络向他人提供服务，都需要按 AGPL 公开对应源码。个人本地使用不受限制。
