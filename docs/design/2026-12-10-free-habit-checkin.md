# 自由打卡（临时项 + 常用项）方案（2026-12-10）

## 目标

打卡不再局限于代码内置项：用户可以当天自由记录「名称 + 数量 + 单位 + 备注」，
也可以勾选存为常用项，之后每天出现在打卡列表。

## 数据模型（data.json v3）

```ts
HabitData {
  version: 3;
  records: HabitRecord[];        // 内置/常用项的每日记录（保持原样）
  freeRecords: FreeRecord[];     // 只记当天的临时项
  customHabits: CustomHabit[];   // 用户保存的常用项定义
}

FreeRecord { id, date, name, value, unit, note, updated }
CustomHabit { id, name, unit, since, pauses: { from, to|null }[], sort, created }
```

- v2 文件自动升级：缺少的新数组按空处理，不改动旧记录。
- 常用项复用 `HabitPreset` 的新目标类型 `{ type: 'free'; unit }`，完成条件为当天数值 > 0。
- `pauses` 记录停用区间：`from` 起不算应打卡，`to` 为恢复日（不含）；停用期间的历史不产生漏打卡，恢复后从恢复日继续算。
- 临时项不参与完成率/连续天数，只在「自由打卡」列表与月报「自由记录」中展示。

## 交互

- 今日页新增「自由打卡」区：当天记录列表（编辑/删除）+ 快速表单。
- 表单勾选「存为常用项」时：同名的活动常用项直接复用，否则新建；随后写入当天记录并出现在打卡网格。
- 常用项在打卡网格中显示为普通卡片，点「记录」打开数值弹窗；可在自由打卡区停用/恢复。
- 月报新增「自由记录」列表；常用项照常进入现有月报统计。

## 接口（bundle 白名单同步）

- `habits.state` 增加 `freeRecords`（当天）与 `customHabits`
- `habits.quickAdd`：临时记录或「常用项 + 当天记录」一次写入
- `habits.free.save` / `habits.free.delete`：编辑/删除临时记录
- `habits.custom.archive`：停用/恢复常用项
- `habits.month` 增加当月 `freeRecords`

## 不做

- 不做训练专用字段（组数×次数、强度）；统一为可自由填写的数量与单位。
- 不改内置打卡项的代码维护方式与既有月报口径。
- 不做跨设备同步/导入导出。

## 测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| 存储 v2→v3 迁移与 free/custom 增删改 | 旧数据丢失、写入串行、非法日期/数值 | 极端并发写 |
| 常用项归档后的 due/月报 | 归档后仍催打卡、历史被清空 | 跨月边界 |
| E2E 临时项增改删、存为常用、记录数值、月报 | UI 表单与 RPC 未闭环 | 手工极端输入 |
| 现有 habits E2E | 内置项/补卡/月报回归 | 无 |
