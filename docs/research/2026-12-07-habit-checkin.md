# 打卡 / 习惯追踪项目调研

- 日期：2026-12-07
- 档位：standard
- 说明：GitHub 仓库页面与 raw README 多次 502（网络/代理），本项目列表来自 GitHub Search API，功能共性部分结合项目描述与常见习惯追踪模型，已在文中标注推断。

## 一、代表项目（GitHub Search API，按星数）

| 项目 | 星数 | 语言 | 定位 |
|---|---:|---|---|
| [HabitRPG/habitica](https://github.com/HabitRPG/habitica) | 14,356 | JS | 游戏化习惯/每日任务/待办 |
| [iSoron/uhabits](https://github.com/iSoron/uhabits) | 10,496 | Kotlin | Loop Habit Tracker，移动端长期习惯 |
| [oppiliappan/dijo](https://github.com/oppiliappan/dijo) | 2,921 | Rust | 可脚本化、终端界面的习惯追踪 |
| [daya0576/beaverhabits](https://github.com/daya0576/beaverhabits) | 1,870 | Python | 自托管习惯追踪，不强调目标 |
| [FriesI23/mhabit](https://github.com/FriesI23/mhabit) | 1,740 | Dart | 智能评分、本地优先 |
| [xpavle00/Habo](https://github.com/xpavle00/Habo) | 1,587 | Dart | 隐私优先、端到端加密同步 |
| [InlitX/streak](https://github.com/InlitX/streak) | 1,340 | Dart | 极简、离线、连续天数 |
| [shub39/Grit](https://github.com/shub39/Grit) | 1,252 | Kotlin | 待办 + 习惯追踪 |

## 二、共性功能（项目描述 + 常见模型，部分为推断）

1. **习惯定义**：名称、图标/颜色、频率（每天 / 每周 N 次 / 指定星期）。
2. **打卡记录**：一键打卡、撤销；多数支持补卡与备注。
3. **连续统计**：连续天数（streak）、完成率、总次数。
4. **可视化**：日历 / 月历热力图、趋势图。
5. **管理**：归档、暂停、排序。
6. **提醒**：本地通知（移动端为主）。
7. **数据**：本地或自托管、离线优先、导入导出。

## 三、对本项目的取舍

- **定位**：个人离线工作台，做「习惯打卡」而不是游戏化 RPG（Habitica 的奖励/组队不纳入）。
- **入口**：侧边栏新增「打卡」独立页；工作台首页今日概览增加「今日打卡」卡片（与已有概览一致的交互）。
- **数据模型**：JSON 单文件（复用 JsonStore），习惯 + 每日记录；支持每日 / 每周次数 / 指定星期三种频率。
- **视图**：今日打卡清单 + 月历热力图 + 连续天数/完成率；支持补卡与备注。
- **提醒**：首批不做系统通知，避免后台常驻与权限问题；后续按需加。
- **导出**：随 profile 备份即可，不单独做导入导出。

## 四、未查清缺口

- 各项目 README 细节未能读取（502），频率模型、补卡交互、图表实现均未逐项目核实；以上共性以项目定位与常见习惯追踪产品为依据，属于工程取舍而非一手对照。
