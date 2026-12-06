# Cordis vs .NET/WPF vs Electron：桌面工作台路线详细对比

- 日期：2026-12-06
- 调研档位：`deep`（基于 2026-12-06 一手抓取与三路并行调研）
- 时效窗口：2025–2026
- 关联上下文：个人自用 Windows「功能聚合型」工作台；薄内核 + 插件模块；少数功能为大型项目；个人开发、长期迭代

## 顶层结论

1. **Cordis 是「插件层」而不是「桌面层」**：它提供插件、Service、`inject` 依赖注入、生命周期、effect、reload/HMR，但不提供窗口、UI、打包、进程隔离。要变成 Windows 桌面软件，必须配一个外壳。
2. **最自然的 Cordis 落地是 Electron + Cordis**：主进程跑 Cordis 内核与插件，renderer 只做 UI，大型插件放 `utilityProcess`。插件体验和开发速度最好，代价是 Electron 的体积/内存与 Cordis 的 API 不稳定。
3. **.NET 10 + WPF 是另一种独立路线**：原生轻量、启动快，但 Cordis 那套插件/DI/热重载要自己造，热重载和插件生态远不如 Cordis 现成。
4. **Tauri + Cordis 不推荐作为首选**：Cordis 面向 Node，Tauri 后端是 Rust、前端在系统 WebView 里跑；要跑 Cordis 需要额外的 Node 宿主或受限前端环境，集成复杂度最高。

如果认可 Cordis 的插件哲学、愿意用 TypeScript/Node，选 **Electron + Cordis**；如果更看重原生轻量、不想引入 Node/Chromium 运行时，选 **.NET 10 + WPF + 自建插件内核**。

## Cordis 事实基线

| 项目 | 事实 | 出处 / 置信度 |
|---|---|---|
| 定位 | “Meta-Framework of Spatiotemporal Composability”（时空可组合性元框架） | GitHub 仓库描述；官方 |
| 版本 | `cordis@4.0.0-rc.14` | npm registry；官方 |
| 许可 | MIT | GitHub API / package.json；官方 |
| 运行环境 | Node.js 生态；`main: lib/index.js`，无 `browser` 字段；仓库主题含 `nodejs` | GitHub / npm；官方 |
| 依赖 | `@standard-schema/spec`、`cosmokit` | package.json；官方 |
| 相关包 | `core`、`hmr`、`cli`、`server`、`http`、`timer`、`fs`、`group`、`include`、`env`、`package-manager` 等 16 个子包 | GitHub contents API；官方 |
| 核心机制 | 插件 + Service；`inject` 声明依赖；`ctx.effect()` / `ctx.on()` 安装可逆副作用；reload/teardown 撤销注册；事件有 `emit/waterfall/parallel/serial/bail` | DeepSeek Harness 的 cordis-primer 文档；T1/T2 |
| 生态用例 | 被 DeepSeek Harness 以 vendor 方式作为插件框架（技术预览）；Koishi 系同源 | cordis-primer；官方 |
| 活跃度 | 10.2k+ stars，2026-12-05 仍有推送 | GitHub API；官方 |
| 稳定性 | 官方明确：“API is not yet stable and may change without notice”；文档仍在建设中 | README；官方 |
| 桌面集成 | 未发现官方 Electron/Tauri 集成方案或桌面案例 | 未查清缺口 |

**关键判断（合理推断）**：Cordis 是 Node 运行时库，可直接运行在 Electron 主进程或 `utilityProcess`；不能直接在开启 sandbox 的 renderer 中运行（renderer 无 Node 环境）。

## 三条路线定义

### 路线 A：.NET 10 + WPF + 自建插件内核

```
WPF Shell（窗口 / 导航 / 托盘 / 设置 / 日志）
  ├─ 插件管理器：扫描 manifest，每个轻量模块一个 AssemblyLoadContext
  ├─ 大型模块：独立 EXE/服务进程，JSON-RPC / 命名管道
  └─ UI：WPF 原生控件 + WebView2
契约：IModule 接口 + manifest + 命令/贡献点 + 激活事件
```

- 插件层需要自建：加载、DI、生命周期、事件、配置、卸载。
- 热重载受限：ALC 卸载是协作式的，复杂插件卸载容易失败；更适合“加载后不频繁卸载”。
- 原生 API（文件、进程、系统、热键）最顺手；体积小、启动快。

