# 项目体检报告（2026-12-10）

- 日期：2026-12-10
- 范围：全仓只读体检（代码规模 / 测试 / 文档 / 治理脚本）
- 方式：`oil-govern` 的 `audit_repo.py` + 人工核对

## 一、客观现状

- 代码约 4.07 万行（ts/tsx/css/mjs/yml/md 计 40,765 行）。
- 测试 47 个 host 文件 / 16 条 E2E spec / 294 例；快测约 5 秒。
- 无 TODO/FIXME/HACK；单一工作树 `main`，工作区干净。
- 文档：根目录 5 篇 + `docs/` 41 篇（含本篇）。

## 二、本次已处理

1. 文档
   - `README.md` 从里程碑阶段改写为「已有功能 / 技术路线 / 文档索引」。
   - `docs/handoff.md` 更新当前开发提交、最近提交与测试数量；AI 标注为未发版。
   - `AGENTS.md` 修正高风险目录、补 AI 文档路由、命令改为当前有效命令。
   - 架构规格的 CSP `connect-src` 与实际对齐。
   - AI 方案文档补实施状态。
   - 发版清单补 AI / 导航 / 打卡 / 财务冒烟项。
   - `docs/design/2026-12-07-roadmap.md` 与旧体检报告标注为历史快照。
2. 代码整理（无行为变化）
   - `apps/web/src/styles/components.css` 604 → 296；AI 样式拆到 `ai.css`（228），首页卡片拆到 `today.css`（79）。
   - AI 注册从 `apps/desktop/src/main/index.ts` 抽到 `ai/ai-ipc.ts`；`main/index.ts` 402 → 396，补 `ai-ipc` 单测。

## 三、剩余建议（未做）

1. `apps/navigation-ui/src/App.tsx`（525）与 `apps/media-ui/src/App.tsx`（406）超 400 行；属历史遗留，建议随下次功能改动顺带拆。
2. `ai-local.ts` 与 `chat-service.ts` 的 `callHostResult` 重复，可抽约 20 行 helper。
3. Playwright 无 `retries` / `trace`，E2E 有少量固定等待；CI 仅快测 + build，无 E2E 冒烟（与 2026-12-07 建议一致，未纳入本轮）。
4. `docs/design/ui-options.html` 481 行，属设计稿，可保留。

## 四、结论

当前项目整体健康：测试与构建门禁完整、无 TODO 积压、工作树干净。超 400 行仅剩两个历史 UI 文件，建议随改动处理，不做单独重构。
