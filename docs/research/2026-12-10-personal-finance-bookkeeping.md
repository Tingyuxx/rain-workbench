# 个人资产管理与记账：同类项目调研

- 日期：2026-12-10
- 调研档位：`deep`
- 时效窗口：2025–2026 一手资料为主，项目元数据取 2026-12-10
- 关联上下文：听雨工作台（Windows 本地离线、单用户、Electron + TypeScript + SQLite，AGPL-3.0），新增「个人资产管理与记账」功能前的选型调研

## 顶层结论

1. **推荐「单式录入体验 + 复式内核」**：用户只看到金额、账户、分类、备注；数据库用 `交易 + 分录（postings）` 保证转账、负债、拆分和净资产正确。比纯单式流水稳，比 GnuCash 式复式界面轻。
2. **首版做三块闭环**：账户与净资产、快速记一笔、月度收支/分类报表；预算与周期/订阅作为第二层；投资持仓、行情、多币种、银行直连都不进首版。
3. **技术选型**：SQLite 单文件，金额用整数「分」，沿用 `@workbench/storage` 的 `openDatabase` 迁移；参照 Actual Budget（MIT、TS/Electron、本地 SQLite）而不是 Firefly III（PHP/MySQL Web）或 Maybe（Rails/Postgres，已归档）。

## 非显而易见的发现

