# 开源网址导航项目调研

- 日期：2026-12-07
- 档位：standard（2–3 个代表项目 + 官方仓库一手信息）
- 用途：为本项目「网址导航」插件做功能与实现取舍

## 一、代表项目（GitHub API，2026-12-07）

| 项目 | 星数 | 许可 | 技术 | 定位 |
|---|---:|---|---|---|
| [Lissy93/dashy](https://github.com/Lissy93/dashy) | 27,165 | MIT | Vue | 自托管仪表盘，分组 + 图标包 + 搜索 |
| [hslr-s/sun-panel](https://github.com/hslr-s/sun-panel) | 5,432 | MIT | Vue | 服务器/NAS 导航面板，可视化操作 |
| [sissbruecker/linkding](https://github.com/sissbruecker/linkding) | 未核（README 可读） | MIT | Python | 书签管理，自动元数据与图标 |
| [WebStackPage/WebStackPage.github.io](https://github.com/WebStackPage/WebStackPage.github.io) | 静态站 | — | Bootstrap | 纯静态分类导航页 |

## 二、功能对照（仅取一手 README/文档明确写到的点）

- **Dashy**：`items` 字段含 `title`、`url`、`icon`、`description`、`tags`、`target`、`hotkey`；按 `sections` 分组，多页面；搜索支持名称/域名/标签即时过滤，方向键 + Enter 打开；图标支持 `favicon` 自动抓取（默认第三方 favicon API，可切 `local` 直取 `/favicon.ico`）、Font Awesome/Simple Icons/Emoji/图片 URL/本地图标；配置存单文件 YAML。
- **linkding**：书签 + 标签模型；自动抓取网站名称、描述和图标；支持 Netscape 书签 HTML 导入导出；批量编辑。
- **Sun-Panel**：可视化零代码管理，支持 Iconify 图标库；README 未明确给出 favicon 抓取、搜索、拖拽排序细节。
- **WebStack**：纯静态分类导航，图标为仓库内固定尺寸图片，无后台与搜索说明。

## 三、对本项目的取舍

1. **数据模型**：采用「分组 + 链接」两层（Dashy 的 sections/items 简化版），链接字段 `title` / `url` / `icon` / `description` / `groupId` / `sort`。个人几十条数据，单文件 JSON（`@workbench/storage` 的 `JsonStore`）足够，不引入 SQLite。
2. **图标**：Dashy 默认依赖第三方 favicon 服务，不符合本项目离线优先；linkding 的做法是服务端抓取并缓存。本项目采用**宿主直抓 + 本地缓存**：先请求 `/favicon.ico`，失败再解析首页 `<link rel="icon">`，成功后将图片字节转为 data URL 存进链接记录；失败用首字母占位。不使用 Google/DuckDuckGo 等外部图标服务。
3. **搜索**：数据量小，前端即时过滤 `title` / `url` / `description` 即可，不在宿主做索引（与 Dashy 一致）。
4. **排序**：首批做组内拖拽排序 + 编辑弹窗改分组；跨组拖拽暂不做（Sun-Panel 的完整可视化拖拽成本更高）。
5. **打开方式**：全部用系统默认浏览器打开（用户已确认），不内嵌 webview；main 进程校验仅放行 `http/https`。
6. **导入导出**：首批不做，后续可参照 linkding 的 Netscape HTML 格式。

## 四、未查清与风险

- Sun-Panel README 的详细功能未能完整读取（raw 404），仅采用仓库页可确认的信息。
- linkding 星数与具体 favicon 缓存实现未逐一核对源码；图标方案以 Dashy 文档与 linkding README 的「自动抓取」描述为依据，具体抓取顺序属于工程实现取舍。
- favicon 抓取需要外网；E2E 中通过环境变量禁用，避免测试依赖网络。
