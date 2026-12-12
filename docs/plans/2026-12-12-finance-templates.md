# 财务记账模板 / 常用项方案

- 日期：2026-12-12
- 分级：L2（含 SQLite 结构迁移 v3）
- 用户已确认：模板不含金额；手动模板 + 自动最近；入口为记一笔弹窗 + 流水页快捷条
- 本版已按独立挑刺修订（见文末）。

## 一、对外变化

- 记一笔弹窗顶部出现「模板 / 常用」快捷条，点一下带出：类型、账户、分类、标签、备注、对方（金额仍自己填）。
- 弹窗内可「存为模板」（输入名字，保存当前组合）。
- 流水页顶部有一排常用项，点一下直接打开已预填的记一笔弹窗。
- 自动「最近使用」：取最近普通交易的常见组合去重展示，无需手动维护。

## 二、数据模型（迁移 v3）

`apps/desktop-host/src/finance-schema.ts` 追加第 3 个迁移（user_version 2→3）：

```sql
CREATE TABLE transaction_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,              -- expense | income | transfer
  account_id TEXT REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  category_id TEXT REFERENCES categories(id),
  payee TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', -- JSON 数组，模板级
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_templates_sort ON transaction_templates(sort);
```

- 模板不存金额；标签用 JSON 文本，解析必须 `try/catch` 回退 `[]`（坏行不能拖垮 `finance.state`）。
- 旧库升级与旧版本回滚同样受版本守卫约束（回滚需恢复迁移前备份）。

## 三、宿主与 RPC

新增 `apps/desktop-host/src/finance-templates.ts`，函数均接收 `db`：

- `EntryPreset`：`{ id, source: 'template'|'recent', name, kind, accountId?, toAccountId?, categoryId?, payee, note, tags }`
- `listTemplates(db)` / `saveTemplate(db, input)` / `deleteTemplate(db, id)`
- `recentPresets(db, limit=8)`：
  - 只取**恰好 2 条分录**且非 `adjust` 的交易（拆分交易不参与，避免漏分录）。
  - expense/income：账户 + 分类各一；transfer：按金额正负区分转出/转入账户。
  - 去重键 `kind|accountId|toAccountId|categoryId|payee|note|sortedTags`，生成的 `id` 用该键（稳定），展示名取分类名 / 对方 / 转账。
- `listPresets(db)` → `{ templates, recent }`
- 校验：name ≤20；kind 合法；金额类必须 categoryId；转账必须两个不同 accountId；**引用的账户/分类必须存在且未归档**。
- `FinanceStore` 增加同名方法（`listTemplates`/`saveTemplate`/`deleteTemplate`/`listPresets`），RPC 通过 store 调用（store 的 `database()` 保持私有）。

接线：
- 新 RPC：`finance.presets`、`finance.savePreset`、`finance.deletePreset`。
- `finance.state` 返回增加 `presets`。
- `index.ts` 白名单、`workbench.patch.yml`、zod：`name.max(20)`、`payee.max(60)`、`note.max(200)`、`tags` 复用商店端 `normalizeTags`（≤10、每个 ≤20）。

## 四、UI

- `types.ts`：`EntryPreset`、`FinanceState.presets`。
- 新增 `PresetChips.tsx`：渲染模板（带名字）与最近项；`data-testid=finance-preset-<source>-<id>`；空态不占位。
- `TransactionDialog.tsx`：
  - 新增可选 `preset`；**不用 key 重挂**，而是用显式 `applyPreset` 只设置 type/account/category/payee/note/tags，**不动 amount 与 date**。
  - 若预设引用已归档/不存在的账户或分类：回退到当前默认值并给出提示，不阻断保存。
  - 顶部接 `PresetChips`；紧凑的内联「存为模板」（名字 + 保存），保存后刷新 state。
- `LedgerView.tsx`：顶部常用项快捷条（复用 `PresetChips`），点击 `onUsePreset(preset)`。
- `App.tsx`：`txDialog` 增加 `preset?`；`state.presets` 传给弹窗与流水页；存模板后 `refreshAll`。
- 文件 ≤400；`PresetChips` 独立，对话框保持紧凑。

## 五、本期不做

- 模板不设默认金额、不做排序拖拽。
- 不做周期账单、预算（后续任务）。
- 自动最近项只展示，不可编辑/删除。

## 六、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/finance-templates.test.ts` | 模板 CRUD、标签 JSON 往返与坏行回退、最近组合去重（仅 2 分录、跳过 adjust、转账方向）、归档引用拒绝 | 真实磁盘并发 |
| 迁移 | 新库走全部迁移；补一个「预置 v2 结构的库 → 打开后 v3 迁移且旧数据保留」用例（用 `openDatabase` 直接构造 v2 库） | 真实旧 profile |
| `tests/e2e/finance.spec.ts` 追加 | 存模板 → 关窗 → 点流水页 `finance-preset-template-*` → 字段回填且金额为空 → 保存成功 | 极端数据量 |

提交前 `pnpm check` + `finance` E2E；结构变更走独立深审；发版前 `pnpm gate`。

## 七、实施顺序

1. 迁移 v3 + `finance-templates.ts` + FinanceStore/RPC/白名单 + 单测。
2. UI：PresetChips、TransactionDialog 接入与存模板、LedgerView 快捷条、App 接线。
3. E2E 追加。

---

## 内审修订记录

- 补 `FinanceStore` 模板方法，解决插件取不到私有 db。
- preset 改为显式 `applyPreset`，不用 key 重挂，保留金额/日期。
- 归档引用：保存拒绝；套用回退默认并提示。
- recent 仅取 2 分录交易，转账按正负取账户，稳定 id，跳过 adjust。
- tags JSON 解析容错回退 `[]`。
- 增加迁移存量升级用例、e2e 用稳定 testid 并断言金额为空。
- zod 补字段上限，PresetChips 独立避免超 400 行。
