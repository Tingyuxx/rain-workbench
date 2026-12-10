# AI 基础插件（首期：模型配置 + 连通测试）方案

- 日期：2026-12-10
- 实施状态（2026-12-10 更新）：首期已上线，并在其上追加流式多轮对话与会话保存。当前实际能力为「模型配置 + 连通测试 + 内置 AI 页流式对话」；工具调用尚未接入。后续路线见 `docs/research/2026-12-10-dsh-reuse-plan.md`。
- 分级：L3（新增 bundle + host 插件 + 设置页 UI + 宿主网络）
- 上游调研：`docs/research/2026-12-10-workbench-ai-architecture.md`
- 用户决定：学 DSH 自建插件；首期不接业务功能

## 1. 目标与非目标

**目标（首期交付）**
- 新增可启用/禁用的 AI 功能包 `ai`，内含一个宿主（host）插件。
- 设置页新增「AI 模型」区块：填 Base URL、模型名、API Key、超时；可保存、可一键「测试连接」。
- 提供一套可替换的 LLM 调用层（seam），为后续接功能（笔记助手/全局助手）打底。

**非目标（本期不做）**
- 不做笔记/对话/摘要/分类等任何业务功能。
- 不做多模型管理、模型聚合、自建转发。
- 不引入 DSH / Pi 等第三方 agent 运行时；仅借鉴其「插件化 + seam」分层。
- 不做流式输出、工具调用、会话记忆（接口留位，不实现）。

## 2. 架构（借鉴 DSH 的 seam 思路）

```
web 设置页 ──window.workbench.invoke──▶ main(workbench:invoke) ──▶ host router
                                                                   │
                                                    ┌──────────────┴──────────────┐
                                                    │  ai-store host 插件          │
                                                    │  ├─ ai-config (配置/脱敏)    │
                                                    │  └─ ai-client (LLM seam/fetch)│
                                                    └──────────────┬──────────────┘
                                                                   │ secret:get/set
                                                    ┌──────────────┴──────────────┐
                                                    │  main: safeStorage 密钥服务  │
                                                    │  userData/ai/key.bin 密文    │
                                                    └──────────────────────────────┘
```

- **密钥只在主进程**：`safeStorage` 是 Electron main API，宿主是 `ELECTRON_RUN_AS_NODE` 的纯 Node 子进程，用不了。因此 host 插件通过新增的 `secret:get/set` 进程消息，向 main 请求加解密，key 明文只在 main 与 host 内存短暂存在。
- **非敏感配置在宿主**：`baseUrl/model/timeoutMs` 走 configService 存 `data/ai-store/config.json`。
- **网络在宿主**：Node `fetch` + `AbortController`，不改 CSP。

- **插件化**：AI 能力做成 bundle `ai` 里的 host 插件 `ai-store`，可在设置页启用/禁用（与 habits/finance 一致）。
- **seam 分层**：`LlmClient` 是接口，首期只实现 `OpenAiCompatibleClient`；以后换 provider/接 agent 只改实现，不动 RPC 契约。
- **网络在宿主**：与 `navigation-status.ts`、`navigation-icons.ts` 一致，用 Node `fetch` + `AbortController` 超时。宿主是 fork 出的 Node 子进程，**不受浏览器 CSP 约束**，因此**不改 CSP、不改 `connect-src`**，避开高风险面。
- **设置页在 web 壳**：直接 `window.workbench.invoke`，不经过 iframe `ui.methods` 白名单，所以 bundle 的 patch **不需要 `ui.methods`**，只注册一个 host 插件行。

## 3. 文件清单

**新增**
| 文件 | 作用 |
|---|---|
| `bundles/ai/package.json` | bundle 清单（`description: "AI"`） |
| `bundles/ai/workbench.patch.yml` | 插入 `ai-store` host 插件行（无 `ui`） |
| `apps/desktop-host/src/ai-plugin.ts` | Cordis host 插件：非敏感配置读写（`ai.config.get/set`） |
| `apps/desktop/src/main/ai/ai-secret.ts` | safeStorage 密钥存取（可注入假实现） |
| `apps/desktop/src/main/ai/ai-client.ts` | OpenAI 兼容连通测试（URL 拼接、超时、错误规范化） |
| `apps/desktop/src/main/ai/ai-local.ts` | 主进程 `LOCAL_AI_METHODS` 编排（配置合并/密钥/测试） |
| `tests/host/ai-secret.test.ts` | 假 safeStorage 下加密/读写/清理单测 |
| `tests/host/ai-client.test.ts` | 注入假 fetch，验证 URL/headers/超时/错误解析 |
| `tests/host/ai-local.test.ts` | 注入假 callHost/secret/fetch，测 config 与连通 |
| `docs/specs/2026-12-10-ai-foundation.md` | 本方案 |

