# 借鉴 DeepSeek Harness 完善听雨工作台 AI：可复用清单与落地方案

- 日期：2026-12-10
- 源码：`deepseek-ai/deepseek-harness`（浅克隆，MIT，0.2.3-alpha.4）
- 现状：AI 基础插件已上线（模型配置 + 连通测试，提交 `e70809e`）
- 本轮目标：只调研与出方案，不写代码

## 0. 一句话结论

DSH 最值得抄的不是它的平台外壳，而是 **seam 化的四件套**：统一消息/流式协议、工具注册与 pre/execute/post 管线、事件日志式会话 + 压缩、审批/技能/配置分层。落地到工作台时，**借鉴「接口形状与算法」、简化「平台设施」、重写「Cordis 强绑定部分」**。建议分 4 期：流式对话 → 只读工具 → 会话增强（技能/压缩）→ 写操作（审批 + 围栏）。

## 1. DSH 模块 → 工作台做法 → 复用级别

| DSH 模块 | 核心资产 | 工作台做法 | 级别 |
|---|---|---|---|
| `llm/llm`：`ContentBlock` / `StreamChunk` / `BlockAssembler` | 统一消息块 + 流式增量归一化 | 自写 OpenAI 兼容流式解析，采用同款块/事件模型 | **借鉴** |
| `core/tools`：`defineTool` + schema 校验 + `presentation` | 工具定义契约、参数 JSON Schema、视图投影 | 自写精简版 `defineTool`（zod）+ 结果视图 | **借鉴** |
| `tools/src/batch.ts` | 多工具调用调度（模型序提交、有界并发、abort 合成结果） | 简化：顺序或小并发执行，模型序回填 | **改写** |
| `tools/src/pipeline.ts` | `pre-execute / execute / post-execute` 三层 + 错误归一 | 采用同款三层钩子（审批/超时/裁剪） | **改写** |
| `core/agent-loop` | turn/step 状态机、流式、工具回填、终止条件 | 自写单文件 agent 循环（单用户、单会话） | **改写** |
| `session` + `session-persistence-jsonl` | append-only 事件日志、JSONL、恢复 | 每会话一个 JSONL，存消息/工具调用/结果 | **简化改写** |
| `compaction-basic` | 保留尾部 + 摘要替换 + 工具配对平衡 | 简化：token 预算 + 保留尾部 + 结果剪枝 + 摘要 | **简化改写** |
| `core/system-prompt` | 分段注册 + 顺序 + 增量 admission | 有序 section 数组 + 动态上下文注入 | **简化改写** |
| `user-approval` + `sandbox-policy` | fail-closed、`allowed-once`、只读/工作区写 | 采用同款语义；Windows 先做工具级审批 + fs 围栏 | **借鉴** |
| `skill-filesystem` + `tool-skill` | Markdown 技能 + catalog + 按需加载 | `<profile>/data/ai-store/skills/*.md`，catalog + `skill` 工具 | **简化改写** |
| `sdk/protocol` | NDJSON JSON-RPC + 反向审批 | 若 agent 放子进程可参考；本期主进程内跑，不用 | **不用（暂）** |
| Cordis 插件子树/PTC/MCP/多 agent/SQLite 冷存储/内核沙箱 | 平台级设施 | 全部不做 | **不用** |

## 2. 目标架构（工作台版）

```
渲染层（web 壳新增「AI」页）
   │  invoke: ai.chat / ai.stop / ai.session.*
   │  事件: workbench:ai:stream（增量推送）
   ▼
Electron main
   ├─ AiAgent（turn/step 循环）        packages: 自写
   ├─ LlmClient（OpenAI 兼容流式）    借鉴 StreamChunk/BlockAssembler
   ├─ ToolRegistry + ToolPipeline    借鉴 defineTool/pipeline
   │     └─ 工具执行 → callHost(...) 复用现有 RPC 访问笔记/财务/打卡
   ├─ SessionStore（JSONL）           简化版事件日志
   ├─ ApprovalService（原生确认）     fail-closed + allowed-once
   └─ safeStorage 密钥（已具备）
   ▼
宿主 desktop-host（已有）
   notes.* / finance.* / habits.* / media.*  —— 作为工具后端
```

