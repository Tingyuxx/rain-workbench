# 图片库第一批：灯箱 / 文件夹 / 排序筛选 / 批量 / 标签管理

- 日期：2026-12-07
- 分级：L2（涉及 `apps/desktop/**` 主进程桥、`apps/desktop-host`、`apps/media-ui`、bundle 白名单）
- 来源：`docs/research/2026-12-07-image-library-features.md`
- 目标：完成第一批 5 项快赢，不改变磁盘数据格式（除标签内容本身）

## 一、范围

1. **全屏灯箱**：图片/视频全屏查看，左右切换、Esc 关闭。
2. **打开所在文件夹 / 复制路径 / 系统打开**：本地文件操作。
3. **排序与筛选增强**：按时间/名称/大小升降序；保留现有搜索/标签/收藏筛选。
4. **批量操作**：多选后批量加标签、收藏/取消收藏、删除（删除仍检查笔记引用）。
5. **标签管理**：标签汇总计数、重命名（重命名到已有标签即合并）、删除。

不做：相册、EXIF、时间线、虚拟滚动、颜色/近似重复、AI/人脸/地图、编辑、RAW。

## 二、接口设计

### 2.1 主进程本地方法（不进 host）

在 `apps/desktop/src/main/index.ts` 的 `workbench:invoke` 中，`callHost` 之前拦截：

- `media.reveal { url }` → `shell.showItemInFolder(filePath)`
- `media.copyPath { url }` → `clipboard.writeText(filePath)`，返回 `{ ok, path }`
- `media.open { url }` → `shell.openPath(filePath)`

安全：复用 `resolveMediaFile(mediaRoot, url)`，只接受 `workbench-media://asset/...` 且落在媒体根目录内。
main 抽 `mediaRootPath()` 供协议与本地方法共用。

### 2.2 宿主新增方法（media-store）

- `media.batch`
  ```ts
  { ids: string[]（去重、≤500）, action: 'addTag'|'removeTag'|'favorite'|'unfavorite'|'delete', tag?, force? }
  -> { updated: number, blocked: Array<{ id, notes: number }> }
  ```
  - 加/移除标签、收藏走 `MediaStore.update`；删除先 `usage()` 检查，被引用且未 force 的放入 `blocked`。
- `media.tags`
  ```ts
  { action: 'summary' } -> { tags: Array<{ tag, count }> }
  { action: 'rename', from, to } -> { updated: number }   // 重命名到已有标签即合并
  { action: 'delete', tag } -> { updated: number }
  ```
  - 基于 `MediaStore.list()` + `update()` 实现，个人量级足够；不新增 DB 表/列。

### 2.3 bundle 白名单

`bundles/media-poc/workbench.patch.yml` 两个 UI 插件都加：
`media.batch`、`media.tags`、`media.reveal`、`media.copyPath`、`media.open`。

## 三、前端实现（media-ui）

新增组件，避免 App.tsx 超过 400 行：

- `Lightbox.tsx`：全屏遮罩；图片 `<img>` / 视频 `<video controls>`；左右按钮；键盘 ←/→/Esc；计数。
- `BatchBar.tsx`：批量操作条；已选数量、全选/清空、加标签输入、收藏/取消、删除；删除结果提示被引用数量。
- `TagManager.tsx`：标签汇总列表；重命名（输入 + 保存）、删除（二次确认）；变更后刷新。

`App.tsx` 增加：
- 状态：`sort`、`selectionMode`、`selectedIds`、`lightboxId`、`tagManagerOpen`。
- 排序控件（时间/名称/大小 + 升降）。
- 选择模式：卡片点击切换选中，显示勾选样式；动作后重载列表与标签。
- 打开灯箱：详情预览加「全屏」按钮；灯箱在当前列表内左右切换。
- 详情操作区加「打开所在文件夹 / 复制路径 / 系统打开」按钮。

样式：`styles.css` 增加灯箱、批量条、标签管理、选中态。

## 四、文件与规模

| 文件 | 变化 |
|---|---|
| `apps/desktop/src/main/index.ts` | +本地方法拦截、mediaRootPath 抽取（预计 <340 行） |
| `apps/desktop-host/src/media-batch.ts`（新） | 批量操作 + schema |
| `apps/desktop-host/src/media-tags.ts`（新） | 标签汇总/重命名/删除 + schema |
| `apps/desktop-host/src/media-store.ts` | 仅注册两个新方法（保持 <400 行） |
| `apps/media-ui/src/Lightbox.tsx`（新） | 灯箱 |
| `apps/media-ui/src/BatchBar.tsx`（新） | 批量操作条 |
| `apps/media-ui/src/TagManager.tsx`（新） | 标签管理 |
| `apps/media-ui/src/App.tsx` | 排序/选择/灯箱/标签管理接线（目标 <400 行） |
| `apps/media-ui/src/MediaDetail.tsx` | 全屏与文件操作按钮 |
| `bundles/media-poc/workbench.patch.yml` | 白名单 |

## 五、测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| `tests/host/media-batch.test.ts` | 加/移除标签、收藏、删除引用阻止、force、去重 | UI 交互 |
| `tests/host/media-tags.test.ts` | 汇总计数、重命名合并、删除 | 大库性能 |
| `media-assets` 现有单测 | 路径解析（本地方法复用） | shell 调用 |
| `tests/e2e/media-features.spec.ts` | 灯箱开关/键盘切换、排序、批量加标签、标签重命名 | 打开文件夹（避免测试弹资源管理器） |

- 批量删除 E2E 只做被引用阻止的提示（不真删被引用项）。
- 本地文件操作（reveal/copy/open）不做 E2E，避免测试环境弹窗。

## 六、门禁

- 快测：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run`
- 相关 E2E：`pnpm build && node node_modules/@playwright/test/cli.js test tests/e2e/media-library.spec.ts tests/e2e/media-videos.spec.ts tests/e2e/media-features.spec.ts`（后台跑）
- 发版前全量 E2E。

## 七、风险

- 批量删除必须复用引用检查；被引用项默认跳过并提示，不做静默强删。
- 标签重命名到已有标签会合并；大小写去重沿用 `normalizeTags`。
- 逐个 `update()` 处理标签在大库（数千）可能偏慢；个人量级可接受，后续可改 SQL。
- 主进程拦截方法只接受媒体 URL 且复用现有安全解析，不开任意路径访问。
