# 性能优化方案：笔记数据层缓存 + iframe 常驻

- 日期：2026-12-07
- 分级：L2（涉及 `apps/desktop-host/**` 高风险目录 + `apps/web`）
- 目标：不改任何功能，只降低重复开销

## 一、现状（证据）

1. **笔记每次操作全量读盘**
   - `apps/desktop-host/src/notes-store.ts:256` `readAll()` 串行 `readNote` 读取所有 `.md`。
   - `list`（`:276`）、`search`（`:356`）、`links`（`:377`）、`resolveTitle`（`:418`）全部依赖 `readAll`。
   - 前端 `apps/notes-ui/src/App.tsx:72` `refreshList()` 同时调 `notes.search` + `notes.list`，一次操作触发两次全量扫描；启动流程约触发 4 次（list → 搜索 → 列表 → links）。
   - 保存 `App.tsx:156` 后再次 `refreshList()` + `refreshLinks()`，又各扫一遍。

2. **切页面卸载 iframe**
   - `apps/web/src/App.tsx:216-250`：`tab` 不是 `plugins` 时 `PluginsPage` 整体卸载 → iframe 销毁；切回重载 1.7MB 包并重建 Crepe 编辑器。

## 二、变化（要做什么）

### #1 NotesStore 内存缓存（`apps/desktop-host/src/notes-store.ts`）

- 新增 `Map<id, { mtimeMs, size, note }>` 缓存。
- `readAll()` 改为：`readdir` 列文件 → 对每个文件 `stat` → 命中且 `mtimeMs`+`size` 未变则用缓存；否则重读该文件并更新；删除已消失文件的缓存条目。
- `writeNote()` 成功后 `cache.delete(note.id)`；`delete()` 后同样失效。保证本进程写入后读到最新。
- `read(id)` 保持单文件直读、不进缓存（外部编辑立刻正确）。
- 外部用编辑器直接改 `.md`：靠 `stat` 的 `mtimeMs`/`size` 感知，仍能保真。
- 已知限制：同一毫秒内、大小不变的外部写入可能漏检（极罕见）；本应用写入走显式失效，不受影响。

### #1b notes-ui 去重复查询（`apps/notes-ui/src/App.tsx`）

- `refreshList()`：无查询、无标签时只调 `notes.list` 一次，列表与标签都从它推导；有查询/标签时维持 `search` + `list`。

### #2 iframe 常驻（`apps/web/src/App.tsx`）

- `PluginsPage` 改为常驻渲染，外包一层 `div`，随 `tab` 切换 `display: contents` / `none`。
- 效果：工作台↔设置↔插件切换不再卸载/重载 iframe。
- 不在本次范围：笔记↔图片/视频 插件互切仍按 `key` 重挂（可评估后续保留全部 iframe）。

## 三、不做什么

- 不改 RPC 契约、bundle 白名单、数据格式。
- 不动媒体库网格、缩略图、导入链路（后续批次）。
- 不保留多插件 iframe 常驻（内存成本，另议）。

## 四、测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| `tests/host/notes-store.test.ts` 新增：外部新增/修改 `.md` 后 `list/search` 反映；`save/delete` 后 `list` 立即反映；重复 `list` 稳定 | 缓存正确性与失效 | 真实磁盘时序之外的外部写（同毫秒同大小） |
| `tests/e2e/` 新增：打开笔记 → iframe 元素挂 load 计数 → 切工作台 → 切回 → 计数 0 且 notes-app 可见 | iframe 未被卸载重挂 | iframe 内部细微状态（用可见性兜底） |

## 五、门禁

- 快测：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run`
- 重测：`pnpm test:e2e`（内部先 build）
- 不改打包/协议，无需 `pnpm package:win`。

## 六、风险

- `apps/desktop-host/**` 高风险：缓存正确性由 mtime/size 校验 + 写后失效 + 新增测试兜底；`read(id)` 不进缓存降低外部编辑风险。
- `apps/web` 布局：`display:contents` 包装不改变 flex 布局；E2E 可见性覆盖。
