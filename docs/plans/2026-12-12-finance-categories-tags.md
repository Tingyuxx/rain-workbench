# 财务增强方案 · 两级分类 + 标签归类 + 用途突出

- 日期：2026-12-12
- 分级：L2（含 SQLite 结构迁移，按高风险走独立深审）
- 需求：记录每天花了多少、每笔用途、并把花费归为大项
- 快测：`pnpm check`；门禁：`pnpm gate`
- 本版已按独立挑刺修订（见文末「内审修订记录」）。

---

## 一、对外变化（用户看到什么）

- **分类可两级**：分类管理里能建「大项 → 子项」（如 餐饮 → 早餐/午餐/外卖）。记账时先点大项，再选子项（子项可留空，直接记到大项）。
- **报表支持两级**：分类占比默认按大项汇总，点大项可展开看子项明细。
- **每笔可打标签**：记账时给一笔加多个自由标签（如「旅行」「公司报销」），报表可按标签汇总，跨大项归集。
- **用途更突出**：记账弹窗把「用途/备注」移到金额与分类之后、显眼位置，并提供「常用备注」一键填。
- 流水条目显示标签小 chip（不改变原有分类图标与金额展示）。

---

## 二、数据模型与迁移

### 表结构变更
改 `apps/desktop-host/src/finance-schema.ts`，在 `financeMigrations` 数组尾部追加第 2 个迁移（`user_version` 1→2）：

```sql
ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);
CREATE TABLE transaction_tags (
  transaction_id TEXT NOT NULL REFERENCES transactions(id),
  tag TEXT NOT NULL,
  PRIMARY KEY (transaction_id, tag)
) STRICT;
CREATE INDEX idx_tags_tag ON transaction_tags(tag);
```

- 已核实可行：STRICT 表 `ADD COLUMN ... REFERENCES` 在默认 NULL 下可执行；迁移机制按 `user_version` 顺序执行（`packages/host/storage/src/index.ts:106-110`）。
- `parent_id` 可空；旧数据全部 NULL（视为大项）。
- 标签用独立表（可索引/聚合、免 JSON 解析）；不用 JSON 列。
- **不预置子分类**：迁移只加列，不改现有分类；用户按需添加子项（见待拍板项）。

### 应用层约束（`finance-accounts.ts` saveCategory，校验与写入同一事务）
- `parentId` 必须存在、与子分类 `kind` 一致、父自身 `parent_id` 为空（禁三级）、父与子都不能是 `adjust`。
- **拒绝自引用** `parentId === id`；一个已有子分类的分类不能反过来设成别人的子分类（防环）。
- 更新分支当前只改 name/icon，需补 `parent_id` 更新；区分 `undefined`（不改父）与 `null`（提升为顶级）；更新时 kind 以库内为准。
- `CategoryRow`/`rowToCategory`/`Category` 类型补 `parentId`。
- 归档父分类不级联子分类，但**父归档后子项不可选/不可记账**（见下）。

### 标签规格
- 自由文本，`trim` 后 1–20，单笔最多 10 个，按 Set 去重；空标签丢弃。
- 编辑交易时整体替换：`tags === undefined` 表示保留原标签（仅改其它字段），`[]` 表示清空；写入用 `DELETE` 后按去重集合 `INSERT`，避免主键冲突。
- 软删除交易保留标签行；报表/查询过滤 `deleted_at IS NULL`。

---

## 三、RPC 与接线

| 改动 | 文件 |
|---|---|
| `finance.saveCategory` 增加 `parentId?: string \| null`；`finance.saveTransaction` 增加 `tags?: string[]` | `finance-plugin.ts:38-62`（zod）、`finance-accounts.ts:201-240`、`finance-ledger.ts:175-296` |
| `PostingView` 增加 `categoryParentId?`（由 `loadViews` 联表带出），供报表两级汇总 | `finance-format.ts:47-54`、`finance-ledger.ts:92-130` |
| 新增 `finance.suggestions` → `{ tags: string[], notes: string[] }` | `finance-plugin.ts`（`config.register`）、`index.ts` 白名单、`workbench.patch.yml:10` |
| `Category`/`TransactionView` 类型补 `parentId`/`tags` | `finance-format.ts:31-64`、`apps/finance-ui/src/types.ts:21-48` |
| 报表新增 `tagTotals`；`categoryTotals` 改两级 | `finance-report.ts:55-81` |

