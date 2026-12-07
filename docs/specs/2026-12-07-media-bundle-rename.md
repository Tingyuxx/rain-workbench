# 媒体 bundle 目录改名（media-poc → media）

- 日期：2026-12-07
- 分级：L2
- 状态：已实现

## 一、现状

- bundle 的 id 直接取目录名：`apps/desktop-host/src/profile-store.ts` 的 `discoverBundles` 用 `entry.name`。
- 启用状态存在 `<profile>/package.json` 的 `workbench.profile.bundles`，旧 profile 里是 `media-poc`。
- `packages/shared/src/profile/profile.ts` 的 `normalizeProfile` 会过滤掉不认识的 id，所以目录改名后旧 profile 里的 `media-poc` 会被静默丢弃，媒体库变成未启用。
- 插件 id（`media-store`、`media-images`、`media-videos`）和数据目录（`data/media-store`）都与目录名无关，不受影响。
- 打包 `electron-builder.yml` 的 `extraResources` 整目录拷贝 `bundles`，改名无额外配置。
- UI 构建产物在 `apps/desktop/resources/plugins/media-images|media-videos`，与目录名无关。

## 二、改动清单

| 文件 | 改动 |
|---|---|
| `bundles/media-poc/` → `bundles/media/` | `git mv` |
| `bundles/media/package.json` | name 改为 `@workbench/bundle-media` |
| `pnpm-lock.yaml` | 重新生成 workspace 条目（`pnpm install`） |
| `packages/shared/src/profile/profile.ts` | `normalizeProfile` / `parseProfileJson` 增加可选 `aliases` 参数，解析时先做 id 映射 |
| `apps/desktop-host/src/profile-store.ts` | `readProfile` 传入 `{ 'media-poc': 'media' }` |
| `tests/host/profile.test.ts` | 新增旧 id 映射用例（保留启用/禁用状态） |
| `tests/e2e/app.spec.ts` | `bundle-media-poc` → `bundle-media` |
| `README.md` / `docs/handoff.md` | 目录与说明更新，移除「历史遗留」备注 |
| `CHANGELOG.md` `## [Unreleased]` | 记录目录改名 |

## 三、迁移策略（待确认）

旧 profile 兼容：解析 profile 时把 `media-poc` 映射为 `media`。

- 旧 profile 启用了 `media-poc` → 媒体库继续启用（状态保留）。
- 旧 profile 禁用了 `media-poc`（列表里没有）→ 媒体库仍不启用。
- 不做一次性磁盘写回：每次读取映射结果一致；用户在设置页切换任意 bundle 时会自然写回新 id。避免读函数带写副作用。
- 无 profile 文件的新用户照常默认启用全部 bundle（含 `media`）。

## 四、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/profile.test.ts` 别名用例 | 旧 id 映射、启用/禁用状态保留、未知 id 仍被过滤 | 真实磁盘文件读写 |
| `tests/e2e/app.spec.ts` | 设置页能看到 `bundle-media` 并切换 | 旧 profile 的真实迁移路径 |
| 手工验证（可选） | 用旧 profile 启动，媒体库仍启用 | — |

## 五、不做

- 不改历史 specs（`docs/specs/*.md` 属历史设计记录）。
- 不改插件 id、数据目录 `data/media-store`、媒体协议。
- 不做 bundle id 与目录名解耦（超出本次范围）。
