# Windows 个人工作台：Electron + Cordis 架构规格（L3 · v3）

- 日期：2026-12-06
- 状态：待用户确认（v3：修正 main / host 进程边界，精简首版）
- 路线：B · Electron + Cordis
- 参考实现：`deepseek-ai/deepseek-harness`（Cordis + Electron；profile/bundle/patch）
- 关联调研：
  - `docs/research/2026-12-06-windows-workbench-architecture.md`
  - `docs/research/2026-12-06-cordis-vs-dotnet-electron.md`

## 1. 目标与非目标

### 目标

1. Windows 个人自用的「功能聚合型」工作台：主窗口 + 导航 + 设置 + 插件管理。
2. 薄内核：窗口、导航、插件生命周期、配置、日志、IPC 由内核负责；功能全部插件化。
3. 功能持续添加：插件与功能包（bundle）可独立开发、启停、reload，不重编内核。
4. 大型功能可放独立进程；大型功能可由多个插件组成。
5. 首版跑通：桌面壳 + 配置分层 + 单插件 bundle + 双插件 bundle + 一个 UI 插件。

### 非目标（首版不做）

- 多用户、账号、云同步、遥测。
- 插件市场、远程安装、自动更新、代码签名。
- dsh 的 AI agent / session / llm / sandbox 等业务包。
- pnpm 插件安装器、远程 catalog、版本兼容豁免。
- 用户自带 bundle 的安装与解析（首版只加载内置 / 开发期 workspace bundle）。
- 插件权限强沙箱；`permissions`、`compatibility.json` 首版不实现。
- 跨平台（仅 Windows）。
- 完整 HMR；首版只做配置级 reload。
- worker 插件进程内热重载（reload = 重启子进程）。

## 2. 与 deepseek-harness 的关系

### 借鉴

| dsh | 本方案 | 备注 |
|---|---|---|
| everything-is-a-plugin | 同一内核，功能全插件 | — |
| Cordis Context + Service + effect | 相同 | 注册即 effect，卸载撤销 |
| profile / bundle / patch 分层 | 相同模型，自建精简加载器 | 不复制 dsh 代码 |
| `package.json` 的 `dsh` 字段 | `workbench` 字段（自创命名） | 字段名与 dsh 不同，避免混淆 |
| desktop（Electron main）与 desktop-host（纯 Node 子进程）分离 | 相同 | **窗口/协议/IPC 在 main；Cordis 在 host 子进程** |
| Host/Client 双 TS 聚合 | **首版不采用** | 本方案 Web 不跑 Cordis，无 Context 合并冲突；后续若做 Cordis Client 插件再拆 |
| vendor Cordis 生态件 | 锁定 npm 版本；M0.5 后再决定是否 vendor | dsh vendor 的是打过补丁的 4.2 alpha，不直接搬 |

### 不照搬

- 不引入 agent/session/llm/sandbox/mcp/team 等业务包。
- 不实现 pnpm 安装、catalog、版本兼容、插件评分。
- 不实现 CLI 启动器、多 profile。
- 不复制 50+ 包规模。
- 不直接复制 dsh 源码：其 vendor 版本与上游 rc 有差异，只借鉴设计。

## 3. 进程边界（关键修正）

Electron 的窗口、`ipcMain`、`protocol`、`globalShortcut`、`Tray`、`Menu`、`utilityProcess`、`app.getPath` **只能在 Electron 主进程使用**。dsh 的 `desktop-host` 是 `ELECTRON_RUN_AS_NODE` 的纯 Node 子进程，只跑 Cordis 与插件，不使用 Electron API。

本方案照此拆分：

