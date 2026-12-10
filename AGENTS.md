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
| AI 能力与实现 | `docs/specs/2026-12-10-ai-foundation.md`、`docs/research/2026-12-10-dsh-reuse-plan.md` |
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

```sh
pnpm install
pnpm dev
pnpm build
pnpm check
pnpm typecheck:host
pnpm typecheck:web
pnpm lint
pnpm test --run
pnpm test:e2e
pnpm test:e2e:run
pnpm gate
pnpm package:win
node scripts/next-version.mjs
pnpm release
```

## 开发约定（oil-dev）

- 快测：`pnpm check`（typecheck host/web、lint、test 并行；tsc/eslint 有本地缓存）
- 重测：`pnpm test:e2e`（含构建）；已构建过可用 `pnpm test:e2e:run` 免构建
- 门禁：`pnpm gate`（`pnpm check` + `pnpm build` + 全量 E2E）
- 高风险：`packages/boot/kernel/**`、`packages/boot/app-boot/**`、`packages/host/ipc/**`、`packages/host/storage/**`、`packages/shared/**`、`apps/desktop/**`、`apps/desktop-host/**`、打包配置
- 禁改：`node_modules/`、`dist/`、`release/`、各包 `dist/`
- 重构建：`apps/desktop/**`、`apps/desktop-host/**`、`apps/web/**`
- 文件上限：`400`

### 测试范围选择

- 纯文档改动（`README.md`、`CHANGELOG.md`、`docs/**`）：不跑 E2E。
- 改代码：必跑快测；**提交前 E2E 只跑最直接命中的 1 个 spec**（约 10–20 秒），不要求相关全跑。
  - 命令：`pnpm build && node node_modules/@playwright/test/cli.js test <spec>`（直调 cli.js 以绕过 pnpm shim）。
  - 不确定命中哪个 spec，或改动落在高风险目录时，跑最接近的 2–3 条（可用冒烟三条：`app`、`notes`、`media-library`）。
- 常见改动面 → 最相关的 spec（只挑 1 条）：
  - 笔记编辑器 / 媒体插入：`notes-media`
  - 笔记其它交互：`notes`（切页保持选 `notes-keepalive`，大纲选 `notes-outline`，双链选 `notes-links`）
  - 图片库：`media-library`；视频库：`media-videos`
  - 外壳 / 导航 / 设置 / iframe：`app`
  - 协议 / CSP / 窗口 / 打包：至少 `media-library`（不确定时加 `notes-media`、`media-videos`）
  - 宿主存储 / kernel：`app`
- 高风险目录（协议、CSP、窗口、打包、`@workbench/storage` 等）改动：提交前至少跑最相关的 1–3 条 E2E，不能只靠快测。
- **发版、打 tag 前**：跑全量门禁（快测 + `pnpm build` + 全量 E2E）；中间提交不强制全量。
- E2E 可放后台运行（不阻塞对话）；运行期间不要改源码或重新构建，等结果出来再提交。
