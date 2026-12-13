# 备份 · 仪表盘概览页（方案）

- 日期：2026-12-13
- 分级：L3（跨 web 壳、备份数据模型、新依赖）
- 状态：待用户确认

## 一、目标

新增侧边栏「备份」独立页面，用图表展示备份健康状况与趋势：

1. 体积趋势（逻辑大小 / 硬链接节省）。
2. 成功 / 失败次数与最近失败原因。
3. 校验与恢复演练历史。
4. 增长与空间预测（剩余空间、按当前增长预计写满时间）。

时间范围：**全部历史**（从持久化起累计）。

已确认取舍：指标全选、全部历史、引入图表库、独立概览页。

## 二、不做什么

- 不改现有备份/恢复/校验/演练行为，只做记录与展示。
- 不做实时推送式刷新（页面打开/备份状态变化时重新取数即可）。
- 不做自定义时间筛选、PDF 导出。
- 不引入除 `recharts` 外的图表依赖。

## 三、数据缺口与补齐

现状：

- 备份列表：全部现存备份（含 `createdAt/totalBytes/linkedBytes/kind`），已够体积趋势。
- 运行记录：`data/backup/runs.json` 只保留最近 20 条，失败只在其中。
- 校验 / 演练：`status.json` 只存最后一次；无历史。

新增持久化文件 `data/backup/history.json`（`data/backup` 已在备份排除表）：

```ts
interface BackupHistoryFile {
  totals: { success: number; failure: number; cancelled: number };
  /** 本地日期 YYYY-MM-DD，最多保留 730 天 */
  days: Array<{
    date: string;
    success: number;
    failure: number;
    bytes: number;        // 当天成功备份的逻辑大小合计
    linkedBytes: number;  // 当天硬链接节省合计
  }>;
  verifies: Array<{ at: string; ok: boolean; error?: string }>; // 最近 50
  drills: Array<{ at: string; ok: boolean; error?: string; files: number; bytes: number }>; // 最近 50
}
```

- `backup-job` 写 run 时同步更新 `totals` 与 `days`（成功/失败/取消）。
- `service.verify` / `runDrill` 追加 `verifies` / `drills`。
- 首次加载若 `history.json` 不存在：从现存 `backups` 回填 `days`（成功字节与次数）和 `totals.success`，从最近 `runs` 回填失败次数；历史更早的失败无法追溯，页面注明“从本次升级开始累计”。

## 四、仪表盘数据接口

主进程新增只读计算（按需取数，不塞进 `BackupView`）：

```ts
interface BackupDashboardDay { date: string; success: number; failure: number; bytes: number; linkedBytes: number; }
interface BackupDashboardData {
  totals: { success: number; failure: number; cancelled: number };
  days: BackupDashboardDay[];
  verifies: Array<{ at: string; ok: boolean; error?: string }>;
  drills: Array<{ at: string; ok: boolean; error?: string; files: number; bytes: number }>;
  storage: BackupStorageStats;       // 复用现有：份数/逻辑大小/节省/隔离区
  targetDir: string;
  freeBytes: number | null;          // fs.statfs(targetDir)
  growth: { perDayBytes: number; daysUntilFull: number | null; sampleDays: number };
}
```

- 新增 IPC `workbench:backup:dashboard`（只读，无参数）。
- `growth`：取最近最多 14 天中 `bytes>0` 的日桶，计算日均增长；`daysUntilFull = freeBytes/perDay`（perDay>0 时）。
- 纯计算放 `packages/shared/src/backup/dashboard.ts`：`buildDashboard(...)`、`computeGrowth(...)`，便于单测。

## 五、页面与图表

- `Sidebar.tsx`：在「财务」与「设置」之间加内置「备份」入口（图标用现有图标库）。
- `types.ts` 的 `Tab` 增加 `'backup'`；`App.tsx` 增加条件渲染。
- 新增 `apps/web/src/pages/BackupOverviewPage.tsx`：
  1. 顶部概览：累计成功 / 失败 / 最近成功时间 / 剩余空间。
  2. 体积趋势：`AreaChart`（逻辑大小）+ 同图或第二轴显示硬链接节省。
  3. 成功 / 失败：按日 `BarChart`（堆叠）。
  4. 校验与演练：最近 50 条列表（状态、时间、文件数/大小、错误）。
  5. 增长预测：一句「按最近 N 天日均 X，预计约 Y 天后写满（剩余 Z）」；无免费空间数据时只显示增长。
- 图表库：`recharts ^3.11.3`（React 19 兼容）；仅渲染进程使用，随 Vite 打包；CSP 允许 SVG。
- 页面订阅现有 `backup.onState`，备份状态变化后重新拉取 dashboard。

## 六、测试 seam

- **`tests/shared/backup-dashboard.test.ts`（新增）**：增长计算（正常/零增长/不足样本/无剩余空间）、日桶聚合、空数据。
- **`tests/main/backup-history.test.ts`（新增）**：appendRun 更新 totals/days（成功/失败/取消）、日期桶合并、days 上限裁剪、verifies/drills 上限、首次从 backups/runs 回填。
- **`tests/main/backup-dashboard.test.ts`（新增）**：dashboard 组装（注入 freeBytes/now），包含备份总量与校验/演练历史。
- **E2E `backup-dashboard.spec.ts`（新增）**：创建一份备份后进入「备份」页，断言概览卡与趋势图容器出现，成功计数 ≥1。

## 七、风险与对策

| 风险 | 对策 |
|---|---|
| 旧数据无法追溯历史失败 | 首次回填现存备份与最近 runs，页面注明累计起点 |
| 时钟/时区导致日桶错位 | 用本地日期 `YYYY-MM-DD` 归桶，与现有 `localTodayKey` 一致 |
| recharts 体积 | 仅渲染进程、按需打包；桌面应用可接受 |
| 备份目录在别的盘/不可读 | `statfs` 失败时 `freeBytes=null`，只展示增长 |
| `history.json` 损坏 | 解析失败回退为空历史并重建，不阻塞备份 |
| backup-service 已临界 400 行 | dashboard 逻辑放独立模块与 shared，不塞进 service |

## 八、验证命令

```sh
pnpm check
pnpm build && node node_modules/@playwright/test/cli.js test backup-dashboard backup
```

发版前 `pnpm gate`。

## 八点五、审查加固（已实现）

- **seed 去重**：`loadOrSeed` 的存在性判断与回填都在串行链内完成；已有非空历史时不再回填，避免并发（StrictMode 双 effect）或备份完成交错导致重复累计。
- **损坏重建**：`history.json` 存在但损坏时回退空历史并按备份/runs 重建。
- **增长窗口**：排除未来日期，避免时钟异常把预测拉偏。
- **页面**：错误态不再与“读取中”叠加；补充“历史从本次升级开始累计”的说明。
- **依赖**：recharts 懒加载分包；`THIRD_PARTY_NOTICES.md` 补充 recharts。
- **测试**：补主进程 dashboard 单测（含并发 seed 只计一次、损坏重建）与 E2E 图表实际渲染断言。

## 九、实施顺序

1. shared：history/dashboard 类型与纯计算 + 单测。
2. main：history store、appendRun/verify/drill 记录、dashboard IPC + preload/env + 单测。
3. web：安装 recharts、侧边栏与 Tab、`BackupOverviewPage` 图表。
4. E2E 与门禁。