```
┌──────────────── apps/desktop（Electron 主进程，唯一使用 Electron API）──┐
│  BrowserWindow / Tray / Menu / globalShortcut / protocol / ipcMain      │
│  启动并监督 desktop-host 子进程（ELECTRON_RUN_AS_NODE）                  │
│  桥接：renderer ⇄ main ⇄ host；fatal 时提示/退出/重启                    │
└───────────────┬───────────────────────────────────────────────────────┘
                │ Node IPC（process.send / process.on）
┌───────────────▼────────────── apps/desktop-host（纯 Node 子进程）──────┐
│  Cordis Context + 内置 Service + 插件 + BundleLoader（profile/patch）    │
│  WorkerSupervisor：fork 独立 Node 进程（worker 插件）                   │
│  通过 Node IPC 向 main 请求窗口/协议/文件等能力                         │
└────────────────────────────────────────────────────────────────────────┘

┌──────────────── apps/web（React，sandbox，无 Node）───────────────────┐
│  主界面、导航、设置、插件页面；经 preload → main → host 通信            │
└────────────────────────────────────────────────────────────────────────┘
```

职责：

| 层 | 负责 | 不负责 |
|---|---|---|
| Electron main | 窗口/托盘/菜单/协议/globalShortcut/ipcMain、Host 进程监督 | 插件业务、Cordis |
| desktop-host（Node） | Cordis Context、插件加载、Service、profile/bundle/patch、WorkerSupervisor | Electron UI/窗口 |
| Web renderer | 界面、导航、iframe 容器 | Node/Electron/插件 Node 代码 |
| worker 子进程（host fork） | 大型/高风险 worker 插件 | UI |

Host 崩溃策略（首版）：main 监听 exit；非正常退出时提示并退出应用（后续再做自动重启）。M0.5 验证启动/退出顺序。

## 4. 分层模型：profile + bundle + patch

运行中的工作台由有序层叠加：

```
内置 bundle patch（按 profile 选择顺序）
  → profile 的 bundle 选择
  → user 的 workbench.patch.yml
  → 启动参数 --patch（临时覆盖）
```

### profile

- 首版固定在 `userData/profile/`：
  - `package.json`：`workbench.profile.bundles` 列出启用的 bundle；
  - `workbench.patch.yml`：用户补丁。
- 首版只有 `desktop` 一个 profile，不做多 profile。

### bundle

- 一个 bundle 是一个包，`package.json` 声明（自创字段）：
  - `workbench.bundle.patch`: patch 文件路径（字符串或数组）；
  - `workbench.client`（可选）：UI 入口；
  - `workbench.profile.bundles`（可选）：profile 模板。
- bundle patch 用显式 `insert` 声明插件行：

```yaml
# bundles/example-suite/workbench.patch.yml
- insert:
    - id: example.hello
      name: "@workbench/plugin-hello"
      config: {}
    - id: example.files
      name: "@workbench/plugin-files"
      config: { root: "./data" }
```

### patch 语义（与 dsh 对齐）

- 行字段：`id`（可选，未给则用 `name`）、`name`（模块名）、`config`、`disabled`。
- **插入必须显式 `insert`**；不带 `insert` 的项是「按 id 覆盖」。
- 按 id 覆盖：`config` **整体替换**（不深合并）；`disabled` 可单独写。
- 未命中 id：记录诊断并跳过，**不插入新行**（避免拼错 id 变成新插件）。
- 层顺序：内置 bundle → profile bundle 选择 → user patch → `--patch`；同 id last-write-wins。
- 两套开关：
  - 关闭整个 bundle：改 `profile.bundles` 列表；
  - 关闭单个插件行：只改 user patch 中最后一条匹配的 `disabled`。
- 重复 `id` 的 `insert` 直接报错。

## 5. 技术栈与版本

| 项 | 选择 | 说明 |
|---|---|---|
| 运行时 | Electron 当前 stable | 锁 lockfile |
| Node | Node LTS ≥ 22 | `.nvmrc` |
| 语言 | TypeScript 5.x | **首版单一 Host tsconfig**；Web 独立 tsconfig |
| UI | React 18/19 + Vite | Web |
| 构建 | electron-vite（main/preload/renderer）+ Vite（web）或 tsdown（host） | M0 先 PoC；Host 为独立 Node 入口时可能需要单独打包 |
| 打包 | electron-builder（NSIS） | Windows |
| 插件内核 | `cordis@4.0.0-rc.14` 精确锁定 | 只在 kernel 包 import（运行时） |
| 生态件 | `schemastery`（配置校验）；include/group/loader/hmr 按 M0.5 结论选用 | 首版可以自建简单 patch loader，只复用 schemastery |
| IPC 校验 | `zod` | 外部输入 |
| 包管理 | pnpm workspace | 严格依赖 |
| 测试 | Vitest + Playwright | 分层快测 |

