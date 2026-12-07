# 结构优化：共享 iframe RPC、Modal 行为与基础样式

- 日期：2026-12-07
- 分级：L2
- 状态：待确认

## 一、现状

- `apps/notes-ui/src/rpc.ts` 与 `apps/media-ui/src/rpc.ts` 逐字重复（约 90 行），只差注释与引号。
- `apps/notes-ui/src/styles.css` 与 `apps/media-ui/src/styles.css` 开头重复 `:root` 变量、`*` 重置、`html/body/#root` 与 `body` 基础样式（约 40 行）。
- 4 处弹层结构同构但各自实现遮罩点击关闭：`notes/DatabaseView.tsx:74`、`notes/HistoryModal.tsx:90`、`notes/TemplatePicker.tsx:14`、`media/MediaDetail.tsx:140`；均缺 `role="dialog"`、`aria-modal` 与 Esc 关闭（`Lightbox` 例外，已处理 Esc）。
- 标签输入在 `NotesToolbar.tsx:60`、`MediaDetail.tsx`、`BatchBar.tsx:56` 各处实现，但样式、testid、按钮位置差异大，实际共享逻辑仅「Enter 提交」，不值得抽组件。

## 二、方案

### 1. 共享 iframe RPC

- 新建 `apps/shared-ui/`（已匹配 `pnpm-workspace.yaml` 的 `apps/*`），含 `package.json`（`@workbench/shared-ui`，private）与 `src/rpc.ts`，内容取现有 notes 版本。
- `apps/notes-ui/src/rpc.ts`、`apps/media-ui/src/rpc.ts` 改为一行 re-export：
  `export { invoke } from '../../shared-ui/src/rpc';`
- `tsconfig.web.json` 的 `include` 增加 `apps/shared-ui/src/**/*.ts`。
- 保留原文件路径，不触碰各业务文件的 import。

### 2. 共享 Modal 行为 hook

- 新建 `apps/shared-ui/src/use-modal.ts`，导出 `useModalProps(onClose)`：返回遮罩的 `role="dialog"`、`aria-modal="true"`、`tabIndex={-1}`、遮罩点击关闭与 `onKeyDown`，并在挂载期间监听 `Escape` 关闭；不清空/不抢业务状态。
- 接入 4 处：`DatabaseView`、`HistoryModal`、`TemplatePicker`、`MediaDetail`。样式类名与 DOM 层级不变，只替换内联 `onClick` 并补属性。
- `Lightbox` 已有 Esc，不强行改造。

### 3. 共享基础样式

- 新建 `apps/shared-ui/src/base.css`：`color-scheme`、颜色变量、`*` 重置、`html/body/#root`、`body` 字体。
- 两个 `styles.css` 头部改为 `@import '../../shared-ui/src/base.css';`（CSS `@import` 必须位于文件首行；Vite 构建时内联）。
- 保留各应用自己的业务样式不动。

### 4. 不做

- 不抽标签输入组件（差异大于共性）。
- 不合并 notes/media 的 `types.ts`（模型不同）。
- 不迁移样式到 CSS Modules 或设计令牌体系（超出本次）。

## 三、风险与验证

- 跨 `root` 相对 import 与 CSS `@import` 依赖 Vite 解析，必须先 `pnpm build` 验证两个 UI 产物正常。
- 弹层行为 hook 需确认不会影响现有 E2E 的点击/关闭流程。
- `apps/shared-ui` 进入 workspace，注意 `pnpm install` 后锁文件新增条目。

## 四、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `pnpm typecheck:web` | 共享目录类型、re-export 路径 | 运行时解析 |
| `pnpm build` | Vite 跨目录 import 与 CSS @import | 视觉回归 |
| `app` / `notes` / `notes-database` / `media-library` E2E | 弹层点击关闭、Esc 关闭、RPC 调用仍正常 | 键盘焦点细节 |
| `pnpm test --run` | host 逻辑不受影响 | — |

门禁：快测 + `pnpm build` + `app` / `notes` / `notes-database` / `media-library` 四条 E2E。