- **高星不等于可维护**：Maybe 有 54.2k★，但仓库已于 2025-07-24 归档，不能作为依赖或长期参照（[GitHub](https://github.com/maybe-finance/maybe)，2026-12-10）。
- **复式不是过度设计，复式界面才是**：Firefly III 采用严格复式，Actual 采用单式流水 + 信封预算，两者是正交设计；个人工具可以只在数据层做双分录，界面保持「记一笔」（[Firefly III](https://github.com/firefly-iii/firefly-iii)、[Actual](https://github.com/actualbudget/actual)）。
- **Actual 最贴近本项目**：MIT、TypeScript/Electron、SQLite 本地优先，支持父子拆分、on/off-budget、CSV/QIF/OFX 导入；但官方文档明确暂不原生支持多币种（[Actual docs](https://actualbudget.org/docs/budgeting/)，2026）。
- **Wealthfolio 是资产侧的最佳参照**：AGPL、本地 SQLite、净资产类别齐全（现金/投资/房产/车辆/收藏/贵金属/其他 + 贷款/按揭），支持手工活动与 CSV，券商同步是付费可选项（[GitHub](https://github.com/wealthfolio/wealthfolio)，2026-12-10）。
- **订阅 ≠ 周期交易**：Wallos 把订阅做成独立模型（金额、币种、周期、下次到期、分类、提醒），比用普通周期账单硬套更清晰（[Wallos](https://github.com/ellite/Wallos)）。
- **导入去重不能只看日期+金额**：优先 `external_id/FITID`，否则用「账户+日期+金额+对方+备注」哈希并加时间窗；hledger 的 `.latest` 只是按日期跳过，不是真正去重（[hledger manual](https://hledger.org/hledger.html)，2026-12-10）。
- **SQLite 金额不要用 REAL**：用 `INTEGER` 存最小单位（分）；`NUMERIC` 亲和会静默把数字文本转成数字，配合 `STRICT` 表更稳（[SQLite datatype3](https://sqlite.org/datatype3.html)，2026-12-10）。

## 核心对比与一手证据

### 记账/预算类

| 项目 | 记账模型 | 账户与余额 | 预算 / 周期 / 导入 | 存储与离线 | 许可 / 活跃度 |
|---|---|---|---|---|---|
| [Firefly III](https://github.com/firefly-iii/firefly-iii) | 严格复式：交易组→日记账→两腿，必有出有入；支持拆分、分类、标签 | asset / expense / revenue / liability；期初余额也是交易 | 按日/周/月/季/年设支出上限；周期交易；独立 Data Importer | MySQL/MariaDB/PG/SQLite；Web 自托管 | AGPL-3.0；25.5k★；2026-12-08 活跃 |
| [Actual Budget](https://github.com/actualbudget/actual) | 单式流水；转账双向关联；父子拆分；标签 | on/off-budget 两类，无信用卡/贷款子类；余额=期初+流水 | 信封/零基预算、结转、超支调拨；schedules；CSV/QIF/OFX/QFX/CAMT；不原生多币种 | SQLite 本地优先 + 可选 sync server；TS/Node/Electron | MIT；30.8k★；2026-12-09 活跃 |
| [Maybe](https://github.com/maybe-finance/maybe) | Rails 多态 Entry；账户含资产/负债子类 | Depository/CreditCard/Crypto/Investment/Loan 等；余额快照 | 有预算/分类/导入模型，交互细节未核实 | PostgreSQL + Docker | AGPL-3.0；54.2k★；**2025-07-24 已归档** |
| [Money Manager Ex](https://github.com/moneymanagerex/moneymanagerex) | 单式流水 + 转账；拆分可挂多标签 | checking / credit card / savings / stock / asset；无限层级分类 | 预算 + 现金流预测；计划账单；CSV/QIF | SQLite + AES；桌面 + 官方移动端 | GPL-2.0；2.3k★；2026-12-09 活跃 |
| [GnuCash](https://github.com/Gnucash/gnucash) | 严格复式；拆分；应收/应付 | 完整会计科目类型 | 预算、周期交易；QIF/OFX | XML 默认；SQLite 等官方称实验性；仅桌面 | GPL；4.4k★；2026-12-06 活跃 |
| [HomeBank](http://homebank.free.fr/en/features.php) | 单式流水 + 内部转账；类别拆分、标签 | Bank / Cash / Asset / Credit card / Liability | 月/年预算、计划交易、现金流预测；QIF/OFX/QFX/CSV | Windows/Linux/macOS 桌面 | GPL；官网无官方 GitHub；活跃度未查清 |

### 资产/投资/订阅类

| 项目 | 资产与账户模型 | 持仓 / 行情 / 盈亏 | 报表 | 订阅 | 存储 / 许可 |
|---|---|---|---|---|---|
| [Wealthfolio](https://github.com/wealthfolio/wealthfolio) | 多账户；净资产类别：现金/投资/房产/车辆/收藏/贵金属/其他；贷款按揭计入负债 | 手工活动 + CSV；可选付费券商同步；FIFO/加权/LIFO/HIFO；TWR/MWR；多币种 FX | 净资产趋势、配置、业绩基准、再平衡目标、储蓄/退休模拟 | 有支出/预算，独立订阅模型未核实 | SQLite；AGPL-3.0；9.9k★；2026-12-10 活跃 |
| [Ghostfolio](https://github.com/ghostfolio/ghostfolio) | 仅投资账户，无负债/净资产 | 手工交易 + 导入；Yahoo/CoinGecko/Alpha Vantage 等行情；ROAI | 多周期 ROAI、持仓图表、配置、风险静态分析 | 无 | PostgreSQL + Prisma + Redis；AGPL-3.0；9.8k★ |
| [Portfolio Performance](https://github.com/portfolio-performance/portfolio) | 证券账户 + 现金账户，偏投资组合 | CSV/PDF 对账单；本地 XML；成本/税务计算强 | 业绩、税务、资产配置 | 无 | 本地 Java 桌面；EPL-1.0；4.2k★ |
| [Wallos](https://github.com/ellite/Wallos) | 仅订阅 | 无 | 支出统计、年度成本 | 名称/价格/币种/周期/下次付款/分类；邮件、Discord、Telegram、Gotify、Webhook | SQLite + PHP cron；GPL-3.0；8.9k★ |

### 消费级 App 的功能基线

Copilot Money 与 Monarch 的一手页面显示：净资产总览、银行/信用卡/投资/贷款/房产聚合、预算、周期扣款/订阅识别、提醒、自定义趋势图是主流配置；自动银行同步与实时行情是主要付费点（[Copilot](https://www.copilot.money/)、[Monarch](https://www.monarch.com/)，2026-12-10）。

国内 App（随手记/钱迹/鲨鱼记账）页面受登录墙或 404 限制，本轮未拿到一手功能表；按同类通识，快速记账通常是「打开即数字键盘、分类图标九宫格、常用置顶、账户/日期/备注同屏」。

## 对听雨工作台的落地建议

### 首版（MVP）必须保留

- **3 秒记一笔**：金额键盘、常用分类置顶、账户选择、备注、日期。
- **账户与净资产**：现金/银行卡/信用卡/贷款/投资/房产等类型；资产减负债；余额由交易与期初推导。
- **月度报表**：收支合计、分类占比、趋势、账单日历。
- **数据安全**：本地 SQLite、CSV/JSON 导出与备份、零联网。

### 第二层（按需）

- 分类预算（先做简单限额，不做信封结转）。
- 周期交易模板与订阅到期提醒（本地通知）。
- CSV 导入（列映射、去重、导入批次）。
- 简单投资持仓：手工买卖/分红、手工价格、成本与盈亏；行情源后置。

### 明确不做

- 银行/券商直连、云同步、多人共享、AI 自动分类。
- 完整复式会计界面、发票/应收应付、税务申报。
- 首版多币种深化（先单币种；保留 `currency` 字段，后续加汇率表）。
- 实时行情与复杂基准（TWR/MWR、再平衡）。

### 推荐数据模型（简化复式）

```text
accounts(id, name, type, currency, opening_balance_minor, archived, sort)
transactions(id, date, payee, note, created_at, updated_at, deleted_at)
postings(id, transaction_id, account_id, category_id, amount_minor, fx_rate, base_amount_minor)
categories(id, name, parent_id, kind: income|expense, icon, sort)
tags / transaction_tags
budgets(id, category_id, period, amount_minor)
recurring(id, freq, interval, byweekday, bymonthday, start, end, next_run, template)
prices(asset_id, date, price, currency)
import_batches(id, source, imported_at)
settings(key, value)
```

- 转账 = 同一交易两条分录；拆分 = 同一交易多条分录；分类挂在分录上。
- 金额用整数分；日期用 `YYYY-MM-DD` 文本；时间戳用 UTC。
- 交易软删除 + 审计；周期生成用 `UNIQUE(rule_id, occurrence_date)` 幂等。

## 生产级约束、口径风险与边界

- **分录平衡校验**：每笔交易写入时校验金额和为零，否则余额会漂移。
- **导入风险**：CSV/QIF 的日期与借贷符号歧义、千分位/小数逗号、重复导入；必须保留导入批次和原始行。
- **多币种**：保留原币金额、交易时汇率、本位币金额；不要直接改原金额。
- **备份与恢复**：SQLite 用 `VACUUM INTO`/backup API 做一致性快照，并实际演练恢复。
- **加密**：SQLCipher 需替换 Electron 的 SQLite 构建，成本较高；首版可依赖 Windows BitLocker + 加密导出，默认零联网、日志脱敏。
- **许可**：本项目 AGPL-3.0，可参考 AGPL/MIT 项目的设计与思路；不要直接复制 GPL-2.0/GPL-3.0 代码片段，避免许可混用。

## 未查清缺口与置信度

- **高置信（一手已核实）**：Firefly III 复式、Actual 单式+信封与不支持多币种、Maybe 已归档、Wealthfolio 净资产类别、Wallos 订阅模型、SQLite 金额用整数、Beancount/hledger 的分录结构。
- **中/低置信（推算或间接）**：Firefly III 具体导入格式、HomeBank 活跃度、Maybe 预算交互、投资行情源细节。
- **未查清缺口**：国内随手记/钱迹/鲨鱼记账的一手功能与定价；OFX 字段级细节；SQLCipher 在 Electron 中的实测成本；Portfolio Performance 行情源覆盖。

## 建议下一步

1. 先确认范围：**记账为主、资产为主，还是两者并重**；首版是否要预算、订阅提醒、投资持仓、CSV 导入。
2. 确认后进入 `oil-plan`，按「账户/交易/分录/分类」最小闭环拆 bundle 与 RPC，先做账户+记一笔+月度报表+净资产，再迭代预算与导入。
3. 最小验证：用一个真实月份的手工数据走通「记账 → 余额 → 月度分类占比 → 净资产」，再决定是否加预算与订阅。
