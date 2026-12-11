# 打卡功能重设计方案

- 日期：2026-12-10
- 分级：L2
- 状态：待确认
- 前置：`docs/specs/2026-12-07-habits.md`（首版实现）
- 后续补充（2026-12-10）：新增「自由打卡」，用户可当天添加临时项或存为常用项；原「界面完全不自助新增」仅适用于内置项。详见 `docs/design/2026-12-10-free-habit-checkin.md`。

## 一、要解决什么与外部可见变化

首版打卡是「工具型」界面：工具栏、新增/编辑/删除/暂停/归档按钮、密集的历史操作。用户希望整体重做成更像成熟习惯 App 的清爽卡片风格，以「今日清单」为核心，打卡项由开发内置，界面只负责打卡和查看。

改动前后：

| 位置 | 现在 | 重做后 |
|---|---|---|
| 打卡首页 | 工具栏 + 卡片列表 + 管理按钮 | 日期问候 + 整体进度环 + 今日打卡卡片；完成项移到底部 |
| 打卡操作 | 通用按钮组 | 每项按自身方式：一键完成、+1 数量、+10 分钟、完成后写备注 |
| 新增/编辑/删除/暂停/归档 | 界面可操作 | 全部移除，由开发在代码中维护 |
| 历史 | 卡片内展开 12 周热力图 | 保留：卡片「历史」展开 12 周热力图，可补卡 |
| 统计 | 无 | 新增「月报」页：本月完成率、每日趋势、每项月历 |
| 首页今日概览 | 今日打卡卡片 | 保留，数据接口不变 |

## 二、改动范围与现成基建复用

### 复用

- 现有宿主插件模式：`bundles/habits` + `apps/habits-ui` + `apps/desktop-host/src/habits-*.ts`。
- 现有 `JsonStore`（`@workbench/storage`）原子写入与损坏拒绝覆盖。
- 现有 `HabitRecord` 记录格式（`habitId/date/value/note/updated`）。
- 现有频率与目标类型：每日 / 每周 N 次 / 指定星期；完成 / 数量 / 时长。
- 现有 `CheckInDialog`（补卡与备注）、`Heatmap`（12 周）、`useModalProps`。
- 现有 Lucide 图标库；不引入图表库，趋势图用手写 CSS/SVG。

### 修改文件

| 文件 | 改动 |
|---|---|
| `apps/desktop-host/src/habits-presets.ts` | 新建：内置打卡项定义（默认空数组），含图标与主色 |
| `apps/desktop-host/src/habits-store.ts` | 只持久化记录；读取旧文件时保留 `records`、忽略旧 `habits` |
| `apps/desktop-host/src/habits-stats.ts` | 今日视图与连续天数；移除暂停/归档分支（目标 ≤ 250 行） |
| `apps/desktop-host/src/habits-month.ts` | 新建：月报纯函数，避免 stats 膨胀 |
| `apps/desktop-host/src/habits-plugin.ts` | 只保留 `state` / `checkIn` / `uncheck` / `month` |
| `apps/desktop-host/src/index.ts` | 新增 `habits.month` 转发；移除 `saveHabit` / `deleteHabit` / `setHabitStatus` 路由 |
| `bundles/habits/workbench.patch.yml` | 白名单同步为 `state` / `month` / `checkIn` / `uncheck` 四个方法 |
| `apps/habits-ui/src/icons.ts` | 新建：图标注册表（只打包用到的 Lucide 图标） |
| `apps/habits-ui/src/App.tsx` | 今日 / 月报两个标签页 |
| `apps/habits-ui/src/HabitCard.tsx` | 新建：卡片、进度环/条、按项打卡操作 |
| `apps/habits-ui/src/MonthView.tsx` | 新建：月报总览、每日趋势、每项月历 |
| `apps/habits-ui/src/CheckInDialog.tsx` | 简化：保留补卡数值、备注与「清除记录」 |
| `apps/habits-ui/src/Heatmap.tsx` | 沿用，微调颜色 |
| `apps/habits-ui/src/HabitDialog.tsx` | 删除 |
| `apps/habits-ui/src/styles.css` | 重写为清爽卡片风格（超过 400 行时拆出 `month.css`） |
| `apps/habits-ui/src/types.ts` / `utils.ts` | 视图类型与月报类型 |
| `apps/web/src/components/TodayOverview.tsx` | 仅核对接口，不改结构 |
| `tests/host/habits-store.test.ts` | 改测记录存储、旧结构兼容、损坏保护 |
| `tests/host/habits-stats.test.ts` | 今日视图与连续天数 |
| `tests/host/habits-month.test.ts` | 新建：月报完成率、周频率、未来日期 |
| `tests/e2e/habits.spec.ts` | 重写为今日卡片 + 月报 + 补卡 + 无管理入口 |

