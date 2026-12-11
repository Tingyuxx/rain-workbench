# 全项目体验巡检（2026-12-11）

- 范围：主壳层与设置、笔记、媒体、导航、打卡、财务、AI、更新、插件 iframe
- 方式：只读代码巡检 + 关键路径抽查，按「影响 × 改动规模」排序
- 规模标记：S（局部小改）、M（跨 2–3 个模块）、L（涉及数据层/启动/架构）

## 一、结论摘要

1. **错误可见性不足**：多处失败只写 console 或落进「绿色成功」样式，用户会看到假正常或白屏；宿主启动失败时界面仍显示已连接。
2. **不可逆操作缺护栏**：导航站点单击即删、笔记模板单击即删、笔记永久删除无回收站，误点即丢数据。
3. **启动与数据层偏重**：宿主先串行加载插件、媒体库全库对账；笔记每次保存后全量刷新、列表/搜索全量 stat/扫描；笔记编辑器 1.7MB 同步加载。数据量上来后首屏和输入体验会明显变慢。

## 二、P0：优先修复（信任与数据安全）

### 1. 错误提示与启动兜底

- `apps/web/src/App.tsx:39-59`：`invoke` 只处理 `RpcResult.error`，IPC 直接 reject（宿主未就绪、30s 超时）未捕获，`refreshSettings`/toggle 等调用会抛到控制台，界面空白无解释。
- `apps/desktop/src/main/index.ts:366-370`：`startHost` 失败仅 `console.error`，界面仍显示「preload 已连接」，数据全空但看起来正常。
- `apps/web/src/components/PluginFrame.tsx:20-61`：桥接 `await invoke` 无 catch，失败不回包，插件只能等 30s 超时；iframe 也没有加载/失败占位。
- `apps/web/src/components/TodayOverview.tsx:73-142`：`Promise.all` 无 catch/finally，一个请求失败会永久停在「正在加载」，失败被当成空数据。
- `apps/web/src/pages/SettingsPage.tsx:121,269`：成功与失败都使用绿色 `.notice`，错误看起来像成功；`.notice.error` 已存在但未统一使用。
- `apps/desktop/src/main/index.ts:240-244`：未处理 `did-fail-load`，renderer 加载失败时是纯白屏，无兜底页。

建议：统一 `invoke` 的 reject 捕获与错误横幅；宿主状态推送 + 重试入口；PluginFrame 回传错误并显示加载/失败态；全部错误改用 `.notice.error`；增加 renderer 加载失败兜底页。

### 2. 不可逆操作护栏

- `apps/navigation-ui/src/NavSection.tsx:199-209`：站点删除单击即删，无确认、无撤销；同页删除分组已有二次确认，行为不一致。
- `apps/notes-ui/src/TemplateManager.tsx:41-46,98-104`：模板删除单击即删，无确认/撤销。
- `apps/notes-ui/src/useNotesSession.ts:272-309` + `apps/desktop-host/src/notes-store.ts:280-289`：删除笔记永久删除并清理历史快照，无回收站/撤销窗口。

建议：统一「二次确认或撤销 Toast」二选一；笔记删除先软删除或提供 5–10 秒撤销。

## 三、P1：体验明显（加载态、可访问性、性能）

### 3. 加载 / 空态 / 失败分支

- `apps/media-ui/src/App.tsx:77-96,310-320`：只按 `assets.length===0` 判断空态，加载中会先闪「还没有图片」；搜索无命中仍显示导入引导；失败时保留旧列表。
- `apps/habits-ui/src/App.tsx:57-93,144-242`：打卡、保存、删除、排序等写操作普遍无 try/catch，失败成 unhandled rejection，用户看到「点了没反应」。
- `apps/web/src/pages/SettingsPage.tsx:114-118` + `App.tsx:125-159`：刷新无 loading；开关乐观更新失败不回滚。
- `apps/web/src/pages/AiPage.tsx:52-72,211`：切会话无加载态、无请求序号，快速切换可能旧响应覆盖新会话。
- `apps/web/src/pages/WorkbenchPage.tsx:47-50`：刷新无结果反馈；`App.tsx:93-102` 读取 AI 配置失败被忽略。

建议：页面统一 loading / error / empty / no-result 四分支；写操作统一 `setError` + 可见 Toast；乐观更新失败回滚。

### 4. 可访问性

- `apps/shared-ui/src/use-modal.ts:7-29` + `apps/notes-ui/src/HistoryModal.tsx:97`：弹窗无初始聚焦、Tab 圈定与关闭后焦点恢复；关闭按钮仅「×」无 `aria-label`。
- `apps/navigation-ui/src/NavSection.tsx:139-151`：站点卡片是 `article onClick`，不可聚焦；编辑/删除仅 hover 显示，键盘用户无法操作。
- `apps/finance-ui/src/TransactionList.tsx:71-114`：`li role=button` 内嵌删除按钮，嵌套交互语义无效。
- `apps/media-ui/src/Lightbox.tsx:45-89`：图标按钮只有 `title`，读屏名称是「×/‹/›」。
- `apps/web/src/pages/AiPage.tsx:241-276`：输入框无 label/aria-label；流式回复无 `aria-live`。

