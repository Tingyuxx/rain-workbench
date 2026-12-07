# 听雨工作台 · 协作入口

## 项目

Windows 个人自用的「功能聚合型」桌面工作台。技术路线：Electron + Cordis，薄内核 + 插件 + 功能包（bundle）。个人开发、长期迭代、功能按需添加。

## 文档路由

| 任务 | 先读 |
|---|---|
| 接手项目、继续开发 | `docs/handoff.md` |
| 理解进程边界、插件/bundle 契约 | `docs/specs/2026-12-06-workbench-architecture.md` |
| 笔记 / 媒体库功能 | `docs/specs/2026-12-06-notes-plugin.md`、`docs/specs/2026-12-06-media-library.md` |
| 数据存储、插件持久化 | `docs/specs/2026-12-07-storage.md` |
| 技术选型与外部调研 | `docs/research/` |
| 发版、版本号、Release 说明 | `docs/release-guide.md` |
| 历史变更 | `CHANGELOG.md` |

## 红线

- 不提交密钥、令牌、`.env`、账号凭据、本机私人路径。
- 公开仓库：推送前确认没有敏感信息；`git diff --cached` 自检。
- 发版只通过 Git tag；版本号只由 `scripts/next-version.mjs` 生成。
- 不手改 `CHANGELOG.md` 中已发布的历史版本段落；新变更写在 `## [Unreleased]`。
- 不手改生成目录：`node_modules/`、`dist/`、`release/`、各包 `dist/`。
- 合并/推送/删除分支/tag 前先确认；不擅自改写已推送历史。

## 常用命令

M0 完成后补充应用命令；当前工作流命令：

```sh
pnpm install
pnpm dev
pnpm test
pnpm test:e2e
pnpm package:win
node scripts/next-version.mjs
pnpm release
```

## 开发约定（oil-dev）

- 快测：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run`
- 重测：`pnpm test:e2e`
- 门禁：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run && pnpm build && pnpm test:e2e`
- 高风险：`packages/boot/kernel/**`、`packages/boot/app-boot/**`、`packages/host/ipc/**`、`packages/host/workers/**`、`packages/shared/**`、`apps/desktop/**`、`apps/desktop-host/**`、`src/preload/**`、打包配置
- 禁改：`node_modules/`、`dist/`、`release/`、各包 `dist/`
- 重构建：`apps/desktop/**`、`apps/desktop-host/**`、`apps/web/**`
- 文件上限：`400`

### 测试范围选择

- 纯文档改动（`README.md`、`CHANGELOG.md`、`docs/**`）：不跑 E2E。
- 改代码：必跑快测；**提交前只跑与改动相关的 E2E**，不要求全量。
  - 命令：`pnpm build && node node_modules/@playwright/test/cli.js test <spec...>`（直调 cli.js 以绕过 pnpm shim）。
  - 不确定关联面时跑冒烟三条：`tests/e2e/app.spec.ts`、`notes.spec.ts`、`media-library.spec.ts`。
- 改动面 → 相关 E2E：
  - 笔记（`apps/notes-ui`、`notes-*` 宿主逻辑）：`notes`、`notes-links`、`notes-outline`、`notes-media`、`notes-keepalive`
  - 媒体（`apps/media-ui`、`media-*`）：`media-library`、`media-videos`
  - 外壳 / 导航 / iframe：`app`、`notes-keepalive`
  - 协议 / CSP / 窗口 / 打包：至少 `media-library`、`media-videos`、`notes-media`
  - 宿主存储 / kernel：`app` + `notes` + `media-library`
- 高风险目录（协议、CSP、窗口、打包、`@workbench/storage` 等）改动：提交前至少跑相关 E2E，不能只靠快测。
- **发版、打 tag 前**：跑全量门禁（快测 + `pnpm build` + 全量 E2E）；中间提交不强制全量。
- E2E 可放后台运行（不阻塞对话）；运行期间不要改源码或重新构建，等结果出来再提交。