**关键选型**
- **agent 放主进程**：safeStorage、网络、`callHost` 都在 main，工具后端现成；渲染层只负责展示与发消息。
- **流式用专用事件通道**：仿 `update` 的 `workbench:update:state`，新增 `workbench:ai:stream` + preload `onAiEvent`。
- **UI 用 web 壳内置页**（不走 iframe）：iframe 现有 RPC 只有请求/响应、没有推送，做流式麻烦；内置页可用 preload 推送，也便于做会话列表/工具卡片。
- **不改 CSP**：请求仍在 main。

## 3. 分层设计要点

### 3.1 LLM 层
- 统一块模型：`text / reasoning / tool-call / tool-result`；`StreamChunk` 事件：`block-start / text-delta / tool-call-delta / block-end / usage / finish`。
- OpenAI 兼容映射：`choices[0].delta.content → text-delta`，`delta.tool_calls[i].function.arguments → tool-call-delta`，`finish_reason → stop/tool-calls/max-tokens/error`。
- 复用现有 `ai-client` 的超时/错误/脱敏逻辑；把「测试连接」和「正式对话」共用同一 `LlmClient`。
- 简化掉 DSH 的 replay/无损流记录、provider 目录、OAuth。

### 3.2 工具层
- `defineTool({ name, description, parameters: zod, execute })`；工具定义不发 `execute` 给模型，只发 name/description/parameters。
- 注册表：`Map<name, ToolDefinition>`；内置工具白名单，避免模型调用任意 RPC。
- 管线：`pre-execute`（审批/只读/参数）→ `execute`（超时、AbortSignal）→ `post-execute`（结果裁剪、错误归一）。
- 首批只读工具：`notes.search`、`notes.read`、`finance.state/month`、`habits.state`、`media.search`。
- 写工具（后续期）：`notes.save`、`finance.saveTransaction`，必须审批 + 围栏。

### 3.3 Agent 循环
- turn/step：`step` = 一次模型请求；有 tool_calls 则执行并回填，最多 N 轮（如 8）防死循环。
- 终止：无 tool_calls / `max-tokens` / 达到轮数 / 用户停止。
- 事件：`assistant text`、`tool call`、`tool result`、`usage`、`done`、`error`。
- 借鉴 DSH 的 `concludesTurn` 语义：某些工具（如「结束对话」）可提前收尾。

### 3.4 会话
- 每会话一个 JSONL：`<profile>/data/ai-store/sessions/<id>.jsonl`，一行一事件（user/assistant/tool-call/tool-result/meta）。
- 恢复：启动时按 id 读取并派生消息；崩溃时对未闭合的 tool-call 补「结果未知」占位。
- 简化掉 DSH 的 surface replace / 影子压缩 / SQLite segment；压缩直接改派生的内存消息，原日志保留。

### 3.5 系统提示
- 有序 section：身份、能力说明、工具说明（自动生成）、环境（时间/工作目录）、用户偏好。
- 动态上下文（如当前打开的笔记）作为 user-role `<system-reminder>` 注入，不污染 system 前缀。
- 技能目录：极短的 name+description 列表；正文由 `skill` 工具按需加载。

### 3.6 压缩
- 触发：估算 token 超阈值（如 80%）。
- 策略：保留 system + 最近尾部；旧区间用模型生成 `<compacted-summary>` 替换；工具结果先做头尾剪枝（如保留头 4k + 尾 1k）。
- 工具调用与结果必须成对保留/替换，避免悬空。