### 路线 B（Cordis 首选）：Electron + Cordis

```
Electron Main（Node）
  ├─ 创建 Cordis Context：core 插件 + 工作台服务（window / ipc / config / log）
  ├─ 业务插件：Cordis 插件（Service / inject / effect）
  ├─ 插件管理器：manifest 发现、加载、reload
  ├─ 大型无 UI 插件：utilityProcess（每个一个独立进程）
  └─ IPC：ipcMain / ipcRenderer + contextBridge
Renderer（React/Vue）：只做 UI，通过受控 API 调用主进程
```

- Cordis 直接提供：Service 容器、`inject` 依赖、生命周期、effect、reload/HMR。
- UI 贡献点、窗口管理、菜单、托盘、IPC 协议、插件打包仍需自建（Cordis 不提供）。
- 跨进程插件需要自建 service 代理：renderer/main 与 utilityProcess 之间的 JSON-RPC。
- Cordis 4 是 ESM 包，Electron 主进程需启用 ESM 或打包转 CJS；Electron 大版本升级需回归。

### 路线 C：Electron + 自建插件层（对照项）

- 用 Electron 的进程模型，但插件/服务/生命周期全部自己实现。
- 比路线 B 灵活、不依赖不稳定 API；但工作量大，热重载和依赖管理要重新造轮子。
- 适合不想引入 Cordis、但确定要用 Electron 的情况。

### 路线 D：Tauri + Cordis（附录）

- Tauri 后端是 Rust，前端在系统 WebView 中运行。
- 要让 Cordis 跑起来，需要额外的 Node sidecar/host，或在 WebView 前端注入 Node 兼容层；两者都增加复杂度。
- 除非明确要 Tauri 的安装包优势且愿意承担集成成本，否则不推荐。

## 横向对比

| 维度 | A：.NET 10 + WPF | B：Electron + Cordis | C：Electron + 自建 |
|---|---|---|---|
| 桌面外壳 | 原生 WPF，成熟 | Electron 窗口，成熟 | Electron 窗口，成熟 |
| 插件模型 | 自建（ALC + manifest） | **Cordis 现成** | 自建 |
| 依赖注入 / Service | 自建或引入 DI 容器 | **Cordis 现成** | 自建 |
| 生命周期 / effect | 自建 | **Cordis 现成** | 自建 |
| 热重载 | 弱（ALC 卸载不可靠） | **强（reload/HMR，进程内插件）** | 中（需自建） |
| 大型模块隔离 | 独立进程 + IPC（自建） | `utilityProcess`（官方）+ IPC（自建协议） | 同 B |
| UI 能力 | WPF + WebView2 | Web 技术最强 | Web 技术最强 |
| 体积 / 内存 | **优**（原生，约几十 MB 级，待实测） | 差（构建体积约 374 MB，内存偏高） | 同 B |
| 启动速度 | **快** | 中（基准约 193 ms，含 Electron 启动） | 同 B |
| 开发速度 | 中 | **快（TS + Web + Cordis）** | 中 |
| 学习曲线 | C#/XAML + 自建插件概念 | TS + Cordis 概念（Service/effect/inject） | TS + 自建概念 |
| 打包部署 | 中（自包含体积大；单文件有坑） | 低-中（自带运行时；原生模块需 ABI 重编译） | 同 B |
| 生态成熟度 | 高（.NET/WPF 成熟稳定） | 中（Electron 成熟，Cordis 桌面生态弱） | 高（Electron 生态） |
| API / 维护风险 | 低（微软 LTS） | **高（Cordis API 未稳定、文档不完整）** | 低（自建可控） |
| 安全模型 | 进程内插件不可信需外置 | Cordis 插件同 Node 权限；不可信插件需 utilityProcess | 同 B |
| 最适合 | 原生轻量、系统集成、长期稳定 | 认可 Cordis、追求插件体验与开发速度 | 要 Electron 但不想依赖 Cordis |

## 各路线取舍

### A：.NET 10 + WPF

**优势**
- 原生 Windows 体验、启动快、内存省；系统/文件/进程/热键 API 最顺手。
- .NET 生态成熟稳定，LTS 支持可预期。
- 大型模块可用独立进程，边界清晰。