**关键读取设计（已按挑刺修正）**：
- `finance.month` 现**不返回 categories**，分类信息来自 `finance.state`。两级汇总不依赖 month 返回 categories，而在 `loadViews` 的 postings 查询里 `LEFT JOIN categories parent` 带出 `categoryParentId`，`categoryTotals` 据此把子项归入大项。
- 标签读取不能用 JOIN 进 postings（会按标签扇出、金额重复）；改为对本次交易 id 批量查 `transaction_tags` 组成 Map 再附加到 `TransactionView.tags`。
- `tagTotals(transactions, kind)` 口径复刻 `categoryTotals`：**只累加对应 kind 的分类 posting（收入取负），转账与余额调整不计**，不使用 `transaction.amountMinor`（那是单笔最大分录取绝对值的展示值，拆分/转账会算错）。
- `categoryTotals` 两级规则：大项金额 = 自身直接记账 + 所有子项；子项保留明细。父子映射需**包含归档子项**（用 `listCategories(false)` 或联表，不只用 UI 的 active 列表）。保留非零子项（含负数退款），父项先按全部子项汇总再展示，避免「父≠子项之和」。

**`finance.suggestions`**：专用查询 `deleted_at IS NULL ORDER BY date DESC, created_at DESC LIMIT 200`（**不复用** `listRecentTransactions`，它上限 50）；取标签去重 + 备注频次 Top 10。接线三处都要：`finance-plugin.ts` 注册、`index.ts` 白名单、`workbench.patch.yml`。

---

## 四、UI 改造与组件拆分

`TransactionDialog.tsx` 现 299 行，为避免超 400，拆出：

| 新组件 | 职责 |
|---|---|
| `CategoryPicker.tsx` | 大项网格 → 选中后展开子项网格；子项可选「只记大项」；输出最终 `categoryId` |
| `TagsInput.tsx` | 标签 chip 输入、回车添加、点击删除、可选建议 |
| `NoteField.tsx` | 突出的「用途/备注」输入 + 常用备注 chips |

- 记账顺序：金额 → 分类（两级）→ **用途/备注（突出）** → 账户 → 日期 → 对方 → 标签。
- 分类选择只显示「未归档 且 父未归档」的项；账/CSV 同口径。
- 分类管理 `CategoryManager.tsx`（152 行）：新增「父分类」下拉（仅同级顶级、排除自身与归档项）+ 树形缩进；补「编辑」入口（复用后端按 id 更新，更新需同时支持 parentId）。
- 报表 `ReportsView.tsx` / `charts.tsx`：分类占比按大项，可展开子项；增加「按分类 / 按标签」维度切换（标签数据来自 month 交易的 `tags` 或 `tagTotals`）。
- 流水 `TransactionList.tsx`：显示标签 chip。
- 复用：`shared-ui/src/use-modal.ts`、`dialog.css` 的 `.entry-amount`/`.amount-chips`/`.fin-field`、`styles.css` 的 `--fin-*` 令牌、`icons.ts` 的 `categoryIcon`。

**文件规模红线**：各文件 ≤400；`ImportDialog.tsx`（408，已超）本轮不新增逻辑；`TransactionDialog`/`CategoryManager` 超限继续拆子组件。

---

## 五、本期不做

- 不做三级及以上分类、不做分类颜色自定义（沿用图标）。
- 不做标签管理页/标签库维护（自由文本 + 历史建议）。
- 不改 CSV 的父子分类匹配（仍按「名称 + 收支」；父子重名时按 `ORDER BY kind, sort, name` 取首个，风险已知，至少加同一父下重名提示）。
- 不做预算、周期提醒、投资持仓、多币种。
- 不改金额/记账的复式内核与收支口径。

