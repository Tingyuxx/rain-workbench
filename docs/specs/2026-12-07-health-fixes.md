# 体检优化第一批：缺陷修复 + 性能体验

- 日期：2026-12-07
- 分级：L2
- 来源：`docs/design/2026-12-07-project-health-check.md`
- 状态：待确认

## 一、缺陷修复（5 条，均已核验）

| # | 位置 | 问题 | 改动 |
|---|---|---|---|
| 1 | `apps/desktop-host/src/index.ts:137` | `kind==='ui'` 未在 `load` 回调处理，落入 `pluginRegistry` 抛错，每次启动 2 条错误诊断 | `load` 回调开头 `if (kind === 'ui') return;`（仍计入 loaded） |
| 2 | `scripts/release.mjs:27` | 先改 package.json 再校验 CHANGELOG，失败留脏工作区 | `writePackageVersion` 移到全部校验之后 |
| 3 | `apps/desktop-host/src/profile-store.ts:96` | profile/patch 用 `writeFileSync` 非原子写 | 改用 `@workbench/storage` 的 `atomicWriteFile`；`writeProfile`/`writeUserPatch`/`toggleBundle`/`togglePlugin` 变 async，`index.ts` 调用处 await |
| 4 | `apps/desktop-host/src/media-format.ts:48` | import 的 `data` 无长度上限，先解码再拒绝 | schema 加 `.max(BASE64_LIMIT)`，与 200MB 二进制上限对应 |
| 5 | `apps/desktop-host/src/media-batch.ts:42` + `media-store.ts:319` | 批量删除每项扫描两次笔记 | `MediaStore` 新增 `usageMany(ids)` 一次扫描；`delete` 支持跳过内部检查；batch 删除先批量检查再删 |

## 二、性能与体验（4 条）

| # | 位置 | 改动 |
|---|---|---|
| 1 | `apps/media-ui/src/App.tsx:81` | `loadAssets` 加请求序号，只采纳最后一次响应 |
| 2 | `apps/media-ui/src/App.tsx:66` | 标签选项改用已有 `media.tags { action:'summary' }`，不再拉全量列表 |
| 3 | `apps/media-ui/src/VideoPreview.tsx:17` | 无缩略图视频改 IntersectionObserver 懒加载；`MediaGrid` 加 `memo` |
| 4 | `apps/desktop-host/src/notes-store.ts:118` | `readAll` 的 stat 分块并发（每批 32 个），降低大库列表延迟 |

## 三、本轮不做

- **大纲重渲结构拆分**：需要稳定 `NotesSidebar` 的全部内联回调（`App.tsx:177-189`）并拆分状态，回归面大，收益有限；留待后续需要时做。
- 结构优化（rpc 共享包、标签组件、Modal、样式 tokens）与测试/CI 加固不在本批。

## 四、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/media-batch.test.ts` | 批量删除 blocked / force 行为不变；新增 `usageMany` 用例 | 扫描次数（不测性能） |
| `tests/host/profile-store.test.ts` | 原子写后读取一致、迁移仍生效 | 断电/崩溃恢复 |
| `tests/host/notes-store.test.ts` | 并发 stat 后 list 结果与顺序不变 | 极端大库耗时 |
| `tests/e2e/app.spec.ts` | 启动无 UI 加载错误影响、设置页正常 | 控制台诊断（E2E 未捕获） |
| `tests/e2e/media-library.spec.ts`、`media-videos.spec.ts` | 标签筛选、视频网格懒加载后仍可见 | 滚动懒加载边界 |

门禁：快测 + `pnpm build` + `app` / `media-library` / `notes` 三条 E2E。
