# 导航增强：站点状态、图标库、书签与分组布局

- 日期：2026-12-07
- 分级：L2
- 状态：已实现
- 参考：`docs/research/2026-12-07-web-navigation.md`（Homepage 章节）

## 一、站点状态检查

- 宿主新增 `nav.checkLinks { ids: string[] }`：对每个链接做 `HEAD`（失败回退 `GET`），5 秒超时、并发上限 6，返回 `{ results: [{ id, ok, latencyMs }] }`。
- 状态不落盘，只存在于当前会话。
- UI：进入导航页后自动检查一次，工具栏提供「刷新状态」；卡片图标角落显示状态点（绿=在线、红=离线、灰=检查中/未知），hover 显示延迟或离线。
- E2E：`WORKBENCH_DISABLE_SITE_CHECK=1` 时宿主直接返回空结果，测试不依赖外网。

## 二、图标库选择

- 宿主新增 `nav.fetchIconPack { slug, source }`：
  - `dashboard`：`https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/<slug>.svg`
  - `simple`：`https://cdn.simpleicons.org/<slug>`
  - slug 仅允许 `[a-z0-9._-]`，下载 ≤128KB，转为 data URL（与 favicon 同一存储方式）。
- UI 编辑弹窗增加「从图标库选择」：来源切换、slug 输入、内置常用图标快捷网格（GitHub/GitLab/Bilibili/YouTube/Netflix/Spotify/Steam/Discord/Telegram/微信/QQ/知乎/掘金/npm/Docker/Linux/Windows/Apple/Google/Cloudflare/Plex/Jellyfin 等）。
- 失败提示并保留原图标；不改变现有 favicon 抓取流程。

## 三、书签与分组布局

### 数据模型

`NavGroup` 增加字段（旧数据解析时补默认值）：

```ts
interface NavGroup {
  id: string;
  name: string;
  sort: number;
  columns: number;          // 0 = 自适应
  display: 'card' | 'compact'; // compact = 书签/仅图标风格
  collapsed: boolean;
}
```

新增 `nav.setGroupLayout { id, columns?, display?, collapsed? }`；`nav.saveGroup` 保持只改名称。

### UI

- 分组标题右侧增加「⚙」设置弹窗：列数（自适应/2/3/4/6）、显示模式（卡片/紧凑）、默认折叠。
- 分组标题点击折叠/展开（带 chevron），状态持久化。
- 紧凑模式：图标 + 单行标题，网格更密；卡片描述优先显示 `description`，没有才显示域名。
- 等高卡片：网格默认拉伸。

## 四、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `navigation-store` 单测 | 分组布局字段持久化、旧数据默认值、setGroupLayout 校验 | 真实渲染 |
| `navigation-icons` 单测 | `iconPackUrl` 的 slug 校验与两种来源 URL | 真实 CDN 下载 |
| `navigation.spec.ts` | 分组列数/紧凑/折叠切换、状态检查禁用时不报错 | 真实站点在线状态 |
| `pnpm build` | 新方法白名单与 UI 打包 | — |

门禁：快测 + `pnpm build` + `navigation` / `app` E2E。

## 五、不做

- 不做周期轮询与通知；状态只在进入页面/手动刷新时检查。
- 不做搜索引擎切换（Quick Launch 本轮不做）。
- 不引入第三方图标包依赖，只按 slug 在线拉取并缓存为 data URL。