注：dsh vendor 的 Cordis 是 4.2.0-alpha 并带补丁，行为不能直接假设；本方案只用 npm 上的 rc.14 与公开 API。

## 6. 插件契约

### 三种形态

| 形态 | 运行位置 | 适合 | 隔离 |
|---|---|---|---|
| `host` | desktop-host 的 Cordis Context | 轻量、可信、提供 Service | 进程内 |
| `worker` | 独立 Node 进程（desktop-host fork） | 重计算、AI、易崩溃、第三方 | 独立进程 |
| `client` | Web，独立源 iframe | 纯界面插件 | 独立 origin + postMessage |

首版实现 `host` + `client`；`worker` 在 M4 已接入（由 desktop-host fork 独立 Node 进程）。

### 插件包声明（`package.json.workbench`）

```json
{
  "name": "@workbench/plugin-hello",
  "version": "0.1.0",
  "workbench": {
    "kind": "host",
    "entry": "dist/host.js",
    "ui": "dist/ui/index.html",
    "contributes": {
      "commands": [{ "id": "hello.say", "title": "打招呼" }],
      "views": [{ "id": "hello.view", "title": "示例", "slot": "sidebar" }]
    }
  }
}
```

首版简化：

- 不做 `activation` 懒加载；插件随 bundle 启动加载（字段可后置）。
- 不做 `permissions`、`compatibility`、`services` 版本；Service 依赖由 Cordis `inject` 处理，manifest 里只记录展示信息。
- `entry`/`ui` 必须在包目录内，路径校验见第 9 节。

### Cordis 插件写法与资源释放

- 导出 `apply(ctx, config)` 或 Service 子类；用 `inject` 声明依赖。
- 副作用必须 `ctx.effect()` 注册并在 disposer 中释放。
- Host 侧 Electron 资源由 main 持有；Host 通过 IPC 请求，不在 Host 内直接调用 Electron。
- 退出顺序：main 先通知 host `shutdown` → host `await ctx.dispose()` → main 关窗口、退出。

## 7. 内置 Service（Host 契约）

| Service | 能力 |
|---|---|
| `logger` | 分插件命名空间日志 |
| `config` | 插件/bundle 配置读写 + schemastery 校验 |
| `commands` | 命令注册/执行 |
| `rpc` | Host 向 main/Web 暴露白名单方法 |
| `plugins` | 插件状态、启停、reload |
| `bundles` | bundle 状态、启用/禁用、patch 读写 |
| `bridge` | Host 向 main 请求窗口/协议/worker 等能力（异步） |

## 8. 跨进程通信

### 8.1 三条链路

1. **Web ↔ main**：preload + `contextBridge` + `ipcMain/ipcRenderer`。
2. **main ↔ host**：Node IPC（`child.send` / `process.send`），统一 envelope。
3. **host ↔ worker**：`child_process.fork` + `process.send` / `process.on('message')`。

### 8.2 envelope

```ts
{ id: string, method: "bundle.list" | "plugin.toggle" | ..., params: unknown }
{ id: string, result?: unknown, error?: { code: number, message: string, data?: unknown } }
```

- zod 校验参数；错误码 `-32600/-32601/-32602/-32603` + `1000+` 业务错误。
- main 校验 `event.senderFrame === mainWindow.webContents.mainFrame` 且 URL 属于应用主源。

### 8.3 client 插件 UI

- main 侧注册 `workbench-plugin` 自定义 scheme（app ready 前 `registerSchemesAsPrivileged`，standard/secure）。
- URL 形如 `workbench-plugin://<id>/index.html`；Host 页面用 `app://`，确保跨源。
- iframe：`sandbox="allow-scripts allow-same-origin"`，禁止 top-navigation/popups/modals。
- postMessage 校验 `origin` + `source` + 一次性 nonce；回发精确 `targetOrigin`。
- CSP 由 `protocol.handle` 注入；宿主与插件各自独立 CSP。

