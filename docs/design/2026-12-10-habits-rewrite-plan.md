# 打卡模块重构方案（v4）

- 日期：2026-12-10
- 分级：L3（数据结构 + UI 全面重构）
- 状态：已确认（2026-12-10）；内置习惯全部可编辑 + 模板库
- 调研依据：`docs/research/2026-12-10-habit-apps-feature-survey.md`
- 用户优先级：自定义习惯能力、日常记录体验、统计与数据安全；本期不做提醒/托盘

## 一、结论

不保留现有 UI/数据结构的补丁式演进，按新领域模型重写宿主与界面；但**保留功能与数据**，旧 v3 数据在首次启动时自动迁移并先备份。打卡仍是一个 bundle（`habits-store` + `habits-ui`），不拆新应用。

重构的理由：现有模型同时存在内置项、常用项、临时项三套概念，统计与月报按旧结构生长；继续加频率、目标、负向习惯会让分支爆炸。新模型把「习惯定义」「每日记录」「临时记录」分开，后续加提醒/导出不需要再改核心。

## 二、目标与不做

### 目标（本期）
- 所有习惯统一为用户可管理的定义：名称、图标、颜色、分组、频率、目标、备注开关、停用/归档。
- 频率：每天、指定星期、每周 N 次、每隔 N 天。
- 目标：完成一次、至少 N（单位）、不超过 N（负向/限制）、时长 N 分钟、自由数值。
- 今日页：一键完成、数值输入、跳过、撤销、备注、快捷自由记录、键盘操作。
- 回顾页：月历/热力图、单习惯月历、完成率、连续天数、年度热力图。
- 管理页：习惯增删改、分组、排序、模板库、归档/恢复。
- 数据：JSON 全量导出/导入、CSV 记录导出、导入预览与合并、自动备份、迁移前备份。
- 旧 v3 数据与现有功能全部保留。

### 不做（本期）
- Windows 通知提醒、托盘常驻、自动健康数据。
- 社交、排行榜、押金、RPG 游戏化。
- 移动端、云同步。
- 图表库；趋势图继续用 CSS/SVG 手写。

## 三、领域模型（data.json v4）

```ts
HabitData {
  version: 4;
  habits: Habit[];          // 所有习惯定义（含内置模板生成的习惯）
  logs: HabitLog[];         // 每个习惯每天最多一条
  quickLogs: QuickLog[];    // 只记当天的自由记录
  groups: HabitGroup[];     // 分组（含排序）
  settings: {              // 全局设置
    dayStartHour: number;   // 默认 4，避免熬夜打卡算到第二天
    allowSkip: boolean;     // 是否允许跳过
  };
}

Habit {
  id; name; icon; color; groupId: string | null;
  schedule:
    | { type: 'daily' }
    | { type: 'weekdays'; days: number[] }
    | { type: 'timesPerWeek'; times: number }
    | { type: 'everyNDays'; n: number; anchor: string };
  goal:
    | { type: 'check' }
    | { type: 'atLeast'; target: number; unit: string }
    | { type: 'atMost'; limit: number; unit: string }
    | { type: 'duration'; minutes: number }
    | { type: 'free'; unit: string };
  noteEnabled: boolean;
  createdAt; archivedAt: string | null; sort: number;
}

HabitLog { habitId; date; value; note; skipped: boolean; updated }
QuickLog { id; date; name; value; unit; note; updated }
HabitGroup { id; name; sort }
```

计算口径：
- `due(date)`：达到 since、未归档、未被停用区间覆盖、符合频率。
- `completed(log)`：check → value≥1；atLeast → value≥target；atMost → value≤limit；duration → value≥minutes；free → value>0。
- 跳过：`skipped=true` 不算应完成、不算漏打卡、不打断连续天数。
- 连续天数：只统计应完成且完成的日子；跳过/停用/频率外日期自动跳过。
- 临时记录不进入完成率与连续天数。

迁移 v3 → v4：
1. 先写 `data.v3.backup.<时间>.json`。
2. 内置项 + customHabits → habits；旧 frequency/target 映射到新 schedule/goal；pauses → 停用区间（保留历史）。
3. records → logs；freeRecords → quickLogs。
4. 迁移失败则保留原文件并报错，不覆盖。

## 四、RPC 与模块拆分