建议：抽一个可复用的 modal 焦点管理；图标按钮统一 `aria-label`；交互元素用 button 而非可点击容器。

### 5. 性能与启动（数据量上来后最明显）

- 启动：`apps/desktop-host/src/index.ts:106-163,376` 在发出 `ready` 前串行加载插件；media 初始化 `apps/desktop-host/src/media-store.ts:78-97,409-454` 全库 `SELECT` + 逐文件 `stat` + 孤儿清理，首屏数据卡可能长时间停在加载。
- 笔记列表/搜索：`apps/desktop-host/src/notes-store.ts:130-181,322-352` + `notes-search.ts:187-226` 每次 list/search 全库 stat，搜索逐词 lowerCase 全文，无索引。
- 保存放大：`apps/notes-ui/src/useNotesSession.ts:85-96,125-145` 输入停顿 400ms 即保存，保存后全量刷新 list/tasks/links；`packages/host/storage/src/index.ts:58-80` 每次写含 fsync，历史目录每次 readdir。
- 包体：`apps/notes-ui/src/NoteEditor.tsx:9-21` 同步引入 Milkdown/Crepe/CodeMirror，产物约 1.76MB 单块，首次打开笔记 iframe 冷启动明显。
- 长列表：`NotesSidebar.tsx:147-170`、`NotesTable.tsx:160-219`、`media-ui/MediaGrid.tsx:22-58` 全量 map 渲染，无虚拟列表。
- 媒体导入：`apps/media-ui/src/media-import.ts:26-47` 整文件 base64 经 IPC 多次复制，缩略图/视频抓帧在主线程，大文件导入内存峰值高。
- AI 流式：`apps/desktop/src/main/ai/chat-service.ts:121-123` 每个 token 一次 IPC + setState，整页重渲。
- iframe：`App.tsx:270-344` 首访后仅 `display:none` 常驻；`plugin-protocol.ts:63-77` 未设缓存头，重载会重拉大包。
- 宿主事件循环：`habits-v4-store.ts:92-106`、`navigation-store.ts:127-155` 同步 `readFileSync` + `structuredClone`，日志多时阻塞所有 RPC。

建议第一批：先让 `ready` 提前、媒体对账延后/后台化；笔记保存改为增量返回 + 降低刷新范围；编辑器懒加载；长列表虚拟化按实际数据量决定是否做。

## 四、P2：一致性与打磨

- 设计令牌缺间距/字号标度，侧栏 `#f7f7f7`、财务 `#f6f8f7`、媒体 `#fff8e1` 等硬编码；`color-scheme: light` 固定，无法暗色。
- 插件 iframe 自建同名令牌且取值不同（`apps/shared-ui/src/base.css` vs `apps/web/src/styles/tokens.css`），宿主与插件视觉割裂。
- 固定宽度：`layout.css:333` 页头 150px、媒体详情 300px、AI 会话栏 220px，窄窗挤压。
- 重复样式：各插件各写 dialog/primary/empty/card，圆角间距不统一。
- 术语混用：中文界面混用「UI」「Base URL」「API Key」「OpenAI 兼容」。
- iframe 无加载占位；空结果/错误文案口吻不统一。

## 五、建议的推进顺序

1. **P0 错误可见性 + 启动兜底**（S/M）：统一 invoke 错误、宿主状态、PluginFrame 与错误样式、白屏兜底。
2. **P0 误删防护**（S）：导航站点、笔记模板、笔记删除。
3. **P1 启动与笔记保存性能**（M/L）：ready 提前、媒体对账后台化、保存增量刷新、编辑器懒加载。
4. **P1 加载/空态 + 可访问性**（M）：页面四态统一、modal 焦点、aria。
5. **P2 设计令牌与窄窗**（M/L）：按主题需求再排。

## 六、验证方式

- 每个批次：`pnpm check` + 最相关 E2E（`app`/`notes`/`media-library`/`habits-v4`/`finance`/`ai`）。
- P0 需手工验证：断开宿主、模拟 IPC 失败、删除确认/撤销、白屏兜底。
- 性能项先加可观测指标（启动到 ready、首屏数据、保存到列表刷新），再改实现，避免「感觉快了」。

## 七、未覆盖

- 真实大数据集的桌面实测（千级笔记、百 GB 媒体、长会话）。
- 暗色主题、多显示器、高 DPI 的视觉验证。
- 外部网络与代理下的 AI/更新体验（已有定向优化）。
