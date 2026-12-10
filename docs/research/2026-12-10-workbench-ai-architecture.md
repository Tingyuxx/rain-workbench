# 听雨工作台 AI 能力技术选型调研

- 日期：2026-12-10
- 范围：为 Electron + Cordis 个人工作台增加 AI 功能；对比「薄客户端直连 API / Pi Agent SDK / DeepSeek Harness / 自研工具循环」
- 置信度：路线方向明确；具体工程约束中「可嵌入性」有几处待实测（见第 6 节）

## 0. 一句话结论

第一期**不要**引入 DeepSeek Harness 或 Pi 这类完整 agent 运行时。先用「薄客户端直连 OpenAI 兼容 API」做文本类 AI（润色 / 摘要 / 分类 / 问答）；等需要「AI 操作工作台（读笔记、查财务、多步任务）」时，再引入工具循环层——轻量自研，或届时评估 `pi-agent-core`。DeepSeek Harness 适合**借鉴架构**（同为 Cordis 插件化 + seam 设计），不适合整体嵌入。

## 1. 两个候选到底是什么（一手核实）

### 1.1 DeepSeek Harness（DSH）

- 定位：官方开源的 **agent harness**，原文 "open-source agent harness developed by DeepSeek AI"；"built on an **everything-is-a-plugin** architecture and powered by **Cordis**"；默认启动 Web UI（`127.0.0.1:3080`）。来源：`https://github.com/deepseek-ai/deepseek-harness`（README，2026-12 访问）。
- 形态：monorepo 组件包 `@deepseek-ai/dsh-*`，覆盖 shell / fs / session / tools / sandbox / user-approval / skill / compaction / system-prompt / llm-deepseek 等 seam。来源：npm `@deepseek-ai/dsh-tools`（latest 与 next/alpha 并存）。
- 可嵌入性：包本身是 ESM、带 `main` 与完整 `exports`、类型声明，理论上可 `import`；但 README **只给出 CLI/Web 启动方式**（`npx @deepseek-ai/dsh web`），未承诺「嵌入式 SDK」，也未给 Electron 集成示例。`@deepseek-ai/dsh-tools` 的 peerDependencies 绑定 `@deepseek-ai/cordis`、`dsh-llm`、`dsh-agent`、`dsh-sandbox`、`dsh-session`、`dsh-user-approval` 等整套服务，单独摘取成本高。
- 成熟度：npm 上 `latest` 仍是 `0.0.1-rc.1`，`next` / `alpha` 并存 → **API 尚不稳定**。
- 许可证：MIT。

### 1.2 Pi Agent SDK

- 定位：原文 "Pi is a **minimal, extensible agent harness** that you can make your own"；明确提供 "**Pi TypeScript SDK**"，可在 print/JSON 模式、RPC 或 SDK 中嵌入应用，并有真实集成案例 OpenClaw。来源：`https://github.com/earendil-works/pi`（README）。
- 包结构：
  - `@earendil-works/pi-agent-core`：agent runtime with tool calling and state management（偏底层运行时）
  - `@earendil-works/pi-coding-agent`：交互式编码 agent CLI
  - `@earendil-works/pi-ai`：多 provider 统一 LLM 调用层（OpenAI / Anthropic / Google 等）
- 可嵌入性：**明确支持 TypeScript SDK 嵌入**，比 DSH 更适合作为库用。npm 上 `pi-agent-core` 的 `main`/`exports` 完整、ESM、带类型声明。
- 安全：README 明确 "Pi does **not** include a built-in permission system for restricting filesystem, process, network, or credential access"，需自行容器化/沙箱。
- Node 要求：新版 `>=22.19`（旧版有 `legacy-node20` 标签）。本仓 Electron `^45.6.1`、开发 `node >=24`，满足。
- 许可证：MIT。

## 2. 路线对比