### 3.7 审批与围栏
- 审批语义照搬：`ask/never`、`allowed-once`、拒绝即把结构化错误回给模型、abort=cancelled。
- 只读工具默认放行；写工具每次确认（先做原生 `dialog.showMessageBox`，后续可做会话内「本次允许」）。
- 文件围栏：写笔记走 `notes.*` RPC，本身就是受控入口；不开放任意 FS/bash，暂不引入内核沙箱。

## 4. 分阶段路线（建议）

**A. 流式对话（最小可用助手）**
- `LlmClient` 流式 + 统一块；`AiAgent` 无工具单轮/多轮；JSONL 会话；web 壳「AI」页（输入、流式输出、停止、清空）。
- 验收：真实模型流式回显；会话可恢复；密钥仍安全。

**B. 只读工具**
- 工具注册表 + 管线 + 首批只读工具（笔记搜索/读取、财务、打卡、媒体）。
- 工具卡片展示（调用中/结果/错误）；轮数上限。
- 验收：问「帮我找上周关于 X 的笔记」能搜到并总结；无写操作。

**C. 会话增强**
- 技能（Markdown catalog + `skill` 工具）；压缩（摘要 + 结果剪枝）；系统提示分段。
- 验收：长会话不爆上下文；技能可按需加载。

**D. 写操作**
- `notes.save/create`、`finance.saveTransaction` + 审批（allowed-once）+ 结果确认。
- 验收：写操作必须确认，拒绝后模型可继续；数据正确落盘。

## 5. 明确不做（本轮范围外）

Cordis per-session 插件子树、PTC（模型写程序调工具）、MCP、多 agent/subagent、provider 目录与 OAuth、SQLite 冷存储/segment、内核沙箱（bwrap/seatbelt/windows-acl）、HMR、插件市场、遥测。

## 6. 可复用代码清单（MIT，需保留版权）

可直接借鉴的纯 TS 文件（复制后替换类型即可）：
- `packages/core/tools/src/schema.ts`、`json-schema.ts`（schema DSL/校验）
- `packages/core/tools/src/presentation.ts`（工具视图类型）
- `packages/core/tools/src/entries.ts`（注册表去重/歧义检测）
- `packages/llm/llm/src/assembler.ts`（流式块组装）
- `packages/llm/llm/src/types.ts`（ContentBlock/StreamChunk 形状）
- `packages/compaction/compaction-basic/src/config.ts`、`region.ts` 的阈值/配对思路
- `packages/compaction/compaction-tool-result-pruner/src/index.ts`（结果剪枝）

需重写（强绑 Cordis/service/scope）：`agent-loop/agent.ts`、`tools/index.ts`（ToolsService）、`pipeline.ts` 的事件层、`session-store`、`system-prompt` service、`sandbox-*`、`sdk`。

许可：DSH 为 MIT；复制代码需在 `THIRD_PARTY_NOTICES.md` 与源码头部保留版权归属。优先「借鉴思路 + 自写」而非大段拷贝，降低维护与许可负担。

## 7. 风险与待你拍板

1. **UI 位置**：AI 做成 web 壳内置页（推荐，好做流式）还是侧边栏 iframe 插件（与现有插件一致，但推送难）。
2. **进程内 vs 子进程**：本期 agent 放 main（推荐）；若以后要隔离崩溃/权限，再学 DSH SDK 的 NDJSON 子进程。
3. **首批工具**：先只读（笔记/财务/打卡/媒体）还是直接带写操作并做审批。
4. **是否先做 A 期**：只要流式对话 + 会话，还是直接 A+B 一起做。

## 8. 实施状态

- **A 期（2026-12-10）已实现**：主进程 `llm-stream`（OpenAI 兼容 SSE/中止/脱敏）、`session-store`（JSONL）、`chat-service`（ai.chat/stop/sessions/session，事件经 `workbench:ai:stream`）；web 壳新增 AI 页与侧边栏入口；E2E 用本地假 OpenAI 服务验证流式对话。
- B（只读工具）/ C（技能与压缩）/ D（写操作）未开始。
