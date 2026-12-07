# 笔记第一批：自定义属性 / 模板与日记 / 任务清单

- 日期：2026-12-07
- 分级：L2（涉及 `apps/desktop-host` 笔记存储、`apps/notes-ui`、bundle 白名单、E2E）
- 来源：`docs/research/2026-12-07-obsidian-notion-features.md`
- 目标：补齐个人写作与整理最常用的三块 Obsidian 式能力，不改变笔记的本地 Markdown 形态

## 一、范围

1. **自定义属性**：在笔记 frontmatter 里编辑任意键值（字符串），侧边栏可按属性筛选。
2. **模板与日记**：管理 Markdown 模板；新建笔记可选模板；一键创建/打开当天日记。
3. **任务清单**：识别 `- [ ]` / `- [x]`，编辑器内可勾选，侧边栏聚合所有未完成任务并可切换。

不做：模板变量脚本、属性类型系统（数字/日期/关系）、数据库视图、看板、提醒、任务截止日期。

## 二、数据模型

### 2.1 属性

- `Note` / `NoteSummary` 增加 `properties: Record<string, string>`。
- 只收录 frontmatter 中的字符串/数字/布尔标量；数组、对象等复杂值原样保留在文件里但不进入编辑器。
- 保留键 `title`、`tags`、`created`、`updated` 不允许作为自定义属性。
- 键规则：`1–40` 字符，允许中英文、数字、`_`、`-`；值上限 1000 字符；最多 50 个自定义属性。
- 保存语义：UI 提交当前编辑的全部自定义属性；被删除的键从 frontmatter 移除；未识别的复杂键保持不变。

### 2.2 模板

- 存放：`data/notes-store/templates/<uuid>.json`，内容 `{ id, name, body, created, updated }`。
- 限制：最多 50 个模板，名称 ≤ 60 字符，正文 ≤ 100KB。
- 路径与 uuid 校验复用现有 `resolveWithin` / `isNoteId` 风格。

### 2.3 任务

- 识别 Markdown 行：`- [ ] 文本`、`- [x] 文本`（允许前导空格与 `*`/`+` 列表符）。
- 跳过代码块与行内代码中的示例。
- 任务索引 = 该笔记正文中第 n 个任务（按出现顺序，从 0 开始）。

## 三、宿主接口（notes-store）

新增/扩展注册：

- `notes.save` 入参增加 `properties?: Record<string, string>`（可选，省略时保持原行为）。
- `notes.search` 入参增加 `propertyKey?: string`、`propertyValue?: string`（值按包含匹配，大小写不敏感）。
- `notes.templates`
  ```ts
  { action: 'list' } -> { templates: Template[] }        // 不含 body 也可，UI 需要 body 时再取
  { action: 'save', id?, name, body } -> { template }
  { action: 'delete', id } -> { ok: true }
  ```
- `notes.tasks`
  ```ts
  { action: 'list' } -> { tasks: Array<{ noteId, noteTitle, index, text, done }> }
  { action: 'toggle', noteId, index } -> { done: boolean }
  ```

实现拆分（保持单文件 < 400 行）：

- 新建 `notes-properties.ts`：属性校验、标量提取、合并序列化。
- 新建 `notes-templates.ts`：模板 CRUD 与磁盘读写。
- 新建 `notes-tasks.ts`：任务解析、跨笔记聚合、按索引切换。
- `notes-store.ts` 仅接线与 schema。

## 四、前端（notes-ui）

- `PropertiesPanel.tsx`：笔记工具条下方可折叠「属性」区；键值行编辑、添加、删除。
  - 侧边栏筛选：属性键下拉 + 值输入，传给 `notes.search`。
- `TemplateManager.tsx`：模板列表 + 名称/正文编辑 + 删除；从「新建笔记」下拉选择模板创建。
  - 占位符：`{{date}}`、`{{time}}`、`{{title}}` 在创建时替换。
- `TasksPanel.tsx`：侧边栏可折叠「待办」；跨笔记未完成任务，勾选调用 `notes.tasks toggle`，点击标题打开笔记；展开状态存 localStorage。
- `NoteEditor.tsx`：确认 Milkdown Crepe 的任务列表能力；若其 checkbox 不回写 Markdown，则关闭默认交互，仅由任务面板切换（在方案实现时验证后二选一）。
- 日记按钮：`今天`，标题 `YYYY-MM-DD`；存在则打开，不存在则用名为「日记」的模板创建（无模板则空白）。不自动加标签。

## 五、文件与规模

| 文件 | 变化 |
|---|---|
| `apps/desktop-host/src/notes-properties.ts`（新） | 属性校验/提取/合并 |
| `apps/desktop-host/src/notes-templates.ts`（新） | 模板 CRUD |
| `apps/desktop-host/src/notes-tasks.ts`（新） | 任务解析/聚合/切换 |
| `apps/desktop-host/src/notes-store.ts` | schema 与注册接线（保持 < 400 行） |
| `apps/desktop-host/src/index.ts` | 路由增加 `notes.templates`、`notes.tasks` |
| `bundles/notes/workbench.patch.yml` | `notes-ui` 方法白名单增加两项 |
| `apps/notes-ui/src/PropertiesPanel.tsx`（新） | 属性编辑与筛选 |
| `apps/notes-ui/src/TemplateManager.tsx`（新） | 模板管理 |
| `apps/notes-ui/src/TasksPanel.tsx`（新） | 待办聚合 |
| `apps/notes-ui/src/App.tsx` | 接线；若超 400 行再拆 |
| `apps/notes-ui/src/types.ts` | 属性、模板、任务类型 |

## 六、测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| `tests/host/notes-properties.test.ts` | 属性保存/删除/复杂键保留、搜索筛选 | UI 编辑 |
| `tests/host/notes-templates.test.ts` | 模板 CRUD、限额、路径校验 | 模板选择交互 |
| `tests/host/notes-tasks.test.ts` | 解析、跳过代码块、按索引切换、跨笔记聚合 | 编辑器勾选 |
| `tests/e2e/notes-features.spec.ts` | 属性编辑与重启持久化、模板建笔记、日记、任务勾选后 Markdown 变化 | 大数据量与并发 |

按新约定：提交前只跑最相关的 1 个 E2E（本批为 `notes-features.spec.ts`）；发版前跑全量。

## 七、风险

- frontmatter 复杂值（数组/对象）不能被属性编辑误删：保存时以文件现有 meta 为底，仅替换标量键。
- 任务索引在编辑过程中可能漂移：切换前重新读取笔记；文件被外部修改时以最新内容为准。
- 模板正文较大时走 JSON 原子写；避免把模板当笔记扫描。
- 日记标题可能与他人笔记重名：按标题精确匹配，多个同名时优先已有笔记并提示不新建。

## 八、待确认

1. 日记是否自动打 `日记` 标签（默认：否）。
2. 属性值是否只支持字符串（默认：是，数字/布尔读成字符串）。
3. 模板占位符只做 `{{date}}` / `{{time}}` / `{{title}}`（默认：是）。
