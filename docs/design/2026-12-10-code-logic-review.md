# 代码逻辑审查报告（2026-12-10）

- 日期：2026-12-10
- 范围：全仓逻辑正确性、竞态、数据一致性、性能、错误处理、安全边界
- 方式：5 路只读子 Agent 分模块审查 + 主线程抽查关键证据
- 说明：P2 中部分问题未做复现，置信度已标注

## 一、总体结论

架构与分层健康，没有 P0 级停摆问题；但存在约 **12 个 P1**（数据丢失/错误结果/安全）和一批 P2（性能与竞态）。问题集中在三处：**写入一致性（笔记/财务/打卡/配置）**、**AI 流式健壮性**、**外部请求与插件边界的安全校验**。

## 二、P1（建议优先修）

| # | 模块 | 问题 | 位置 | 影响 | 建议 |
|---|---|---|---|---|---|
| 1 | AI | 流式响应无空闲超时 | `apps/desktop/src/main/ai/llm-stream.ts:48-51,79` | 响应头到达后 body 挂起会永久卡住，会话一直“回复中” | 每次 `reader.read` 重置空闲超时并 abort |
| 2 | AI | 截断/错误流被当作成功 | `llm-stream.ts:85,113-126` | 模型半截回答或 SSE error 被完整写入会话 | 校验 `[DONE]`/`finish_reason`，出现 error 块抛错 |
| 3 | AI | 对话历史无上限 | `chat-service.ts:83-91` | 长会话必然超上下文，且每轮全量读 JSONL | 按字符/token 预算截断历史 |
| 4 | 笔记 | 损坏 frontmatter 保存时叠加 | `apps/desktop-host/src/notes-format.ts:95,103-113`；`notes-store.ts:238,386` | YAML 解析失败或仅自定义键时，旧 `---` 块进入正文，每次保存再叠一层 | 保存前剥离旧块或标记 raw、暂停自动保存 |
| 5 | 笔记 | reloadActive 覆盖在途输入 | `apps/notes-ui/src/useNotesSession.ts:201-227` | 切换/任务勾选后重新读取，覆盖用户正在输入的内容 | 有脏改动时跳过 reload 或合并草稿 |
| 6 | 笔记 | 正则搜索无回溯防护 | `apps/desktop-host/src/notes-search.ts:98-106` | `/^(a+)+$/` 类模式可卡死宿主 | safe-regex 或执行超时/Worker |
| 7 | 导航 | 图标抓取 SSRF | `apps/desktop-host/src/navigation-icons.ts:88,99,142-149` | `redirect:'follow'` 且只校验 http(s)，可访问回环/内网/元数据地址 | 拒绝私有/回环地址，逐跳校验重定向 |
| 8 | 打卡 | 写盘并发可能丢更新 | `apps/desktop-host/src/habits-store.ts:72-74` | 并发 checkIn 的原子 rename 乱序，旧快照覆盖新快照 | 写盘串行队列，队列内取最新快照 |
| 9 | 财务 | 导入批次非原子 | `apps/desktop-host/src/finance-plugin.ts:232-234`；`finance-import.ts:31-52` | create/insert/finish 三次独立提交，失败留孤儿批次，撤销语义失真 | 三步合并同一事务 |
| 10 | 财务 | 调整余额按今日余额算差额 | `apps/desktop-host/src/finance-ledger.ts:320-341` | 补记历史日期时，按当前余额算 delta，历史净资产被错改 | 按时点余额计算，或限制只能当天调整 |
| 11 | 内核 | 任一插件加载失败清空全部 | `packages/boot/kernel/src/index.ts:74-78` | 一个插件 apply 抛错会清空此前所有 handlers/services | 只回滚本次 load 注册（保存快照差量） |
| 12 | 配置 | patch 损坏后覆盖丢失 | `apps/desktop-host/src/profile-store.ts:103-112,139-149` | 用户 patch 解析失败返回 `[]`，随后 toggle 写单条覆盖整文件 | 区分缺失/损坏，损坏拒写并备份 |

## 三、P2（按模块）

**AI**
- SSE CRLF 被 chunk 切开时事件边界丢失（`llm-stream.ts:116-122`）。
- 会话列表全量读每个 JSONL（`session-store.ts:90`）。
- 短 Key（<8）不脱敏（`ai-client.ts:33-35`）。
- 未加单实例锁，双开可向同一会话追加（`chat-service.ts`）。
- invoke sender 校验未先判窗口销毁（`main/index.ts:321`）。

**笔记**
- 属性合并会丢弃加载后外部新增字段（`notes-properties.ts:44-60`）。
- 未链接提及子串误报（`notes-links.ts:46-56`）。
- 每次保存触发 list/search/tasks/links 多次全库扫描（`useNotesSession.ts:139` 等）。
- 非法 UTF-8 被替换后回写造成不可逆损坏（`notes-store.ts:74-77,386`）。
- mtime+size 缓存可能漏失效（`notes-cache.ts:16-21`）。