### 8.4 worker（M4，已实现）

- 由 desktop-host 使用 `child_process.fork(entry)` 托管独立 Node 进程，通道 `process.send` / `process.on('message')`。
  - 原因：desktop-host 已是纯 Node 子进程，直接 fork 可避免 main↔host 二次桥接；隔离与崩溃重启语义等同。
- Host 侧为 worker 声明的方法注册 Promise 代理 handler。
- 崩溃时 pending 请求立即 reject；默认最多重启 3 次，间隔 `500ms * 次数`。
- worker 入口随 `resources/host` 一起打包（如 `<插件id>.js`）。

## 9. 目录结构

```
听雨工作台/
├─ package.json
├─ pnpm-workspace.yaml
├─ tsconfig.host.json          # Host 侧（首版单聚合）
├─ tsconfig.web.json           # Web 侧
├─ tsconfig.json               # references
├─ docs/
│  ├─ research/
│  └─ specs/
├─ apps/
│  ├─ desktop/                 # Electron main：窗口/协议/ipcMain/打包
│  ├─ desktop-host/            # 纯 Node 子进程：Cordis + 插件
│  └─ web/                     # React
├─ packages/
│  ├─ boot/
│  │  ├─ kernel/               # Cordis 适配层
│  │  ├─ app-boot/             # profile/bundle/patch 加载
│  │  └─ plugin-host/          # 插件发现、校验、启停、reload
│  ├─ host/
│  │  ├─ services/             # logger/config/commands/rpc/plugins/bundles/bridge
│  │  ├─ workers/              # worker 协议（M4）
│  │  └─ ipc/                  # main↔host envelope
│  ├─ shared/
│  │  ├─ protocol/             # IPC 类型与 schema
│  │  ├─ plugin/               # 插件字段类型与校验
│  │  └─ bundle/               # bundle/patch 类型与校验
│  └─ client/
│     └─ plugin-view/          # iframe 容器 + postMessage
├─ bundles/
│  └─ example-suite/
│     ├─ package.json
│     └─ workbench.patch.yml
├─ plugins/
│  ├─ hello/
│  └─ files/
├─ tests/
├─ resources/                  # 内置 bundle/patch、图标
└─ release/                    # gitignore
```

- **首版只加载内置/workspace bundle**：构建时通过 electron-builder `extraResources` 放入 `resources/`，必要时 `asarUnpack`；不扫描 `userData` 中的外部 bundle。
- 开发期用 pnpm workspace 链接；打包后依赖解析必须在 M0.5 / M5 验证（pnpm symlink + asar + extraResources）。

## 10. 安全边界

- BrowserWindow：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`。
- preload 白名单、CJS；不暴露 `ipcRenderer/require/process`。
- CSP（宿主，以 `apps/web/index.html` 为准）：`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:* http://localhost:*; frame-src workbench-plugin:; object-src 'none'; base-uri 'none'; form-action 'none'`。
- CSP（插件 UI）：每插件独立注入，禁止远程脚本。
- 插件 Node 代码只在 host/worker；Web 永不加载。
- 不可信插件强制 `worker`；`host` 仅内置/确认可信。
- patch、`package.json.workbench`、IPC 参数全部 schema 校验；入口路径 realpath + `path.relative` 校验，处理大小写、8.3 短名、junction、UNC。
- 首版不下载、不安装外部包；bundle 只能引用 workspace 中已存在的插件。
- 日志脱敏。
- 插件/bundle 加载失败隔离：标记 `failed`/`degraded`，不影响其他；Web 容器加 error boundary。

## 11. 里程碑与验收