---

## 六、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/finance-store.test.ts` | saveCategory 父子校验（同类、禁三级、禁自引用/环、undefined 与 null 语义）、listCategories 带 parentId；saveTransaction tags 往返、编辑保留/清空、重复标签去重 | 真实磁盘并发 |
| `tests/host/finance-report.test.ts` | categoryTotals 子→父汇总 + 子项明细（含归档子项、退款负值、父直接记账混合）；tagTotals 只计分类 posting、转账/调整不计、拆分交易正确 | 图表渲染 |
| `tests/e2e/finance.spec.ts` | 分类管理建大项+子项 → 记账选子项+标签+备注 → 报表按大项/按标签 → 流水显示标签；父归档后子项不可选 | 极端数据量 |
| `app.spec.ts` | 财务页仍可进入 | — |

- **迁移验证**：在带旧 `finance.db`（user_version=1）的 profile 副本上启动，分类/交易/报表正常、迁移成功；再验证降级（见回滚）。
- 提交前：`pnpm check` + `finance` E2E；高风险结构与数据迁移 → 独立深审；发版前全量。

---

## 七、实施顺序与提交拆分

1. **数据层 + RPC**：schema 迁移、loadViews 带 categoryParentId、分类父子校验、交易标签读写、报表两级与标签汇总、`finance.suggestions`、zod、白名单、单测。
2. **UI 记账**：拆 CategoryPicker / TagsInput / NoteField，两级选择、备注突出与常用备注、标签输入、父归档子不可选。
3. **UI 管理与报表**：分类管理父子+编辑、报表两级与按标签维度、流水标签 chip。

每步单独提交，各自跑对应单测；第 1 步后跑 `finance` E2E 验证迁移与后端闭环。

---

## 八、待拍板取舍

1. **默认子分类**：不预置、由用户自行添加（推荐，避免污染） vs 预置「餐饮→早餐/午餐/外卖」等常见子项。
2. **标签形式**：自由文本 + 历史建议（推荐，零维护） vs 预设标签库（需管理页）。
3. **报表标签维度**：加「按标签」汇总（推荐，才能跨大项归集） vs 仅流水显示、不加汇总。

---

## 九、回滚与兼容（已按挑刺修正）

- 结构只增不改（加列 + 加表），旧数据 NULL/空。
- **回滚不是直接换回旧版本即可**：`packages/host/storage/src/index.ts` 有版本守卫，`user_version=2` 高于旧代码的 `migrations.length=1` 会直接抛错、财务库打不开。
- 因此：**升级前必须先备份 `finance.db`**（关闭应用后复制整个 `profile/`，或后续用 `VACUUM INTO`）；回滚 = 用旧版本 + 恢复迁移前备份。方案把「旧库副本升级演练 + 降级恢复演练」列为发版门禁，并在发布说明提示备份。
- 迁移失败会由 `openDatabase` 抛错阻止启动，不会半途改库版本。
- 标签与备注输入仍走 zod + store 双层校验，中文错误经 `.fin-error` 显示。

---

## 内审修订记录

独立只读挑刺后采纳的修订：
- 回滚：删除"旧版本读新库安全"的错误结论，改为"版本守卫会拒绝旧代码 → 回滚需恢复迁移前 DB 备份"，列为发版门禁。
- 报表：纠正 month 不返回 categories；改为 `loadViews` 联表带出 `categoryParentId`；父子映射含归档项；明确退款/负值与 `>0` 过滤的处理。
- 标签：读用批量查询组 Map（不 JOIN postings 防扇出），写在同一事务内去重替换，明确 undefined/[] 语义。
- saveCategory：补 parent_id 更新、拒绝自引用、禁环、undefined vs null、同事务。
- 归档：父归档则子项不可选/不可记账，CSV/UI 同口径。
- tagTotals：明确只计分类 posting，转账/调整不计，不用 transaction.amountMinor。
- suggestions：专用 LIMIT 200 查询，不复用上限 50 的 helper，三处接线齐全。