**代价 / 风险**
- 插件层从零造：加载、DI、生命周期、事件、配置、卸载。
- 热重载弱：ALC 卸载是协作式的，复杂插件（线程、静态缓存、timer、原生库）容易卸载失败。
- 插件需编译为 .NET 程序集，动态添加功能的门槛高于 JS。
- WPF UI 开发比 Web 慢。

**验证**：PoC 做 1 个进程内插件 + 1 个独立进程插件，测冷启动、内存、IPC 延迟、插件加载/卸载。

### B：Electron + Cordis

**优势**
- Cordis 直接解决插件/Service/DI/生命周期/effect/reload，最贴合“功能不断添加”的诉求。
- Electron 进程模型成熟，大型插件可放 `utilityProcess` 或独立窗口。
- Web UI 开发快、生态大。

**代价 / 风险**
- 体积约 374 MB、内存偏高；原生模块需按 Electron ABI 重编译。
- **Cordis 4.0 仍是 rc，官方明说 API 不稳定、文档建设中**；升级可能破坏。
- 没有官方 Electron 桌面集成：窗口、菜单、托盘、UI 贡献点、IPC 协议、插件打包都要自建。
- 生态偏 Koishi/DeepSeek Harness 类 Node 应用，桌面案例少。
- 跨进程插件与 Cordis 服务模型需要额外代理层，复杂度上升。
- 安全：Cordis 插件拥有 Node 权限，不可信插件必须进程隔离。

**验证**：PoC 在 Electron main 中创建 Cordis Context，加载 2 个插件（一个提供 service、一个消费），验证 reload；再验证一个 `utilityProcess` 插件。

### C：Electron + 自建

**优势**：不依赖不稳定 API，完全可控；Electron 进程模型成熟。
**代价**：插件/DI/生命周期/热重载全部自己造，工作量最大。
**验证**：同 B，但不引入 Cordis。

### D：Tauri + Cordis

**优势**：安装包小（有前提）；sidecar 可隔离大型模块。
**代价**：Cordis 是 Node 侧，Tauri 是 Rust + 系统 WebView，需要额外 Node 宿主或兼容层；集成复杂度最高；Windows 实测内存/启动不优于 Electron。
**结论**：非首选。

## 推荐与决策建议

| 你的偏好 | 推荐 |
|---|---|
| 认可 Cordis、主力语言 TS/Node、能接受 Electron 体积与 Cordis API 不稳定 | **B：Electron + Cordis** |
| 要原生轻量、系统集成、长期稳定、不想引入 Node/Chromium | **A：.NET 10 + WPF + 自建内核** |
| 确定用 Electron，但不想承担 Cordis 不稳定风险 | C：Electron + 自建 |
| 明确要极小安装包且愿意做 Rust/Node 集成 | D：Tauri + Cordis（先 PoC） |

**我的倾向**：如果 Cordis 是你主动提出的、且你熟悉 TS 生态，**B 最省心**——它直接把你想要的插件能力买现成，代价主要在 Electron 体积和 Cordis 的 rc 风险。若你更在意长期稳定与原生体验，**A 更稳**。

## 未查清缺口

- **高置信（一手已核实）**：Cordis 的版本、MIT、Node 定位、Service/inject/effect/reload 机制、API 不稳定声明；Electron 进程模型；.NET ALC 限制。
- **中/低置信（推断）**：Cordis 可在 Electron main/utilityProcess 运行；Cordis 4 ESM 在 Electron 中的具体接入方式；跨进程 Cordis 服务代理的可行实现。
- **未查清缺口**：Cordis 是否有浏览器构建；是否有 Electron/Tauri 社区集成案例；Cordis 4.0 正式版时间与迁移成本；.NET 10 下 WPF 的实际体积/内存基准；Cordis HMR 在跨进程插件上的行为。

## 建议下一步

1. 用户拍板路线（B / A / C / D）。
2. 进入 `oil-plan`，把选定路线写成可执行方案：内核边界、插件契约、进程模型、IPC 协议、PoC 验收。
3. PoC 必测：Cordis 在 Electron main 的加载与 reload（若选 B）；或 .NET 插件加载/卸载与独立进程 IPC（若选 A）。
