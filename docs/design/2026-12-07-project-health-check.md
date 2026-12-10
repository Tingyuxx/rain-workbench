# 项目体检报告

- 日期：2026-12-07
- 范围：全仓只读体检（宿主 / 前端 / 测试 / 脚本 / 配置 / 文档）
- 方式：三路只读子 Agent + 主线程逐条核验

> 历史快照（2026-12-07）：部分问题已修复；当前规模与结论见 `docs/design/2026-12-10-project-health-check.md`。

## 一、总体结论

整体健康，没有必须停摆的严重问题：

- 代码规模可控：221 个文件、约 1.94 万行（ts/tsx/css），最大文件 397 行，无超 400 红线。
- 类型与规范：typecheck host/web、eslint 全过；`any` 仅 4 处（IPC message 边界）。
- 测试：30 个 host 单测文件 184 例，12 个 E2E spec，全部 mkdtemp 隔离、无外部网络。
- 无 TODO/FIXME/HACK 堆积。

以下为核验后有证据的优化项，按价值排序。

## 二、真实缺陷与风险（建议修）

1. **UI 插件误入宿主加载路径**：`apps/desktop-host/src/index.ts:137` 的 `load` 回调只处理 worker，`kind === 'ui'` 会落到 `pluginRegistry[name]` 并抛错，被 composition 捕获后每次启动产生 2 条错误诊断（media-images / media-videos）。UI 实际由别处注册，所以不影响功能，但日志噪音会误导排错。修法：`load` 回调开头 `if (kind === 'ui') return;`。
2. **release 脚本先写后校验**：`scripts/release.mjs:27` 先 `writePackageVersion`，30–39 行才校验 CHANGELOG；校验失败会留下被改写的 package.json（脏工作区）。修法：先完成全部校验再写。
3. **profile 非原子写**：`apps/desktop-host/src/profile-store.ts:96` 用 `writeFileSync` 直接覆盖 profile/patch，异常中断可能留下半截文件；已有 `@workbench/storage` 的 `atomicWriteFile` 可复用。
4. **import 入参无长度上限**：`apps/desktop-host/src/media-format.ts:48` 的 `data` 只有 `min(1)`，先解码再判断 200MB，超大输入会先占用内存。修法：schema 加 `max`。
5. **媒体批量删除重复扫描**：`apps/desktop-host/src/media-batch.ts:42` 先调 `store.usage(id)`，`media-store.ts:319` 的 `delete` 内部再调一次；500 项上限时是 1000 次全量笔记扫描。修法：一次扫描建索引，`force` 时跳过 usage。

## 三、性能与体验

1. **媒体列表竞态**：`apps/media-ui/src/App.tsx:81` 的 `loadAssets` 无请求令牌，快速切换搜索/筛选时旧响应可能覆盖新结果。修法：请求序号或 Abort，只采纳最后一次。
2. **标签加载用全量列表**：`apps/media-ui/src/App.tsx:66` 用 `media.list` 拉全部资产只为收集标签，宿主已有 `media.tags` 摘要接口。
3. **视频网格预加载**：无缩略图视频卡片全部 `preload=metadata`，网格未 memo；可改 IntersectionObserver 懒加载 + `React.memo`。
4. **笔记列表串行 stat**：`apps/desktop-host/src/notes-store.ts:118` 每次 list 逐文件串行 `stat`；大库可改小批量并发。
5. **笔记正文变更触发整树重渲**：`apps/notes-ui/src/useNotesSession.ts:325` 每次 setOutline，侧边栏全量 map 且回调内联；可下沉大纲状态、memo 列表。

## 四、测试与 CI

1. **E2E 固定等待**：15 处 `waitForTimeout(500/600)`，且 `playwright.config.ts` 无 `retries` / `trace`。建议改就绪轮询，失败重试 1 次 + `trace: on-first-retry`。
2. **CI 无 E2E 门禁**：`.github/workflows/ci.yml` 只跑 typecheck/lint/test/build；Release 流程也不跑测试。
3. **Release tag 未校验版本**：`release.yml` 未比对 tag 与 package.json 版本，手推错 tag 会让 `latest.yml` 与 Release 错位、自动更新失效。
4. **缺失测试**：`worker-supervisor` 无测试；`release.mjs` 无测试；`release-notes-script.test.ts` 临时目录未清理、只测 happy path。

## 五、结构优化（可选，非必要）

1. `useNotesSession.ts`（397 行）与笔记 `App.tsx`（372 行）职责偏重，可拆大纲/预览/命令 hook。
2. `notes-ui/rpc.ts` 与 `media-ui/rpc.ts` 整份重复，类型也重复，可抽共享包。
3. 表格/看板单元格编辑、标签输入组件在两处重复实现。
4. 多个弹层（DatabaseView / HistoryModal / TemplatePicker / MediaDetail）缺 `role=dialog`、Esc 关闭与焦点约束。
5. `notes-ui/styles.css` 与 `media-ui/styles.css` 基础变量/规则重复，可抽共享 tokens。

## 六、不建议

- 不要为了体检做大规模重构：当前每个文件都在 400 行内，且个人项目迭代节奏快，结构性拆分等新增功能时顺带做。
- CI 不必跑全量 E2E，可只跑冒烟 3 条（app / notes / media-library）。
- 不改历史 specs 与已发布 CHANGELOG 段落。