| 路线 | 本质能力 | 依赖重量 | 与 Cordis / Electron 适配 | 安全边界 | 第一期成本 | 适合阶段 |
|---|---|---|---|---|---|---|
| A 薄客户端直连 | 文本生成 / 分类 / 摘要 | 极低（一个 fetch 封装） | 天然适配，走宿主或主进程请求 | 只有网络出站，可控 | 最低 | 现在就能做 |
| B `pi-ai` 作 LLM 层 + 自研工具循环 | 文本 + 工具调用 / 多步 | 中低 | SDK 可嵌入，工具复用现有 RPC | 工具白名单自行控制 | 中 | 「AI 操作工作台」起步 |
| C `pi-agent-core` 嵌入 | 完整 agent 运行时 | 中高 | TS SDK 可嵌入；需处理 Electron 打包/asar | **无内置权限，需自建审批/沙箱** | 中高 | 需要成熟多步 agent |
| D 整体嵌入 DSH | 完整 agent harness | 高 | 与 Cordis 同源但用 `@deepseek-ai/cordis` fork，插件上下文不互通 | 自带 sandbox/approval seam，较放心 | 高、且版本 rc 不稳 | 想做独立 agent 平台 |
| E 自研 harness | 完整但定制 | 高 | 完全自控 | 完全自控 | 最高 | 长期战略 |

补充：`pi-ai` 与 `pi-agent-core` 出自同一 monorepo（MIT），可以只取 `pi-ai` 做「多 provider 客户端」而不引入 agent 运行时，这是 B 路线低成本的关键。

## 3. 落到本仓的硬约束

1. **Electron 内置 Node 才决定能不能嵌 agent runtime**：系统 Node 版本不算数。Electron 45 内置 Node 已足够新，Pi 的 `>=22.19` 应可满足，但仍需在真实打包（asar、native 依赖）后实测。
2. **Cordis 版本冲突**：本仓用 `cordis@4.0.0-rc.14`；DSH 用 `@deepseek-ai/cordis`（官方 fork）。**不要**把 DSH 插件直接混进本仓 Cordis 上下文，大概率不兼容 → DSH 只作架构参考。
3. **请求发在哪**：AI 请求建议走**主进程/宿主代理**，渲染层（iframe/插件页）不直接持有 API Key；否则 CSP `connect-src` 要放开外部域名，且 Key 暴露在页面上下文。
4. **CSP 属高风险面**：任何放宽 `connect-src` 的改动都要跑 `app` / 媒体相关 E2E。
5. **密钥存储**：放 `userData`，优先用 Electron `safeStorage` 加密；严禁进仓库、日志、状态文件（项目红线）。
6. **许可证**：本仓 AGPL-3.0-only，引入 MIT 库兼容。

## 4. 安全与合规风险

- agent 型能力（能跑 bash / 读写文件）**必须**配审批或沙箱；Pi 无内置权限系统，直接开放等于把本机交给模型。
- 笔记 / 财务是私人数据，发往云端要有明确开关与提示，最好按请求可见范围控制。
- 通过第三方中转站配置 Base URL 时，Key 会经过中转方，需在 UI 明确风险。

## 5. 给非技术视角的一句话

- 「学习 DeepSeek Harness」= 学它怎么把 AI 做成可插拔模块，**思路值得抄**，但整套搬进来太重。
- 「用 Pi 的 SDK」= 它更像一套「AI 执行引擎」的零件，能嵌，但你要自己管安全和打包。
- 你现在只想要「基础 AI 功能」，最划算的是先自己写个小调用层，把链路跑通，别一上来装引擎。

## 6. 未查清缺口（低置信度）

- DSH 是否官方支持嵌入式 SDK：README 无说明，待查源码 `packages/bundle/headless`。
- DSH 最低 Node 版本、实际安装体积：npm 元数据未声明 `engines.node`。
- `pi-agent-core` 在 Electron 主进程 + asar 下的实测（native 依赖 / 动态 import）。
- 两家具体模型 ID 与定价：未查（与本期无关）。
- 搜索结果中的 GitHub star 等热度数字未复核，本报告不引用具体数值。

## 7. 推荐分阶段

- **P1（现在）**：薄客户端（A）→ 设置页配置 Base URL / 模型 / Key + 连通测试 + 一个文本落点。验证「配置 → 调用 → 回显」。
- **P2**：把工作台能力做成**工具接口**（读笔记、搜笔记、查财务、打卡），复用现有 RPC。
- **P3**：要「会自己多步操作」时，先试轻量自研循环（B），不够再上 `pi-agent-core`（C），并补审批/沙箱。
- 架构上**参考** DSH 的 seam / 插件分层（sandbox、approval、session、compaction），不整体嵌入。

## 8. 待用户拍板

1. 第一期是否按 A（薄客户端直连）起步？
2. 设置页是否同时保留「自定义 Base URL」（兼容中转站 / Ollama / 其他 OpenAI 兼容服务）？
3. 落点是否从「笔记」开始（用户此前表示落点另议，现可再定）。