所有文件控制在 400 行以内；`habits-stats` / `habits-month` 与 UI 组件按上表拆分，避免单文件膨胀。

### 本期不做

- 界面新增/编辑/删除/暂停/归档打卡项。
- 到点提醒、通知、游戏化等级、云同步、导入导出。
- 深色主题（沿用工作台浅色）。
- 图表库与复杂动画。

## 三、数据与兼容

### 打卡项改为代码内置

```ts
// apps/desktop-host/src/habits-presets.ts
export interface HabitPreset {
  id: string;                 // 稳定 id，如 'water'
  name: string;
  since: string;              // 生效日 YYYY-MM-DD，之前的日期不算应打卡
  frequency: HabitFrequency;  // 每日 / 每周 N 次 / 指定星期
  target: HabitTarget;        // 完成 / 数量 / 时长
  icon: string;               // 图标注册表键名
  accent: string;             // 卡片主色
  note: boolean;              // 完成后是否可写备注
  sort: number;
}

export const BUILTIN_HABITS: HabitPreset[] = [];  // 先不添加
```

- 新增习惯：开发编辑此文件并重新构建/发版；用户无需操作。`since` 用于避免把习惯出现之前的日子算进完成率。
- `note` 与 `target` 组合即实现「按项混合」打卡方式。
- E2E 通过环境变量 `WORKBENCH_HABITS_E2E=1` 注入两条测试用内置项（`since` 设为测试月份之前）；正式运行不受影响。

### 记录文件

`<profile>/data/habits-store/data.json` 只保存记录：

```json
{ "version": 2, "records": [{ "habitId": "water", "date": "2026-12-10", "value": 3, "note": "", "updated": "..." }] }
```

- 读取兼容旧结构 `{ habits, records }`：取 `records`，忽略 `habits`（用户当前无打卡记录）。
- 结构校验仍然严格：`records` 必须是数组；若存在 `habits` 字段，也必须是数组，否则视为文件损坏并拒绝覆盖（保留现有损坏保护）。
- 记录中未知 `habitId` 直接忽略，不影响界面。
- 打卡项定义不再写入磁盘，避免代码与数据双重来源。
- 写记录时若未传 `value` 且当天已有记录，沿用旧值，避免「只改备注」把数量/时长覆盖成 1。

## 四、界面设计

### 今日页（默认）

- 顶部：`12 月 10 日 · 周四`、一句状态文案（如「今天还有 2 项」）、右侧整体进度环（已完成/应完成）。
- 卡片网格：宽屏两列、窄屏单列；卡片圆角 16px、白底、轻阴影、留白充足。
- 卡片内容：
  - 左侧：主色浅底图标块 + 名称 + 频率说明（如「每天 · 8 杯」）。
  - 中部：进度（环或细条）、连续天数。
  - 右侧：主操作按钮。
- 按目标类型的操作：
  - 完成：大按钮「完成」；已完成显示勾选与「撤销」。
  - 数量：`3 / 8 杯` + 细进度条；`+1` 与「完成」。
  - 时长：`20 / 30 分钟` + 细进度条；`+10 分钟` 与「完成」。
  - 备注：一键完成后，卡片下方出现一行轻量备注输入，回车或失焦自动保存；保存时沿用当天记录的数值。
- 完成项按完成时间移到底部「已完成」区域，弱化显示，仍可撤销。
- 指定星期今天不到期的习惯不显示打卡卡片，只在底部用一行「今天休息：…」提示。
- 空状态：没有内置打卡项时显示一张提示卡「还没有打卡项，想加什么告诉开发即可」。
- 卡片底部保留「历史」文字按钮，展开 12 周热力图，可点日期补卡。

### 月报页