**修改**
| 文件 | 改动 |
|---|---|
| `apps/desktop-host/src/index.ts` | import 并注册插件、router 加 `ai.getConfig/setConfig/testConnection` |
| `apps/web/src/pages/SettingsPage.tsx` | 新增「AI 模型」Card（输入框 + 保存 + 测试连接 + 结果提示） |
| `apps/web/src/App.tsx` | AI 配置 state、加载/保存/测试回调、未启用提示 |
| `apps/web/src/types.ts` | `AiConfig` 类型（不含 key） |
| `apps/web/src/components/ui.tsx` | 最小 `TextField` 组件（当前只有 Card/Switch 等） |
| `apps/web/src/styles/components.css` | 表单行样式 |
| `tests/e2e/app.spec.ts` | 断言设置页出现 AI 区块；保存提示 |
| `docs/handoff.md` / `CHANGELOG.md` | 收尾更新 |

## 4. RPC 契约

- `ai.getConfig` → `{ baseUrl, model, timeoutMs, hasKey }`（**永不返回 key 明文**）
- `ai.setConfig` ← `{ baseUrl, model, apiKey?, timeoutMs }`；`apiKey` 缺省/空字符串表示「不修改已存 key」；返回同上
- `ai.testConnection` ← `{}`（用已存配置）→ `{ ok: true, latencyMs, model }`；失败抛规范化错误消息

参数校验用 zod（与 habits/finance 一致）。`baseUrl` 仅允许 `http://` / `https://`；`timeoutMs` 限制 5s–120s；`model` 非空。

## 5. 配置与密钥

- **非敏感配置**（`baseUrl/model/timeoutMs`）存 `data/ai-store/config.json`，走现有 `PluginConfigStore`（`configService`），已有防抖 + 原子写入。
- **密钥**：`apiKey` 由 main 用 Electron `safeStorage.encryptString` 加密，密文存 `userData/ai/key.bin`（`safeStorage` 不可用时降级为不落盘并提示）。宿主通过 `secret:get/set` 消息让 main 加解密；明文 Key 不写任何文件、不进日志、不回传 web。
- `ai.getConfig` 只返回 `hasKey` 布尔，绝不回显明文。
- main 侧把加解密与文件读写抽成 `createSecretStore(safeStorageLike, dir)`（可注入假 safeStorage 做单测），main 里只负责接消息与注入真实 `safeStorage`。

## 6. 设置页 UI

- 「AI 模型」Card 字段：Base URL、模型名、API Key（password 输入，留空=不改）、超时（毫秒）。
- 按钮：「保存」→ `ai.setConfig`，提示「已保存」；「测试连接」→ `ai.testConnection`，显示成功（含延迟/模型）或错误。
- 若 `ai` bundle 未启用：Card 显示「请先在功能包启用 AI 并重启」并禁用输入。
- 挂载时 `ai.getConfig` 回填（key 位置显示「已配置」占位，不回显）。

## 7. 连通测试逻辑

- 组装 `POST {baseUrl}/chat/completions`，body 为最小请求：`{ model, messages:[{role:'user',content:'ping'}], max_tokens: 1 }`。
- 成功（HTTP 2xx）→ 返回 `ok` 与耗时；非 2xx 读取响应体（截断 300 字）拼错误；超时/网络错误给出可读文案。
- Base URL 规范化：去尾部 `/`；若用户误填到 `/chat/completions` 也能识别。

## 8. 测试 seam

| seam | 能抓到什么 | 漏掉什么 |
|---|---|---|
| `ai-client` 纯函数 + 注入 `fetchImpl` | URL 拼接、headers、超时中断、非 2xx 错误解析 | 真实网络、真实服务差异 |
| `ai-config` 校验/脱敏 | 非法 baseUrl/timeout、key 不回显 | UI 交互 |
| `ai-plugin` 方法注册（仿 kernel/router 测试） | 方法存在、参数校验、错误转消息 | 端到端 UI |
| E2E `app.spec` | 设置页 AI 区块渲染、保存提示、未启用提示 | 真实联网（E2E 不联网） |

- E2E 不真实联网：只测 UI 与保存；连通测试由 `ai-client` 单测覆盖（假 fetch）。
- 提交前按 AGENTS.md 只跑最相关 E2E：`app`（设置页/外壳）。

## 9. 风险

1. 旧 profile 不会自动出现 `ai` bundle，需在设置页启用并重启（与 habits/finance 相同，交接已记录该模式）。
2. 设置页新增输入组件，需补 `TextField` 并确保 `contextIsolation` 下正常。
3. E2E 固定 profile 可能已存在旧配置；若 `ai` 未启用，测试只断言「未启用提示」，不依赖联网。
4. Key 明文落本地为已知限制，后续升级 safeStorage。

## 10. 构建/门禁接入

- 无新 UI 插件构建（设置页在 web 壳内），**无需**新增 `build:*-ui` 脚本、`vite.config`、`tsconfig.web` include、`.gitignore`。
- 需在 `apps/desktop-host/src/index.ts` 补 import/注册/router。
- 快测：`pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run`
- E2E：`pnpm build && node node_modules/@playwright/test/cli.js test tests/e2e/app.spec.ts`
