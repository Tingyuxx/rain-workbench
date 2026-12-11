# 媒体库规格（图片 / 视频）

- 日期：2026-12-06
- 状态：PoC 已验证；M1 图片库、M2 视频库、M3 笔记插入、M4 缩略图已实现
- 调研：`docs/research/2026-12-06-media-library-opensource.md`
- 已确认决策：图片、视频两个独立入口；共享媒体底座；笔记只引用媒体，不复制文件

## 1. 目标

- 图片库、视频库各自独立浏览、搜索、管理。
- 导入后文件进入统一媒体库，原件不被修改。
- 笔记插入媒体时只保存稳定引用；同一媒体可被多篇笔记使用。
- 删除媒体前检查引用，避免笔记出现失效图片/视频。
- 单机、离线、可整体备份。

## 2. 非目标

- 不做账号、多端同步、局域网共享、在线图床。
- v1 不做 AI 分类、人脸、地图、RAW。
- v1 不承诺所有视频格式可播放；MKV/HEVC 等后续转码再评估。
- 不复制开源项目代码，只借鉴架构。

## 3. 总体架构

```text
media 功能包
  ├─ media-store（宿主插件）
  │    ├─ 导入 / 哈希去重 / 元数据 / 标签 / 收藏
  │    ├─ SQLite 索引（node:sqlite）
  │    └─ 媒体文件与缩略图目录
  └─ media-ui（UI 插件，侧边栏「媒体」，页内「图片 / 视频」标签）

main 进程
  └─ workbench-media:// 读取协议（图片、视频 Range 分段）

notes-ui
  └─ 通过宿主 RPC 选择媒体，插入 Markdown 引用
```

- UI 插件只能调用白名单内方法。
- 单个 UI 内的两个标签共用 `media.*` 方法与同一份索引（2026-12-10 由两个侧边栏入口合并）。
- 读取协议只暴露媒体目录，不经过 HTTP 服务。

## 4. 存储

```text
<profile>/data/media-store/media/
  images/2026/12/<uuid>-<原名>.png
  videos/2026/12/<uuid>-<原名>.mp4
  thumbs/images/<uuid>.jpg
  thumbs/videos/<uuid>.jpg
  media.db
```

- 原件按年/月分批，保留可读原名，UUID 前缀避免冲突。
- SHA-256 存数据库，用于去重与完整性校验。
- 缩略图独立存放，可随时重建；删除媒体时一并清理。
- 原件永不改名/移动；v1 不支持媒体重命名，避免笔记引用失效。

### SQLite（PoC 已实现）

```sql
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- image | video
  title TEXT NOT NULL,
  original_name TEXT NOT NULL,
  relative_path TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX idx_assets_sha ON assets(sha256);
CREATE INDEX idx_assets_kind ON assets(kind);
```

- 实测：本机 Node 24 与 Electron 45（`ELECTRON_RUN_AS_NODE`）均可直接用 `node:sqlite`。
- 打包器会把 `node:sqlite` 误写成第三方 `sqlite`；实现中使用 `process.getBuiltinModule('node:sqlite')` 规避。

## 5. 读取协议（PoC 已实现）

- 自定义协议：`workbench-media://asset/<相对路径>`，例如
  `workbench-media://asset/images/2026/12/<id>-a.png`。
- 注册权限：`standard`、`secure`、`supportFetchAPI`、`corsEnabled`、`stream`。
- 安全：
  - hostname 必须是 `asset`。
  - 路径必须落在媒体目录内，拒绝 `..`、绝对路径。
  - 仅允许图片/视频扩展名（png/jpg/webp/gif/avif/mp4/webm/mov/ogg 等）。
- Range：
  - 解析 `Range: bytes=start-end`、`bytes=start-`、`bytes=-suffix`。
  - 合法返回 `206` + `Content-Range` + `Content-Length`。
  - 非法返回 `416`。
  - `Accept-Ranges: bytes` 始终返回。
- 插件 iframe CSP：`img-src ... workbench-media:`、`media-src workbench-media:`。

### PoC 验证结果

- 图片导入后 `net.fetch`：无 Range 返回 `200`，`Range: bytes=0-3` 返回 `206`，`Content-Range` 正确。
- 真实 MP4 样本：`video.readyState > 0`、`duration > 0`、设置 `currentTime = 0.5` 后进度生效 → 视频解码与拖动可用。