| 里程碑 | 内容 | 验收标准 |
|---|---|---|
| M0 脚手架 | pnpm workspace、Host/Web tsconfig、electron-vite、React、ESLint、Vitest、目录骨架 | `pnpm typecheck:host`、`typecheck:web`、`lint`、`test --run` 全绿（至少 1 个 smoke）；`pnpm dev` 打开空窗口 |
| M0.5 垂直切片 | main 启动 host 子进程 → host 创建 Cordis + 1 插件 → renderer 经 preload/main/host 调用命令 → main 注册自定义 scheme 加载 1 个 iframe | 一条完整链路跑通；记录 IPC 延迟、Host 启动/退出顺序、Cordis 在 Node 子进程加载结论；失败触发回退评估 |
| M1 内核 | kernel 适配层 + 内置 Service + app-boot 单层加载 + 单插件 bundle | 插件命令可执行；reload 资源计数一致；插件错误不拖垮 Host |
| M2 配置分层 | profile + bundle + patch 叠加、显式 insert、按 id 覆盖、行级 disabled、bundle 开关 | 上层 patch 覆盖下层；错 id 只报诊断不新增行；重复 id 报错；开关只改 user patch |
| M2.5 多插件 bundle | 双插件 bundle（一个 service + 一个 consumer）+ 同 id 去重 | bundle 整体启停；同 id 只加载一次；缺失 Service 时错误可读 |
| M3 Web UI | apps/web + 导航 + 设置 + client 插件 iframe 容器 | 插件 UI 加载并可经 postMessage 调用 host 方法；origin/nonce 校验生效；iframe 无 Node |
| M4 worker | desktop-host fork 独立 Node 进程 + JSON-RPC + 崩溃重启 + worker 插件 | 请求往返成功；强杀后重启；超时/pending reject 正确 |
| M5 打包 | electron-builder NSIS、图标、内置 bundle 解析、干净 Windows 冒烟 | 干净 Windows 10/11 安装启动；内置 bundle/插件可加载；卸载干净；**不承诺用户外部 bundle** |

性能基线（M0.5 定测量法，M5 定门限）：

- 冷启动：`app.whenReady` → 主窗口 `ready-to-show`，5 次中位数；
- 空载内存：main + host + renderer + GPU；
- bundle/插件启动、停止、reload 耗时；
- 跨链 IPC 往返 p50/p95（Web→main→host）；
- worker 崩溃恢复。
- 首版记录；M5 后设不超过基线 20% 的回归门限。

## 12. 测试 seams

| Seam | 能抓到 | 漏掉 |
|---|---|---|
| patch/字段解析（单测） | 字段错误、显式 insert、未命中、重复 id、路径穿越 | 真实 Cordis 加载 |
| Cordis 适配层（单测+集成） | API 误用、Service 注册/释放、reload 残留 | Cordis 内部状态、ESM 旧模块泄漏 |
| 资源计数（集成） | handler/timer/window/shortcut 重复或未释放 | 异步悬挂 |
| 分层叠加（集成） | 层顺序、config 整体替换、disabled、bundle 开关 | 真实插件崩溃 |
| 跨链 IPC（集成） | Web→main→host 序列化、错误码、senderFrame | 进程崩溃、真实负载 |
| Host 生命周期（E2E） | 启动、退出顺序、fatal 处理 | 长时泄漏 |
| worker（E2E，M4） | 启动、超时、崩溃重启、pending reject | 资源竞争 |
| client iframe（E2E） | 加载、origin/nonce、sandbox、布局 | 复杂交互、样式 |
| 打包冒烟（E2E/手动） | 路径、依赖、内置 bundle 加载、安装卸载 | 特定机器、杀毒 |

原则：先写失败用例再修；每个改动文件至少一条证据；核心改动（preload、IPC、patch/plugin schema、kernel、自定义协议、打包）补集成测试。

## 13. 风险与回退

