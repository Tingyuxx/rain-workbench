# 笔记第三批（补完）：看板内联编辑与拖拽换列

- 日期：2026-12-07
- 分级：L2（仅 `apps/notes-ui`）
- 目标：补齐看板的属性编辑与拖动分组，不引入新宿主接口（复用 `notes.setProperty`）

## 一、范围

1. **看板卡片编辑分组属性**：卡片显示当前分组值（或「未设置」），点击变输入框，Enter/失焦保存、Esc 取消、清空即删除属性。
2. **拖拽换列**：拖动卡片到目标列，保存为对应列的值；拖到「未设置」列等于删除该属性。
3. **错误反馈**：保存失败保留输入并在看板顶部提示；保存中禁止编辑与拖拽。

不做：多属性拖拽、跨视图拖拽、排序手动调整、Canvas。

## 二、交互与实现

- 卡片从 `<button>` 改为可拖拽的 `<div role="button">`，避免嵌套按钮；点击卡片仍打开笔记。
- 分组值控件：
  - 显示按钮 `notes-board-value-<noteId>`，点击阻止冒泡并进入编辑。
  - 输入框 `notes-board-input-<noteId>`，Enter/失焦提交，Esc 取消，maxLength 1000。
  - 空值提交 = 删除分组属性。
- 拖拽：
  - 卡片 `draggable`，dragstart 写入 noteId；dragend 清理。
  - 列 `dragover` 阻止默认并高亮；`drop` 取 noteId，调用 `notes.setProperty` 写入该列值。
  - 拖到「未设置」列写入空值（删除属性）。
- 保存复用 `App.updateNoteProperty`（已含 flush、busy、错误返回、列表刷新）。
- 保存成功后列表刷新 → 卡片自动移动到新列。

## 三、文件

| 文件 | 变化 |
|---|---|
| `apps/notes-ui/src/NotesBoard.tsx` | 卡片结构、内联编辑、拖拽、错误提示 |
| `apps/notes-ui/src/DatabaseView.tsx` | 传递 busy/onEditProperty 给看板 |
| `apps/notes-ui/src/App.tsx` | 接线（复用现有 handler） |
| `apps/notes-ui/src/styles-views.css` | 卡片拖拽/编辑态样式 |
| `tests/e2e/notes-database.spec.ts` | 补看板内联编辑与拖拽断言 |

## 四、测试

- E2E：
  1. 看板卡片点击分组值 → 改成另一列的值 → 卡片移动、文件写入。
  2. 拖拽卡片到另一列 → 文件写入、卡片移动。
  3. 拖到「未设置」列 → 文件中该属性被删除。
- 提交前只跑 `notes-database.spec.ts`；发版前全量。

## 五、风险

- HTML5 拖拽在 Electron 的稳定性：用 Playwright `dragTo` 验证；不通过则降级为「移动到…」下拉选择（仍保留内联编辑）。
- 点击与拖拽冲突：拖拽期间不触发卡片打开；值控件阻止冒泡。
- 保存失败/并发：沿用 busy 全局锁与错误回显。

## 六、确认

1. 本批同时做内联编辑 + 拖拽换列。
2. 拖到「未设置」= 删除分组属性。
