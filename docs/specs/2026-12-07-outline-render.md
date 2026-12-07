# 笔记大纲重渲优化

- 日期：2026-12-07
- 分级：L2
- 状态：待确认

## 一、现状

- `apps/notes-ui/src/useNotesSession.ts:325` 的 `changeBody` 在每次正文变更（Crepe 约 200ms 防抖）时执行 `setOutline(parseOutline(markdown))`。
- `outline` 是 `useNotesSession` 的 state，`useNotesSession` 在 `App` 组件中调用，因此每次正文变更都会重渲整个笔记应用：侧边栏笔记列表（`NotesSidebar`，20 个 props）、工具条、属性面板、编辑器包装层与大纲。
- 大纲面板在 `App.tsx:248-275` 内联渲染，是 `outline` 的唯一消费者。
- 保存状态变化（`setStatus('saving'/'saved')`）也会重渲 App，但频率低（每次停顿一次），不是主要热点。

## 二、方案

1. **大纲状态移出 React 树顶层**
   - 新建 `apps/notes-ui/src/outline-store.ts`：极简外部 store（`get` / `set` / `subscribe`），`set` 时通知订阅者。
   - `useNotesSession` 用 `useRef` 创建一个 store，删除 `outline` state；`changeBody`、`selectNote`、`reloadActive`、`deleteNote` 改为 `store.set(parseOutline(...))` / `store.set([])`。
   - session 返回值改为暴露 `outlineStore`（不再暴露 `outline`）。
2. **新建 `OutlinePanel` 组件**
   - 用 `useSyncExternalStore(store.subscribe, store.get)` 订阅，渲染现有大纲 DOM（类名、`data-testid` 保持不变）。
   - 点击条目调用 `editorRef.current?.scrollToHeading(index)`，与原实现一致。
3. **App 只保留开关状态**
   - `showOutline` 仍在 session（切换频率低）；`App.tsx` 的大纲 JSX 换成 `<OutlinePanel store={session.outlineStore} editorRef={session.editorRef} />`。
4. **本轮不做**
   - 不为 `NotesSidebar` 全量 `memo` 并稳定 20 个回调：低频重渲收益有限、改动面大，留待后续。
   - 不改 `parseOutline` 算法与节流策略（解析成本低）。

## 三、预期效果

- 正文输入期间：只有 `OutlinePanel` 随大纲变化重渲，`App` 与侧边栏列表不再跟随每次防抖回调重渲。
- 保存状态变化时仍有低频整树重渲，可接受。

## 四、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `notes-outline.spec.ts` | 大纲随正文更新、点击跳转仍工作 | 渲染次数（不测性能） |
| `notes.spec.ts` / `notes-keepalive.spec.ts` | 编辑、保存、切换笔记、常驻不回归 | 极端大文档 |
| `pnpm test --run` | `outline` 纯函数测试不受影响 | — |
| `pnpm typecheck:web` + `pnpm build` | store 类型与打包 | 运行时订阅细节 |

门禁：快测 + `pnpm build` + `notes` / `notes-outline` / `notes-keepalive` 三条 E2E。
