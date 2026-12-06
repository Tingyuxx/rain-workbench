# Windows 个人工作台：技术栈与插件架构调研

- 日期：2026-12-06
- 调研档位：`deep`
- 时效窗口：以 2025–2026 一手资料为主，旧资料注明日期
- 关联上下文：个人自用 Windows「功能聚合型」桌面工作台；薄内核 + 插件模块；少数模块本身是大型功能项目；个人开发、长期迭代

## 顶层结论

推荐 **.NET 10 + WPF（+ WebView2）+ 双模插件架构**：轻量可信模块在进程内经独立 `AssemblyLoadContext` 加载，大型功能模块放到独立子进程，通过 JSON-RPC / 命名管道通信，内核负责进程监督。这套组合在 Windows 原生体验、系统 API 集成、启动与内存开销、个人维护成本之间最平衡。

若把「开发速度和 UI 灵活度」置于「体积与内存」之上，选 **Electron**；Tauri 的轻量优势在 Windows 上依赖系统 WebView2 且实测并不稳定，除非明确需要 Rust 或极小安装包，否则不作为首选。

一条关键认知：**.NET 的 `AssemblyLoadContext` 是程序集加载隔离，不是安全或崩溃隔离边界**。大型模块必须用进程边界隔离，不能指望 ALC 热插拔。

## 非显而易见发现

