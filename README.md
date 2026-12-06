# 听雨工作台

Windows 个人自用的「功能聚合型」桌面工作台。薄内核 + 插件 + 功能包（bundle），功能按需添加；大型功能可以是一个由多个插件组成的 bundle。

## 当前状态

- 架构与工作流已确定，详见 `docs/specs/2026-12-06-workbench-architecture.md`。
- **M0 脚手架与 M0.5 垂直切片已完成**：界面 → Electron main → desktop-host（Cordis）→ 插件，以及 `workbench-plugin://` 下的 iframe 插件通信。
- **M1 bundle/patch 加载器已接入**：示例 bundle 位于 `bundles/example-ping/`，支持显式 `insert`、按 id 覆盖配置/禁用、重复与未知 id 诊断。
- **M2 配置分层已接入**：profile 的 bundle 选择持久化到用户目录，插件开关写回 `workbench.patch.yml`，设置页可查看并切换功能包/插件（重启后生效）。
- **M2.5 多插件 bundle 已接入**：`ping` 提供服务、`greeter` 消费服务；`example-shared` 复用 `ping`，跨 bundle 同 id 只加载一次。
- **M3 插件 UI 已接入**：界面分为「工作台 / 插件 / 设置」三页，bundle 可通过 `ui.entry` / `ui.title` 声明独立源 iframe 插件页面。
- **M4 worker 插件已接入**：`kind: worker` 的插件在独立 Node 进程中运行，JSON-RPC 调用，崩溃后自动重启。
- 首版技术路线：Electron + Cordis（`cordis@4.0.0-rc.14`），pnpm workspace，TypeScript，React。

## 技术路线

- **Electron 主进程**：窗口、托盘、菜单、本地协议、间通信、大型插件的独立进程。
- **desktop-host（纯 Node 子进程）**：Cordis 内核、插件、配置分层（profile / bundle / patch）。
- **Web 界面**：React，只做 UI，通过 preload → main → host 调用功能。
- **插件形态**：`host`（进程内）、`worker`（独立进程，后置）、`client`（独立源 iframe）。

## 文档

- 架构规格：`docs/specs/2026-12-06-workbench-architecture.md`
- 技术调研：`docs/research/2026-12-06-windows-workbench-architecture.md`
- 方案对比：`docs/research/2026-12-06-cordis-vs-dotnet-electron.md`
- 发版指南：`docs/release-guide.md`
- 发版检查清单：`docs/release-checklist.md`
- 第三方许可：`THIRD_PARTY_NOTICES.md`
- 协作入口：`AGENTS.md`

## 开发

```sh
corepack enable
pnpm install
pnpm dev          # 构建 desktop-host 并启动 Electron
pnpm test         # Vitest 单元/集成测试
pnpm test:e2e     # 构建后运行 Playwright Electron E2E
pnpm typecheck:host
pnpm typecheck:web
pnpm lint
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