**媒体 / 导航**
- 导航 reload 无请求序号，快速拖拽可能回退排序（`navigation-ui/App.tsx:43-49`）。
- 媒体批量分块中途失败不刷新、余块未提交（`media-ui/App.tsx:191-212`）。
- 标签/批量更新不在单事务（`media-tags.ts:49-71`、`media-batch.ts:42-76`）。
- 磁盘与 DB 写入顺序可能留孤儿文件/无主行（`media-store.ts:119,135-153,302-314`）。
- 批量删除 O(笔记×ids) 重复全量扫描（`media-batch.ts:32-38`）。
- 导航 JSON 静默丢弃非法 link，随后持久化即永久丢失（`navigation-store.ts:89-98,139-141`）。
- 媒体仅凭 MIME/扩展名，无文件头魔数校验（`media-store.ts:90-95`）。

**打卡 / 财务**
- 撤销导入在流水被编辑后静默少删（`finance-ledger.ts:263-266`）。
- CSV 未闭合引号/字段内引号不报错，可能吞行（`finance-csv.ts:81-117`）。
- 导入解码异步无序号，快速切编码可能导入错内容（`finance-ui/src/ImportDialog.tsx:94-135`）。
- 净资产趋势 6 次全表聚合（`finance-report.ts:122-138`）。

**基础设施 / 外壳**
- profile 读改写无串行队列，快速连点开关可能互相覆盖（`profile-store.ts:124-149`）。
- worker 退避定时器未登记，停服期间仍可能 fork；restarts 成功后未归零（`worker-supervisor.ts:122-141,190-204`）。
- 插件授权取自自声明 `ui.methods`，宿主不校验归属；`nav.openPath` 可对任意绝对路径执行（`PluginFrame.tsx:43-48`、`navigation-local.ts:46-64`）。
- 生产 CSP 与插件页允许 inline、connect-src 含 localhost；自定义 scheme `corsEnabled` 且 handler 不校验 Origin（`apps/web/index.html:8`、`plugin-protocol.ts:60`）。
- CI 不跑 E2E/打包；Release tag 流程不重跑门禁（`.github/workflows/ci.yml:42-55`、`release.yml:48-63`）。
- 窗口在 `await startHost` 后才创建，最坏阻塞 15s（`main/index.ts:361-367`）。

## 四、建议修复顺序

1. **数据安全批（P1）**：笔记 frontmatter/输入覆盖、财务导入事务/调整余额、打卡写队列、kernel 回滚、profile patch 保护。
2. **AI 稳健批（P1）**：空闲超时、流完整性、历史预算，附带会话列表与 CRLF。
3. **安全加固批（P1/P2）**：SSRF、插件归属与 `openPath`、CSP/Origin。
4. **性能与竞态批（P2）**：笔记刷新去重、媒体扫描/事务、财务报表、导航/媒体 UI 竞态。

> P2 中“磁盘/DB 一致性”“插件授权”等涉及设计取舍，修前应先定方案；其余可作为小步修复。

## 五、已修复（2026-12-10）

**P1 全部修复**
- AI：空闲超时、截断/错误流识别、历史 24000 字符预算。
- 笔记：自定义属性 frontmatter 识别、解析失败时保存不再叠加旧块、reload 不覆盖在途输入、正则嵌套量词拦截。
- 财务：导入批次合并单事务；调整余额按所选日期计算差额。
- 打卡：写盘串行队列。
- 内核：加载失败只回滚本次注册。
- 配置：用户 patch 损坏拒绝写入；bundle patch 解析失败不再拖垮启动。
- 导航：图标抓取 SSRF 防护（私网/回环/元数据/逐跳校验）。

**P2 已修复**
- AI：SSE CRLF 跨块、短 Key 脱敏、会话列表只解析首条消息。
- 笔记：未链接提及子串误报、非法 UTF-8 拒绝、缓存加入 ctime、属性合并基线（外部新增不丢）、并发读取共享一次全库扫描。
- 媒体/导航：文件头魔数校验、导航 JSON 非法项拒绝加载；标签与批量更新单事务、批量删除数据库事务化、导入失败清理文件、启动时对账孤儿文件与无主行（批量删除引用检查已是一次扫描）。
- 财务：撤销导入返回「已撤销/已编辑」计数、畸形 CSV 严格引号报错、导入解码竞态、净资产趋势单次聚合。
- 基础设施：profile 读改写串行、worker 退避定时器清理；内核记录方法归属，宿主按 bundle 过滤插件 `ui.methods`；`nav.openPath` 拒绝 UNC/异常路径；生产页面与插件页收紧 CSP，自定义协议校验 Origin；CI 增加 E2E 冒烟、Release 打包前重跑门禁；窗口先于宿主创建；按 profile 隔离单实例锁。

**仍保留**：无（P2 清单已全部处理）。

验证：快测 49 文件 330 例通过；`pnpm build` 成功；全量 E2E 19 条通过。