| 风险 | 应对 | 回退条件 |
|---|---|---|
| Cordis 4 rc API 变化 | 适配层 + 精确锁 + 契约测试 | 成本过高 → 自建插件层（同一 patch/插件契约） |
| Cordis ESM 与 Electron main/host | M0.5 定加载策略；只运行时在 kernel import | 无法稳定加载 → 自建插件层 |
| ESM reload 旧模块无法 GC | 限制 reload 次数；生产以重启为主 | 泄漏不可接受 → 进程重启 |
| main/host 双进程复杂度 | 首版只做一条垂直切片；Host 崩溃退出；后续再加自动重启 | 双进程不稳定 → Cordis 直接放 main |
| patch 语义复杂 | 显式 insert、按字段覆盖、未命中诊断；单测覆盖 | 仍出错 → 退化为单层插件清单 |
| electron-vite 多入口/ESM | M0 PoC；Host 可改用 tsdown/tsup，Web 用 Vite | 构建无法收敛 → Host 直接跑在 main |
| 打包后依赖解析 | extraResources + asarUnpack；M5 干净机器验证 | 解析失败 → 插件内置为主、外部 bundle 后置 |
| client iframe 隔离/样式 | 独立 scheme + origin/nonce + CSP；备选独立窗口 | iframe 不满足 → 独立 BrowserWindow |
| Electron 体积/内存 | 记录基线，不追求极致 | 不可接受 → 评估 Tauri/.NET |
| 原生模块 ABI | 纯 JS 优先；必须时 `@electron/rebuild` | 无法重建 → 外部进程 |
| 单实例/崩溃恢复未做 | 首版后置，记录限制 | 需要时补 |

## 14. 开发约定（历史）

> **历史记录**：本文第 14–17 节为 M0 立项阶段的计划与待定项，已随实现推进作废，仅作历史留存。
> 当前开发约定以 `AGENTS.md` 为准；架构以本文第 1–13 节为准。

- **Git**：建议 `git init`；`main` + `feat/<name>`。
- **快测**：`pnpm typecheck:host`、`pnpm typecheck:web`、`pnpm lint`、`pnpm test --run`、`pnpm dev`。
- **合并门禁**：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run && pnpm build`。
- **禁改目录**：`node_modules/`、`dist/`、`release/`、`.git/`、各包 `dist/`。
- **高风险目录**：`packages/boot/kernel/`、`packages/boot/app-boot/`、`packages/host/ipc/`、`packages/host/storage/`、`packages/shared/`、`apps/desktop/`、`apps/desktop-host/`、打包配置。
- **文件规模**：单文件 ≤ 400 行，React 组件 ≤ 250 行。
- **插件/bundle**：独立包、独立 `package.json`、独立版本；业务逻辑不进内核。

## 15. 待用户拍板（历史，均已确认）

1. **首版分层**：做精简版 profile/bundle/patch（推荐），还是先只做单层插件清单？
2. **插件声明**：`package.json.workbench`（推荐）还是独立 `manifest.json`？
3. **配置校验**：`schemastery`（推荐，Cordis 生态）还是 `zod` 统一？
4. **首版范围**：M0–M3 + M2.5（worker 后置），可以吗？
5. **应用名**：暂用「听雨工作台」？

（已确认：React、pnpm、client 插件独立源 iframe、借 dsh 架构做精简版。）

## 16. PoC 必须证实的假设（历史，均已证实）

1. main 启动 `ELECTRON_RUN_AS_NODE` host 子进程，preload → main → host 的 IPC 往返与 Host 启动/退出/fatal 顺序；
2. Cordis rc.14 在纯 Node host 子进程中加载与 reload；`@cordisjs/include/group/loader/hmr` 与 schemastery 的可用性（或自建 patch loader）；
3. Host 崩溃时 main 的行为（提示/退出/重启）可接受；
4. patch 语义：显式 insert、按 id 覆盖、config 整体替换、disabled 单键、last-write-wins、重复 id 报错；
5. desktop-host `fork` 独立 Node 进程 + JSON-RPC（M4 已验证）；
6. `workbench-plugin://` 自定义 scheme 的 origin、CSP、iframe storage、nonce；
7. sandbox preload 打成 CJS 可用；
8. 打包后内置 bundle 与 workspace 插件的路径/依赖解析（pnpm symlink、asar、extraResources）；
9. schemastery 覆盖插件配置与 patch 校验；
10. 精简分层仍能保持「加功能不重编内核」。

## 17. 下一步（历史）

用户确认第 15 节 1–5 项后，进入阶段 5：先做 M0 脚手架与 M0.5 垂直切片；切片结果决定继续或回退。每次改动跑快测，核心改动补测试。