- 顶部月份切换：`‹ 2026 年 12 月 ›`，不允许切到未来月份。
- 总览：本月完成率、完成次数、日均完成。总览只统计每日/指定星期项，周频率按项单独计算；日均完成 = 每日/指定星期完成次数 / 已过天数。
- 趋势：本月每天的完成比例，用等高细条展示；没有应打卡项的日期留空。
- 每项：
  - 完成率与当前连续天数。
  - 7 列月历小格：已完成、未完成、不需打卡、未来日期四种状态；未来日期不可点击，其余点击打开补卡弹窗。
  - 每周 N 次的习惯按月内「达标周数 / 已结束周数」计算完成率，月历仍显示每天记录。
- 计算规则：
  - 每日/指定星期：应打卡日为频率命中且不早于 `since` 的日期；完成率 = 完成天数 / 已过的应打卡天数。
  - 每周 N 次：周期按「周一的日期落在本月」划分；达标判定使用该周 7 天的记录（跨月也读取）。
  - 已结束（周日早于今天）的周计入分母，达标计入分子；当前周达标时分子分母同时 +1，未达标时都不计；未来周不计入。
  - 未来日期与 `since` 之前的日期都不计入分母。
  - 分母为 0 时完成率显示为「—」，不显示 0%，避免月初误读。

## 五、宿主 RPC

- `habits.state` → `{ habits: HabitSummary[], records, today }`
  - `HabitSummary` 含名称、频率、目标、图标、主色、`note`、`todayDue`、`todayValue`、`todayDone`、`weekValue`、`streak`、`streakUnit`。
- `habits.month { month?: 'YYYY-MM' }` → 月报数据（总览、每日趋势、每项月历）。
- `habits.checkIn { habitId, date, value?, note? }`（今日打卡、累计、补卡、备注统一入口；省略 value 且已有记录时沿用旧值）。
- `habits.uncheck { habitId, date }`。
- 移除：`habits.saveHabit`、`habits.deleteHabit`、`habits.setHabitStatus`。
- 补卡弹窗保留「清除记录」按钮（调用 `uncheck`），用于纠正误补，不属于习惯管理。

## 六、关键取舍

1. **打卡项放代码还是放数据文件**：选代码。用户明确不需要自助新增，代码是唯一来源，避免「界面删了但数据还在」的歧义；代价是加习惯需要改代码发版，符合用户预期。
2. **旧的 paused/archived 字段**：直接移除。界面没有暂停/归档，统计逻辑同步简化，不保留无用分支。
3. **月报与 12 周热力图并存**：热力图留在今日卡片的历史里负责补卡；月报负责完成率与趋势，两者职责分开，不重复堆在首页。
4. **空列表上线**：用户选择「先不添加」，正式版首屏为空状态；等用户确认想加的习惯后，改 presets 再发版。
5. **E2E 数据**：用 `WORKBENCH_HABITS_E2E` 注入测试习惯，不把示例习惯带进正式版。

## 七、分层验证

### 局部快测

```sh
pnpm typecheck:host && pnpm typecheck:web && pnpm lint && pnpm test --run
```

### 端到端

```sh
pnpm build && node node_modules/@playwright/test/cli.js test tests/e2e/habits.spec.ts
```

`habits.spec.ts` 覆盖：

- 今日页显示两条内置习惯与整体进度。
- 一键习惯：完成 → 移入已完成 → 撤销。
- 数量习惯：`+1` 累计 → 完成 → 进度与首页卡片同步。
- 备注习惯：完成后写备注，刷新后仍在。
- 月报：切换月份、完成率文本、点月历日期补卡。
- 界面不存在「新增 / 编辑 / 删除 / 暂停 / 归档」入口。
- 首页今日概览显示今日打卡进度。

### 合并门禁

快测 + `pnpm build` + 全量 E2E（发版前）。

### 测试 seam

| seam | 抓什么 | 漏什么 |
|---|---|---|
| `habits-stats` 单测 | 频率到期、目标完成、连续天数、月报完成率与周频率、未来日期 | DOM 交互与视觉 |
| `habits-store` 单测 | 记录读写、旧结构兼容、未来日期拒绝、损坏文件保护 | 真实并发 |
| `habits.spec.ts` | 今日卡片、按项打卡、备注、月报、补卡、无管理入口 | 通知（不做） |

## 八、收尾

- 更新 `docs/handoff.md` 的打卡描述与侧边栏说明。
- `CHANGELOG.md` 的 `## [Unreleased]` 记录重做内容。
- 复查 `bundles/habits/workbench.patch.yml` 白名单与宿主路由一致。
- 发版前跑全量门禁。