宿主（每个文件 ≤400 行）：
- `habits-types.ts`：领域类型
- `habits-migrate.ts`：解析、v3→v4 迁移、严格校验
- `habits-store.ts`：加载/保存、写队列、CRUD、备份
- `habits-schedule.ts`：due/completed/streak/skip
- `habits-stats.ts`：今日视图、月报、年热力图
- `habits-export.ts`：JSON/CSV 导出、导入预览与合并
- `habits-plugin.ts`：RPC schema 与路由

RPC：
`habits.state`、`habits.month`、`habits.year`
`habits.habit.save` / `habits.habit.archive` / `habits.habit.reorder`
`habits.group.save` / `habits.group.delete`
`habits.log.save` / `habits.log.skip` / `habits.log.remove`
`habits.quick.save` / `habits.quick.remove` / `habits.quick.promote`（转成习惯）
`habits.export.json` / `habits.export.csv` / `habits.import.preview` / `habits.import.apply`

UI（拆组件，App 只做壳）：
- `TodayView`：进度环、分组筛选、待完成/已完成、快捷记录
- `HabitCard`：完成/数值/跳过/撤销/备注/历史
- `HabitEditorDialog`：名称、图标、颜色、分组、频率、目标、备注
- `ManageView`：习惯列表、分组、模板库、排序
- `ReviewView`：月历 + 单习惯详情 + 年度热力图
- `DataView`：导出/导入/备份
- `useHabitsState`：统一加载与刷新

## 五、交互原则（“完美”的可验收定义）

- 日常打卡：完成型习惯 ≤2 次点击；数值型可键盘输入后回车保存。
- 快捷记录：打开打卡页 → 输入名称/数量 → 回车，目标 ≤5 秒。
- 误操作：所有打卡、跳过、删除都有即时撤销（至少本次会话）。
- 键盘：`J/K` 移动、`Space` 完成、`S` 跳过、`Enter` 编辑数值。
- 空状态：没有习惯时引导「从模板添加」或「新建习惯」，不再要求改代码。
- 数据：导出→导入 round-trip 后，习惯、日志、快捷记录完全一致；重启/升级不丢数据。

## 六、开发批次与门禁

1. **批次 1（宿主地基）**：v4 类型、迁移、store、schedule、stats、export 单测与 v3 fixture；RPC 完成。门禁：`pnpm check`。
2. **批次 2（今日页）**：新壳、TodayView、HabitCard、快捷记录、撤销/跳过；E2E 覆盖日常打卡与自由记录。门禁：`pnpm build` + 打卡 E2E。
3. **批次 3（管理页）**：习惯编辑器、频率/目标/负向、分组、模板、排序；E2E 覆盖创建/编辑/归档。门禁：定向 E2E。
4. **批次 4（回顾与数据）**：月历/年热力图、完成率、导出/导入/备份 UI；E2E 覆盖导出 round-trip。门禁：定向 E2E。
5. **批次 5（收口）**：旧 v3 迁移 E2E、功能对照清单、全量 `pnpm gate`、发版前门禁。

每个批次结束都跑 `pnpm check`；跨批次不合并未完成的半成品到 main，必要时用独立 worktree/分支。

## 七、测试矩阵

- 迁移：v3 全量 fixture（内置、custom、free、pauses）→ v4 字段逐项断言；损坏文件拒绝覆盖。
- 频率：每天/指定星期/每周 N/隔 N 天 + 跨月边界。
- 目标：check/atLeast/atMost/duration/free 的 completed 与负向边界。
- 跳过/停用：不打断连续、不计漏打卡、月报完成率正确。
- 统计：今日/月/年与手算 fixture 对齐。
- 数据：JSON round-trip、CSV 行数/字段、导入合并冲突预览。
- E2E：创建习惯、指定星期、负向上限、日常打卡、跳过/撤销、快捷记录、月历、导出/导入、重启持久化。

## 八、风险与取舍

- **重写期间旧 UI 不可用**：按批次在独立分支做，完成一批合入一批；不把半成品发版。
- **迁移不可逆**：迁移前备份；迁移失败不写回；保留 v3 fixture。
- **“完美”没有终点**：以第五节的验收标准和测试矩阵为准，不无限加功能。
- **提醒未做**：数据模型预留 `reminder` 字段位置，但本期不实现，避免范围膨胀。

## 九、已拍板

1. 按本方案分 5 批重构。
2. 不预置固定内置习惯：提供模板库，一键添加后完全可编辑、删除、改频率；迁移时把旧内置项转成普通习惯。