## 6. RPC 设计

### PoC 已有

```text
media.import { kind, name, mime, title?, data(base64) } -> MediaAsset
media.list   { kind? } -> { assets: MediaAsset[] }
media.delete { id } -> { ok: true }
```

### v1 计划

```text
media.search { query?, kind?, tags?, favorite? } -> { assets }
media.update { id, title?, tags?, favorite? } -> MediaAsset
media.usage  { id } -> { notes: NoteSummary[] }        # 被哪些笔记引用
media.import { ... } 支持 file/buffer 两种入口
```

- 导入上限 PoC 为 200MB；正式版按内存改为流式或分块，避免 base64 占内存。
- `media.usage` 通过扫描笔记正文中的媒体 URL/ID 计算；删除前调用。
- 笔记 UI 白名单只加 `media.list` / `media.search` / `media.import`（粘贴截图）。

## 7. 笔记引用

- 图片：`![标题](workbench-media://asset/images/2026/12/<id>-a.png)`。
- 视频：v1 先以链接/图片卡片 + 播放按钮呈现，后续做专用视频节点。
- 引用文件不复制；删除媒体前必须检查引用。
- 导出笔记时提供「打包引用媒体」：把 `workbench-media://` 改写为包内相对路径。
- 备份：媒体库与笔记同处 profile，整体复制即可。

## 8. UI 设计

### 图片库

- 顶部：搜索、标签筛选、收藏筛选、导入。
- 网格：懒加载缩略图；点击打开详情（大图、尺寸、大小、标签、引用数）。
- 批量选择与删除（带引用检查）。

### 视频库

- 网格：封面/时长；点击播放。
- 详情：`<video controls>`、尺寸/时长/大小/引用数。
- 支持从笔记/媒体页直接播放，拖动进度。

### 笔记插入

- 工具栏「插入媒体」→ 切换图片/视频库 → 选择 → 插入引用。
- 粘贴截图：自动导入图片库并插入引用。
- 拖入文件：同粘贴。

## 9. 缩略图（已实现）

- 导入时由渲染层生成：图片经 data URL + `<img>` 解码后 Canvas 缩放（最长边 480，JPEG）；视频用隐藏 `<video>` seek 到 10% 抓帧（不引入 ffmpeg）。
- 存入 `thumbs/images|videos/<id>.jpg`，数据库 `thumb_path` / `duration` 记录；删除媒体时一并清理。
- 网格与笔记选择器优先使用缩略图；视频卡显示封面与时长。
- 旧资产不回填（当前媒体库为空）；需要时可后续一次性重建。
- 未引入 `sharp`。

## 10. 里程碑

- **M1 底座 + 图片库（已实现）**：导入、去重、SQLite、协议、图片网格、搜索/标签/收藏、详情编辑、删除引用检查。
- **M2 视频库（已实现）**：视频导入、网格与时长、播放与拖动、详情编辑、删除引用检查。
- **M3 笔记闭环（已实现）**：从媒体库插入图片/视频、粘贴截图入库；导出打包引用媒体仍待补。
- **M4 体验**：缩略图、标签/收藏、搜索、批量操作、虚拟滚动。

## 11. 测试 seam

- 协议：Range 解析（闭区间/开区间/后缀/非法）、路径穿越、扩展名白名单、206/416。
- 存储：导入、去重、图片/视频分库、MIME 校验、删除文件、SQLite 重启后仍在。
- 引用：删除被引用媒体时阻止/提示；导出改写。
- UI/E2E：导入图片、显示、Range 返回、删除；导入视频、`readyState`、`duration`、`currentTime` 拖动。
- 打包：媒体插件随安装包复制，媒体库在干净目录可导入/播放。

## 12. 风险

1. **视频格式**：Chromium 不支持的编码需要转码；v1 明确限制。
2. **大文件内存**：PoC 的 base64 导入不适合大视频；正式版改流式/分块。
3. **缩略图成本**：`sharp` 打包兼容性与 Canvas 性能需实测。
4. **引用一致性**：笔记与媒体分属不同插件，删除检查必须扫描正文；后续可考虑引用索引。
5. **导出**：引用只存 URL，离开工作台必须打包，否则断链。