- **ALC 卸载是协作式的，不是强制的**：`Unload()` 只是发起，线程栈、静态字段、事件订阅、timer 回调、GC 句柄、`TypeDescriptor` 缓存都可能让卸载永远无法完成。官方明确它不适合频繁热插拔。（[.NET unloadability](https://learn.microsoft.com/en-us/dotnet/standard/assembly/unloadability)，2026-03）
- **ALC 不能作为安全边界**：官方原文指出不可信代码不能安全加载进受信任的 .NET 进程，需要隔离时应使用操作系统/虚拟化能力。（[.NET plugin tutorial](https://learn.microsoft.com/en-us/dotnet/core/tutorials/creating-app-with-plugin-support)，2026-11）
- **Tauri 在 Windows 上并不比 Electron 更省内存/启动**：一份社区基准显示 Tauri 发布版内存 313/181 MB、启动 658 ms，Electron 为 282/84 MB、193 ms；Tauri 的 ≈3 MB 构建体积前提是系统已带 WebView2。（[基准仓库](https://github.com/Elanis/web-to-desktop-framework-comparison)，2026-12；口径有限，需本机复测）
- **成熟的插件产品都把「UI」与「插件执行」分离**：VS Code 的 Extension Host 独立运行扩展、UI 只渲染贡献点；跨 host 只传数据，命令参数会被 JSON 化。（[VS Code Extension Host](https://code.visualstudio.com/api/advanced-topics/extension-host)）
- **JetBrains 用「每插件一个 classloader」解决依赖版本冲突，但不解决崩溃/安全**；隔离要分级理解：classloader 管依赖，进程管崩溃与安全。（[IntelliJ class loaders](https://raw.githubusercontent.com/JetBrains/intellij-sdk-docs/master/topics/basics/plugin_structure/plugin_class_loaders.md)）
- **WinUI 3 的未打包部署不是「复制 exe」**：需要 Windows App SDK 运行时/引导程序、VC++ Redistributable、按架构 MSIX、DDLM 等整套部署矩阵，且历史上有自包含/单文件启动失败 issue。（[Windows App SDK deployment](https://learn.microsoft.com/en-us/windows/apps/windows-app-sdk/deployment-architecture)，2026-11）
- **.NET 单文件会让 `Assembly.Location` 返回空字符串**，直接影响「按文件路径发现插件」；插件应留在外部目录，用 `AppContext.BaseDirectory` / `Environment.ProcessPath` 定位。（[.NET single file](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/overview)，2026-12）

## 核心对比

| 维度 | .NET 10 + WPF | Electron | Tauri v2 |
|---|---|---|---|
| 插件发现/动态加载 | 无官方插件框架；ALC + manifest 自建，成熟可行 | 无插件框架；main/utility 可 require，renderer 需打包 | 无通用插件框架；sidecar + capability 自建 |
| 进程隔离大型模块 | 需自建独立进程 + IPC | 官方 `UtilityProcess` / 独立 `BrowserWindow`，成熟 | 官方 sidecar（任意语言），较成熟 |
| 依赖隔离/版本管理 | 每插件一个 ALC + `AssemblyDependencyResolver`；契约程序集须共享 | 共享同一 Node/Chromium 版本，无按模块版本隔离 | sidecar 可带自己的运行时；Rust 侧通常编译进主程序 |
| Web 内容 | WebView2 官方支持 | 内建 Chromium | 系统 WebView2（版本随机器） |
| 体积/内存（Windows） | 原生、无浏览器内核，体积/内存优；具体数字待本机实测 | 构建体积约 374 MB，内存较高但行为可预测 | 约 3 MB 起（前提系统有 WebView2）；实测内存/启动不占优 |
| 部署复杂度 | 中：自包含体积大；框架依赖需运行时；单文件有坑 | 低-中：自带运行时，但原生模块需按 ABI 重编译 | 中-高：WebView2 分发策略、sidecar 按架构三元组打包、权限配置 |
| 开发速度 / UI 灵活度 | 中（XAML 较传统，可嵌 WebView2） | 高（Web 生态最强） | 中-高（Web UI，但 Rust 后端有学习成本） |
| 许可 | MIT | MIT | MIT OR Apache-2.0 |
| 长期维护 | 依赖微软运行时，可控 | Electron 大版本升级需重建原生模块 | 系统 WebView 差异、sidecar 跨架构维护 |

## 三套候选架构

### 方案 A（推荐）：.NET 10 + WPF + WebView2，双模模块

```
Shell 内核 (WPF)
  ├─ 窗口 / 导航 / 托盘 / 设置 / 日志 / 更新
  ├─ 模块管理器：扫描 manifest、加载、启停、健康检查
  ├─ 轻量可信模块：进程内，每模块独立 AssemblyLoadContext + 独立数据目录
  ├─ 大型模块：独立子进程（EXE/服务），JSON-RPC / 命名管道
  └─ UI：WPF 原生控件 + WebView2 承载复杂界面
模块契约：manifest.json + IModule 接口 + 命令/贡献点 + 激活事件
```

- **适配理由**：个人自用、仅 Windows，原生 API（文件、进程、系统、热键）最顺手；启动快、内存省；大型模块天然外置进程，避免 ALC 卸载与崩溃问题。
- **成本/风险**：WPF UI 开发比 Web 慢；插件系统、进程监督、IPC 均需自建；.NET 单文件与插件路径有已知坑；需选 .NET 10（LTS）而非可能已过支持期的 8/9。
- **验证方式**：先做「内核 + 1 个进程内模块 + 1 个独立进程模块」的 PoC，实测启动时间、内存、IPC 延迟、插件加载/卸载。

### 方案 B：Electron + React/Vue

```
Main 进程
  ├─ 窗口管理 / 菜单 / 托盘 / 更新
  ├─ 模块注册表（manifest 驱动）
  ├─ 轻量模块：utilityProcess 或主进程 require
  └─ 大型/UI 模块：独立 BrowserWindow（独立 renderer 进程）
Renderer：React/Vue + contextBridge 受控 API
```

- **适配理由**：开发速度、UI 灵活度、npm 生态最强；进程模型官方成熟（utilityProcess / 独立 BrowserWindow），大型模块隔离最省心。
- **成本/风险**：体积约 374 MB、内存偏高；原生模块需按 Electron ABI 重编译；Electron 大版本升级是长期成本；安全默认值需正确配置（contextIsolation、sandbox、CSP）。
- **验证方式**：PoC 测空应用安装包体积、冷启动、常驻内存；验证一个独立窗口模块与一个 utilityProcess 后台任务。

### 方案 C：Tauri v2 + Web UI + sidecar

```
Rust Core + WebView 前端
  ├─ 窗口 / 命令 IPC / 权限 capability
  ├─ 轻量逻辑：Rust 命令，编译进主程序
  └─ 大型模块：sidecar 独立进程（任意语言）
```

- **适配理由**：安装包小（前提系统有 WebView2）；大型无 UI 模块可用 sidecar 隔离；前端可用 Web 技术。
- **成本/风险**：Windows 实测内存/启动不优于 Electron；系统 WebView 版本差异；sidecar 需按目标架构提供二进制并配置权限；Rust 学习与工具链成本；UI 模块无法用 sidecar 隔离。
- **验证方式**：PoC 在干净 Windows 上验证 WebView2 缺失场景、sidecar 打包与权限、安装包体积。

## 生产级约束与口径风险

- **ALC 硬限制**：卸载协作式；线程、静态缓存、timer、GC 句柄、`TypeDescriptor`/`XmlSerializer` 均可能阻止卸载；原生库不随 ALC 卸载；共享契约程序集必须留在默认 ALC。
- **进程边界才是可靠隔离**：崩溃隔离、安全隔离、内存回收，最终都要靠独立进程；个人项目应把它设计成「可选外置」而非一开始就全上。
- **部署计价**：.NET 自包含单文件体积大、压缩会增启动延迟与内存；Electron 自带 Chromium 但行为可预测；Tauri 的「小」依赖系统 WebView2（离线安装器 +127 MB，固定运行时 +180 MB）。
- **口径提示**：体积/内存/启动基准受机器、口径（是否含子进程）、打包方式影响大，所有数字只作方向参考，必须本机复测。
- **许可**：五栈核心均为宽松许可（MIT / Apache-2.0），个人闭源/商用均可行；需保留版权与许可声明，注意微软 OS/runtime 的单独条款。

## 未查清缺口

- **高置信（一手已核实）**：.NET ALC 机制与卸载限制；WebView2 支持 WPF/WinUI；Electron 进程模型与安全默认值；Windows App SDK 部署矩阵；各栈许可证；VS Code/JetBrains 插件机制关键事实。
- **中/低置信（推算或间接）**：WPF 具体体积/内存/启动数字（未找到可复现基准）；Avalonia 的体积、稳定性、插件支持（官方页抓取失败，仅确认 MIT）；Tauri Windows 实测数字（社区基准，口径有限）。
- **未查清缺口**：Electron N-API 原生模块是否免重编译；Tauri `tauri-plugin-*` 动态加载细节；PowerToys 模块/进程模型一手材料；.NET 8/9 官方支持终止日期（需查 lifecycle 页）；WPF 跨 ALC 动态加载 XAML/资源的行为（需实测）。

## 建议下一步

1. 用户拍板技术栈方向（推荐 A：.NET 10 + WPF + 双模模块）。
2. 进入 `oil-plan`，把「薄内核 + manifest 契约 + 双模模块 + 进程监督 + IPC」写成可执行方案，并定义 PoC 验收标准。
3. PoC 必测：冷启动时间、常驻内存、插件加载/卸载、独立进程 IPC 延迟与崩溃重启、干净 Windows 上的部署。
