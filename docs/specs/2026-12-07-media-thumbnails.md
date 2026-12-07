# 媒体缩略图方案

- 日期：2026-12-07
- 分级：L2（涉及 `apps/desktop-host/**` 高风险目录、`apps/media-ui`、main 的 CSP）
- 目标：图片/视频导入时生成缩略图，网格与笔记选择器改用缩略图；视频卡显示封面与时长

## 一、现状（证据）

- 图片网格直接加载原图：`apps/media-ui/src/App.tsx:290-295`。
- 视频卡每张都 `<video preload="metadata">`，会同时拉取视频元数据：`apps/media-ui/src/App.tsx:38-55`。
- 宿主只存原件，`MediaAsset` 无缩略图字段：`apps/desktop-host/src/media-store.ts:10-22, 225-302`。
- 媒体协议允许根目录下任意 jpg/png；`thumbs/` 路径可直接复用：`apps/desktop/src/main/media-assets.ts:5-18, 63-90`。
- 插件页 CSP 的 `media-src` 只有 `workbench-media:`：`apps/desktop/src/main/index.ts:244`；抓帧需要 blob。
- 当前 profile 媒体数量为 0（已计数），暂不需要给旧资产回填。

## 二、方案

1. **渲染层生成缩略图**（新文件 `apps/media-ui/src/thumbnails.ts`）
   - 图片：复用导入时已读出的 data URL，经 `<img>` 解码后 canvas 缩放到最长边 480 → JPEG 质量 0.8（透明图铺白底）。
   - 视频：`URL.createObjectURL(file)` + `<video>` → `loadeddata` → seek 到 `min(1s, 10%)` → canvas 抓帧 → JPEG；同时读取 `duration`。
   - 8 秒超时、任何失败都不阻断导入。
   - 从本地 `File` 直接解码，不经过 `workbench-media://`，无跨域/画布污染问题。
2. **RPC**：`media.import` 增加可选 `thumb`（JPEG data URL）与 `duration`；不新增方法，bundle 白名单不变。
3. **宿主 media-store**
   - SQLite 增列 `thumb_path TEXT`、`duration REAL`（`PRAGMA table_info` + `ALTER TABLE` 迁移）。
   - 导入时写 `thumbs/images|videos/<id>.jpg`（写失败不阻断导入）；返回 `thumbUrl` 与 `duration`。
   - 删除媒体时一并删除缩略图；`init` 创建 thumbs 目录。
4. **展示**
   - 网格：有 `thumbUrl` 用 `<img loading="lazy">`；视频卡显示封面 + 时长，不再为每张卡加载视频元数据；无缩略图回退原行为。
   - 笔记媒体选择器同样优先 `thumbUrl`，视频项显示封面。
5. **CSP**：插件页 `media-src` 增加 `blob:`（仅抓帧用）。
6. **拆分 media-store**：为避免继续超过 400 行（当前 466 行），把类型、Zod 校验与纯函数抽到 `media-format.ts`。

## 三、不做

- 旧资产自动回填缩略图（当前无数据；后续需要时再加）。
- 引入 `sharp` / ffmpeg；虚拟滚动与批量操作。

## 四、测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| `tests/host/media-store.test.ts`：带/不带 thumb 导入、duration、删除清 thumb、迁移列存在 | 存储与迁移正确性 | 真实解码质量 |
| `tests/host/media-assets.test.ts`：thumbs 路径解析 | 协议可读取缩略图 | 浏览器解码 |
| E2E 图片：卡片 `img[src*="/thumbs/"]` 且 `naturalWidth>0` | 缩略图真实生成并被使用 | 旧资产回填 |
| E2E 视频：卡片封面 img + 时长文本 | 抓帧与时长落库 | Chromium 不支持的编码（回退） |

- 改 CSP 后必须跑媒体 E2E（`media-library`、`media-videos`、`notes-media`）。

## 五、门禁

- 快测：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run`
- 重测：`pnpm test:e2e`（内部 build）

## 六、风险

- 视频抓帧依赖 Chromium 解码；不支持的格式抓帧失败，回退原 `<video>` 卡。
- 导入单文件会多一次解码/抓帧耗时，有超时兜底。
- CSP 仅放宽 `media-src blob:`，影响面有限。
