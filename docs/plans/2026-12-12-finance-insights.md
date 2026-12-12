# 财务「看得更清楚」方案（筛选 / 年度 / 对比 / 概览卡）

- 日期：2026-12-12
- 分级：L2（无数据库结构变更，均为读接口 + UI）
- 用户选择：流水搜索筛选、年度报告与热力图、账户/标签对比、概览花费卡片
- 实施分两批，每批单独提交
- 本版已按独立挑刺修订（见文末）。

## 一、对外变化

1. **概览卡**：顶部增加「今日花费」，并把「本月支出」文案改为「本月花费」；保留净资产、本月收入、本月结余。`.stat-grid` 改为自适应（不再固定 4 列）。
2. **流水筛选**：流水页新增筛选条——关键词（对方/备注/分类）、类型、账户、分类（含父分类匹配子项）、标签、金额区间、日期区间。有筛选时显示命中结果（最多 200 条）；清空后回到当前月。
3. **年度报告**：报表页增加「月 / 年」切换。年度视图含：年度收入/支出/结余/储蓄率卡片、12 个月对比、全年支出热力图（未来日期弱化）、按账户对比、按标签对比。
4. **账户/标签对比**：在年度视图内，用横向条展示各账户/标签的年度收入与支出。

## 二、宿主与 RPC（无表结构变更）

### 新增查询（避免误用单月/上限 50 的旧 helper）
- `finance-ledger.ts` 不直接堆搜索逻辑，新增 `apps/desktop-host/src/finance-search.ts`：
  - `searchTransactions(db, filters)`：先按日期区间在 SQL 里取最近 **2000 条候选**（无日期区间时取最近 2000 条），`loadViews` 后按关键词/类型/账户/分类（父分类含子项）/标签/金额过滤，返回前 200 条，按日期倒序。
  - 方案明确口径：**最多回看最近 2000 条交易**；更早数据暂不搜索（避免全表内存放大）。
- `finance-ledger.ts` 新增 `listYearTransactions(db, year)`（SQL `date >= 'YYYY-01-01' AND date < 'YYYY+1-01-01'` 且 `deleted_at IS NULL`），供年度聚合。

### RPC
- `finance.state` 增加 `todaySummary: { incomeMinor, expenseMinor }`（用当月的 transactions 过滤今天日期，跨日由下次加载刷新）。
- 新增 `finance.transactions(filters)` → `{ transactions }`。
- 新增 `finance.year { year: 'YYYY' }`：
  ```ts
  {
    year,
    today: 'YYYY-MM-DD',
    months: [{ month, incomeMinor, expenseMinor, netMinor, future }],
    totals: { incomeMinor, expenseMinor, netMinor, savingsRate },
    heatmap: [{ date, expenseMinor, incomeMinor, future }],
    expenseCategories: CategoryTotal[],
    expenseTags: TagTotal[],
    byAccount: [{ id, name, incomeMinor, expenseMinor }],
  }
  ```
- 纯函数放 `apps/desktop-host/src/finance-year.ts`：`yearMonthlyTotals`、`heatmapTotals`、`savingsRate`、`accountTotals`。
  - `accountTotals` 只统计 `categoryKind` 为 income/expense 的分类分录，**转账与余额调整不计**；账户名取 `posting.accountName`。
- 接线三处齐全：`finance-plugin.ts`（register + zod：year 正则 `/^\d{4}$/`、金额/日期/枚举、limit 上限）、`index.ts` 白名单、`workbench.patch.yml`。

## 三、UI

- `OverviewView.tsx`：加「今日花费」卡（testid `finance-today-spend`），「本月支出」改「本月花费」；`styles.css` 的 `.stat-grid` 改 `repeat(auto-fit, minmax(140px, 1fr))`。
- `LedgerView.tsx`：加 `accounts: AccountView[]` prop（`App.tsx` 传入 `state.accounts`）；新增 `LedgerFilters.tsx`：
  - 关键词、类型、账户、分类（父分类选中等同匹配其子项）、标签、金额区间、日期区间、重置。
  - 标签选项来自 `finance.suggestions`（组件挂载时拉取，失败忽略）。
  - 输入 250ms 防抖调用 `finance.transactions`；有筛选时渲染平铺结果 + 命中数；无筛选沿用按月分组。
- `ReportsView.tsx`：增加「月 / 年」切换（testid `finance-report-month` / `finance-report-year`）；年度模式在组件内 `invoke('finance.year')` 并渲染 `YearReportView`（自带 loading/error 与重试）。
- 新增 `YearReportView.tsx`：年度卡片、`MonthlyBars`、`Heatmap`、`AccountBars`、`TagBars`。
- 新增 `Heatmap.tsx`：全年 CSS grid，7 列，按支出强度着色，`future` 日期弱化；`title` 显示日期与金额。
- 复用：`formatCents`、`monthLabel`、`shortMonth`、`TagBars`、`.fin-card`、`--fin-*` 令牌。
- 文件 ≤400：`LedgerFilters`/`YearReportView`/`Heatmap` 独立；`finance-search`/`finance-year` 独立，避免 `finance-ledger`（386）与 `finance-report` 膨胀。

## 四、本期不做

- 不做导出图片/PDF、自定义报表、预算、周期账单、投资持仓、多币种。
- 搜索不做全文索引；明确只回看最近 2000 条。
- 不做跨午夜自动刷新（今日卡以页面加载/刷新时为准）。

## 五、测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `tests/host/finance-search.test.ts` | 关键词/类型/账户/分类（父含子）/标签/金额/日期、200 条上限、2000 候选截断、跳过软删 | 真实大数据量性能 |
| `tests/host/finance-year.test.ts` | 12 月聚合、储蓄率除零、热力图 365/366 与 future、accountTotals 排除转账/调整 | 图表渲染 |
| `tests/host/finance-report.test.ts` | `summarizeTransactions` 支持 todaySummary 用例（当天/非当天） | — |
| `tests/e2e/finance.spec.ts` 追加 | 今日花费卡；流水筛选命中与清空；报表切年度、热力图与账户/标签对比可见 | 极端数据量 |

提交前 `pnpm check` + `finance` E2E；发版前 `pnpm gate`。

## 六、实施顺序

**批次 1（概览 + 流水筛选）**
1. 宿主：state.todaySummary、`finance-search.ts`、transactions RPC/白名单/zod。
2. UI：Overview 今日卡 + stat-grid；LedgerFilters + App 传 accounts。
3. 单测 + E2E。

**批次 2（年度报告 + 对比）**
1. 宿主：`finance-year.ts`、listYearTransactions、finance.year、RPC/白名单/zod。
2. UI：Reports 月/年切换、YearReportView、Heatmap、AccountBars。
3. 单测 + E2E。

## 七、待确认默认

- 流水筛选：**全部历史回看最近 2000 条，结果最多 200 条**。
- 年度入口：报表页「月/年」切换。
- 概览：新增今日花费，保留本月收入/花费/结余。

---

## 内审修订记录

- 明确搜索候选上限 2000 与结果 200，新增 `finance-search.ts`，不再误用上限 50 的 helper。
- 新增 `listYearTransactions` 与 `finance-year.ts`；热力图补 `future`。
- App 给 LedgerView 传 accounts；标签选项来自 `finance.suggestions`；父分类筛选匹配子项。
- 年度数据由 ReportsView 自身拉取，不依赖 App 新状态。
- `accountTotals` 排除转账/调整；`.stat-grid` 改自适应。
- 拆新文件避免 `finance-ledger`/`finance-report` 超 400；补 testid 与测试明细。
