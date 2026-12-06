# 媒体库开源方案调研（图片 / 视频）

- 日期：2026-12-06
- 目标：为「听雨工作台」设计独立的图片库、视频库，并让笔记只引用媒体
- 方法：GitHub API 检索与官方 README/文档核对；星标数为 2026-12-06 抓取
- 结论：**共享媒体底座 + 图片/视频两个独立入口**；文件入库、SQLite 索引、应用内流式协议、笔记按 ID 引用

## 一、参考项目对比

| 项目 | 星标 | 技术栈 | 存储与索引 | 缩略图 / 视频 | 可借鉴点 |
|---|---:|---|---|---|---|
| [immich](https://github.com/immich-app/immich) | 120,960 | TypeScript / NestJS / Postgres / Redis | 原始文件在文件系统，元数据在 Postgres；后台任务队列 | 后台生成缩略图、提取元数据、视频转码；HTTP 流式播放 | 原件/派生文件/索引分层；重活放后台任务 |
| [photoview](https://github.com/photoview/photoview) | 6,573 | Go / SQLite 或 Postgres | 扫描目录建索引 | 自动缩略图，视频做 web 优化 | SQLite 足够个人规模；扫描式导入 |
| [photoprism](https://github.com/photoprism/photoprism) | 40,514 | Go | 本地文件 + 数据库 | AI 分类、缩略图、转码 | 功能重，个人插件不宜照搬 |
| [LibrePhotos](https://github.com/LibrePhotos/librephotos) | 8,194 | Python / React | 服务端数据库 + 文件 | 人脸、相册、缩略图 | 参考相册与标签设计 |
| [pigallery2](https://github.com/bpatrik/pigallery2) | 2,356 | TypeScript | 目录优先、低资源 | 缩略图、视频 | 目录优先适合简单导入 |
| [lap](https://github.com/julyx10/lap) | 4,678 | Rust 桌面端 | 本地数据库 + XMP sidecar；原文件不动 | 缩略图、RAW 预览、重复清理 | **最接近本地优先理念**：非破坏、原件不动、元数据独立 |
| [Hive](https://github.com/mohaneddz/Hive) | 3 | Tauri + React + SQLite | SQLite（WAL）+ 后台任务 + 文件监听 | 图片/视频缩略图、增量索引 | 桌面本地库的最小架构参考（项目很小，仅作结构参考） |
| [Joplin](https://github.com/laurent22/joplin) | 57,485 | TypeScript / Electron | 附件 = 数据库记录 + 本地资源文件，按 ID 引用 | 图片/音频/视频/PDF 内嵌 | **笔记引用附件**的成熟先例：链接存 ID，不存路径 |
| [digiKam](https://github.com/KDE/digikam) | 811 | C++ / Qt | 本地相册数据库（SQLite/MySQL）+ sidecar | 缩略图、标签、人脸 | 老牌本地照片管理，元数据与相册模型可参考 |

> 星标只表示关注度，不代表代码质量或适合直接复用；本项目只借鉴架构，不复制代码。

## 二、开源项目的共同模式

1. **原始文件与派生文件分离**：原件单独存；缩略图、转码、预览放缓存目录，可随时重建。
2. **索引与文件分离**：SQLite/Postgres 存元数据（标题、时间、尺寸、时长、哈希、标签、收藏），文件系统存内容。
3. **导入即复制入库**：不依赖用户原始路径，原始文件保持不动；重复文件按内容哈希跳过。
4. **按稳定 ID 引用**：笔记/相册保存媒体 ID，而不是文件名或路径；重命名文件不影响引用。
5. **重活异步化**：缩略图、EXIF/视频元数据、转码放后台任务，导入先返回、进度后补。
6. **浏览与播放分离**：列表用小图/懒加载；视频用支持分段（Range）的读取方式，才能拖动进度。
7. **删除要顾引用**：先查引用关系，再决定禁止删除或提示。
8. **备份优先**：库目录整体可复制；导出笔记时能把引用媒体一起打包。

## 三、针对听雨工作台的设计建议

### 3.1 模块划分

```text
media 功能包
  ├─ media-store（宿主插件，共享底座）
  │    ├─ 导入 / 哈希去重 / 元数据 / 标签 / 收藏
  │    ├─ SQLite 索引（node:sqlite）
  │    └─ workbench-media:// 读取协议（图片、视频 Range）
  ├─ media-images（UI 插件，侧边栏入口「图片」）
  └─ media-videos（UI 插件，侧边栏入口「视频」）
```

- 两个 UI 各管自己的浏览体验；存储、索引、导入、读取共用一套，避免两份数据。
- 笔记 UI 通过宿主 RPC 读取媒体列表并插入引用；权限白名单只加只读方法与受限导入方法。

### 3.2 存储布局

```text
<profile>/data/media-store/media/
  images/2026/12/<uuid>-<原名>.<ext>
  videos/2026/12/<uuid>-<原名>.<ext>
  thumbs/images/<uuid>.jpg        # 可重建
  thumbs/videos/<uuid>.jpg        # 可重建
  media.db                        # SQLite 索引
```

- 原件按年月分批，保留可读原名；文件名冲突用 UUID 前缀。
- 哈希（SHA-256）存数据库，用于去重与完整性校验。
- 缩略图放独立目录，删除后可按原件重建。

### 3.3 SQLite 可行性（已实测）

- 本机 Node 24 与 Electron 45 的 `ELECTRON_RUN_AS_NODE` 环境都能直接使用内置 `node:sqlite` 的 `DatabaseSync`，无需 `better-sqlite3` 原生模块，规避 Electron ABI 与打包重建问题。
- 单文件 `media.db` 适合个人规模；后续需要全文检索可加 FTS5。

### 3.4 读取协议与视频播放

- 新增 `workbench-media://` 协议，注册时开启 `stream: true`，只允许读媒体目录、只允许图片/视频扩展名。
- 图片直接返回文件；视频需要支持 `Range` 请求（返回 206 与 `Content-Range`），否则无法拖动进度。
- 插件 iframe 的 CSP 增加 `img-src workbench-media:; media-src workbench-media:`。

### 3.5 笔记引用格式

```md
![会议白板](workbench-media://image/<asset-id>)

视频可以用同样的稳定地址，或后续做专用视频卡片节点。
```

- 引用只存 ID，媒体重命名/移动不影响笔记。
- 删除媒体前扫描笔记正文中的引用；被引用时阻止删除或二次确认。
- 导出笔记时提供「连同引用媒体打包」，把 `workbench-media://` 改写成包内相对路径。

### 3.6 导入与缩略图

- 导入：文件选择、拖入、粘贴截图；复制入库，原件不被修改；同哈希直接复用。
- 图片缩略图：v1 可先用懒加载原图；量大时再接 `sharp`（N-API，需打包验证）或渲染进程 Canvas 生成。
- 视频缩略图：v1 可在 UI 里用 `<video>` 取首帧 + Canvas 导出；后续再评估 ffmpeg。
- 视频格式：v1 只保证 Chromium 能直接播放的 MP4/WebM；MKV/HEVC 等后续转码，不承诺全格式。

### 3.7 删除、回收与备份

- 媒体删除先查引用；被引用时提示「被 N 篇笔记使用」。
- 可先移入回收站目录，而不是直接删除。
- 媒体库与笔记在同一个 profile 下，整体备份即可；不依赖外部服务。

## 四、v1 范围建议

**做**
- 媒体底座：导入、哈希去重、SQLite 索引、列表/搜索/标签/收藏、读取协议。
- 图片库：网格、详情、批量选择、插入笔记。
- 视频库：网格、播放器（支持拖动）、插入笔记。
- 笔记：从媒体库选择插入；粘贴截图自动入库并插入。
- 引用保护：删除前检查笔记引用。

**暂不做**
- AI 分类、人脸、地图、EXIF 地图、RAW、相册共享、移动端同步。
- 视频转码与全格式兼容。
- 复杂的相册层级与智能整理。

## 五、风险与待验证

1. **视频 Range 播放**：自定义协议能否稳定支持拖动，需要在 Electron 45 上做最小 PoC；不行则退回只给媒体用的本机回环 HTTP 服务。
2. **缩略图方案**：`sharp` 的打包与 N-API 兼容性需验证；Canvas 方案内存开销需实测。
3. **大图库性能**：网格虚拟滚动、分页与缩略图必须一起做，否则 1000+ 图片会卡。
4. **导出完整性**：引用只存 ID，离开工作台时必须打包媒体，否则笔记图片失效。
5. **许可**：上述项目多为 AGPL/GPL 或未声明许可；只借鉴架构，不复制代码。

## 六、来源

- Immich：https://github.com/immich-app/immich ；架构文档 https://github.com/immich-app/immich/blob/main/docs/docs/developer/architecture.mdx
- Photoview：https://github.com/photoview/photoview
- PhotoPrism：https://github.com/photoprism/photoprism
- LibrePhotos：https://github.com/LibrePhotos/librephotos
- Pigallery2：https://github.com/bpatrik/pigallery2
- lap：https://github.com/julyx10/lap
- Hive：https://github.com/mohaneddz/Hive
- Joplin：https://github.com/laurent22/joplin ；附件说明 https://joplinapp.org/help/apps/attachments/
- digiKam：https://github.com/KDE/digikam
- 抓取日期：2026-12-06
