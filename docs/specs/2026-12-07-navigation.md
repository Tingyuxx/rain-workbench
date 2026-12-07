# 网址导航插件方案

- 日期：2026-12-07
- 分级：L2
- 状态：已实现
- 调研：`docs/research/2026-12-07-web-navigation.md`

## 一、产品范围

- 侧边栏新增「导航」页（独立 UI 插件）。
- 分组 + 站点卡片：新增/编辑/删除、组内拖拽排序、按名称/网址/描述即时搜索。
- 添加站点时自动抓取 favicon 并本地缓存；失败用首字母占位。
- 点击站点用系统默认浏览器打开（仅 http/https）。
- 手动管理数据，不做书签 HTML 导入（后续可加）。

## 二、数据模型

单文件 JSON，存 `<profile>/data/nav-store/data.json`（`@workbench/storage` 的 `JsonStore`）：

```ts
interface NavGroup { id: string; name: string; sort: number }
interface NavLink {
  id: string;
  groupId: string | null;   // null = 未分组
  title: string;
  url: string;
  description: string;
  icon: string | null;      // data:image/...;base64,...，≤128KB
  sort: number;
}
```

## 三、架构与文件

### 新增

| 文件 | 作用 |
|---|---|
| `bundles/navigation/package.json`、`workbench.patch.yml` | bundle 声明：host 插件 `nav-store` + UI 插件 `navigation-ui`（slot: sidebar） |
| `apps/desktop-host/src/navigation-store.ts` | 数据读写、校验（URL 仅 http/https）、CRUD、排序、删除分组时链接转未分组 |
| `apps/desktop-host/src/navigation-icons.ts` | favicon 抓取：`/favicon.ico` → 首页 `<link rel="icon">` 解析；超时 5s、响应 ≤512KB、结果 ≤128KB；导出可单测的 `parseIconHref` |
| `apps/desktop-host/src/navigation-plugin.ts` | RPC 方法注册 |
| `apps/navigation-ui/` | 独立 Vite React 应用：工具条、分组栏、卡片网格、编辑弹窗、拖拽排序；复用 `apps/shared-ui` 的 rpc 与 useModalProps |
| `tests/host/navigation-*.test.ts` | store CRUD/排序/迁移、图标解析纯函数 |
| `tests/e2e/navigation.spec.ts` | 端到端：分组、站点、搜索、排序、编辑、删除、打开 |

### 修改

| 文件 | 改动 |
|---|---|
| `apps/desktop-host/src/index.ts` | `pluginRegistry` 注册 `@workbench/plugin-nav-store`；路由表加 `nav.*` |
| `apps/desktop/src/main/index.ts` | 新增本地方法 `nav.open`：校验 http/https 后 `shell.openExternal`；`WORKBENCH_E2E=1` 时不真打开，只返回结果 |
| `apps/web/src/components/Sidebar.tsx` | 导航项图标映射（Compass） |
| `package.json` | `build:navigation-ui`，接入 `build` / `dev` |
| `tsconfig.web.json` | include `apps/navigation-ui/src/**` |
| `CHANGELOG.md` | `## [Unreleased]` 新增功能条目 |

`electron-builder.yml`、`pnpm-workspace.yaml` 无需改（整目录复制、`apps/*` 已覆盖）。

## 四、RPC 方法（白名单）

`nav.state`、`nav.saveGroup`、`nav.deleteGroup`、`nav.saveLink`、`nav.deleteLink`、`nav.reorderGroups`、`nav.moveLink`、`nav.fetchIcon`、`nav.open`。

- `nav.open` 由 main 本地处理（与 `media.open` 同链路），不转发 host。
- `nav.fetchIcon` 在宿主执行；E2E 用 `WORKBENCH_DISABLE_ICON_FETCH=1` 跳过网络。
- 删除分组不删链接：组内链接 `groupId = null`。
- `nav.reorderGroups` 接收排序后的分组 id 列表。
- `nav.moveLink { id, groupId, index }`：原子地把链接移到目标分组的指定位置（支持跨组拖拽），由宿主重排两组的 `sort`。

## 五、UI 行为

- 顶部：搜索框、新增站点、新增分组。
- 内容区：按分组纵向排列区块（含「未分组」），每块标题 + 卡片网格；分组标题支持重命名、删除、拖拽排序。
- 卡片：图标或首字母、标题、域名；点击打开；hover 显示编辑/删除。
- 编辑弹窗：标题、网址、描述、分组、图标预览与「重新抓取」。
- 完整拖拽（HTML5 DnD，与看板一致）：卡片可在组内或跨组拖动到目标位置；分组标题可拖动排序。

## 六、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| host store 单测 | CRUD、排序、删除分组迁移、URL 协议校验 | 真实磁盘并发 |
| `parseIconHref` 单测 | 相对/绝对 icon 链接、apple-touch-icon、无 icon | 真实站点抓取 |
| `navigation.spec.ts` | 新 profile 侧边栏出现导航、分组与站点增删改查、搜索、拖拽排序、打开调用 | 真实外网图标质量 |
| `app.spec.ts` | 侧边栏导航项存在 | — |

门禁：快测 + `pnpm build` + `navigation` / `app` E2E。

## 七、风险与约束

1. **旧 profile 不会自动启用新 bundle**（已知陷阱），需在设置页开启；文档与交接注明。
2. favicon 依赖外网，失败一律首字母兜底，不阻塞保存。
3. 图标以 data URL 存 JSON，单条上限 128KB，避免数据文件膨胀。
4. E2E 中禁止真正调用 `shell.openExternal`，防止测试弹出浏览器。
5. UI iframe 无外网权限，所有抓取都在宿主完成。
