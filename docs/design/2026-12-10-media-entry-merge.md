# 媒体入口合并方案（2026-12-10）

## 目标

侧边栏「图片」「视频」两个入口合并为一个「媒体」入口，页内用标签切换两个库。

## 现状

- `bundles/media/workbench.patch.yml` 注册 `media-images`、`media-videos` 两个 sidebar UI。
- `apps/media-ui` 用构建时 `MODE=video` 决定 `kind`，分别构建到两个插件目录。
- E2E 通过 `nav-plugin-media-images` / `nav-plugin-media-videos` 进入。

## 改动

1. `apps/media-ui`：`kind` 改为页面状态（默认图片），新增「图片 / 视频」标签；切换时清理筛选、选中、详情、灯箱与批量状态，并按新 kind 重新加载。
2. 构建：只产出 `apps/desktop/resources/plugins/media-ui`，删除按 mode 的双构建。
3. `bundles/media/workbench.patch.yml`：两个 UI 行合并为 `media-ui`（标题「媒体」），方法白名单不变。
4. 侧边栏：`media-ui` 使用图片图标，顺序放在笔记之后；设置页插件列表随之只剩一个媒体 UI。
5. E2E：入口 testid 改为 `nav-plugin-media-ui`，进入后点 `media-tab-images` / `media-tab-videos`；原有图片库、视频库、批量、笔记插入断言全部保留。

## 不做

- 不做图片/视频混合列表（保留两个独立库）。
- 不改 `media-store` 后端、数据库或标签/批量语义。
- 不改旧 profile 中的历史插件开关记录；旧 id 不再出现在组合结果中，残留记录不参与加载。

## 测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| 标签切换后 `media.search` 携带正确 kind | 列表/导入/标签/批量用错库 | 双库同 id 的极端并发 |
| 侧边栏只渲染一个媒体入口 | 旧入口残留、顺序错乱 | 旧 profile 的视觉残留 |
| E2E media-library / media-videos / media-features / notes-media | 两个库的导入、播放、批量、笔记插入 | 极慢磁盘下的加载时序 |
| app.spec 侧边栏顺序 | 图标/顺序/设置页插件行 | 无 |

## 验证

- `pnpm check`
- `pnpm build`
- E2E：`app`、`media-library`、`media-videos`、`media-features`、`notes-media`；推送前跑全量。

## 已知限制

- 首页「最近媒体」点击视频时只会打开「媒体」入口，默认落在图片标签，需要手动切到视频；不做跨 iframe 的深链传参。
- 旧 profile 若曾单独禁用过 `media-images` / `media-videos`，用户 patch 会留下一条 `patch id not found` 警告，不影响加载。
