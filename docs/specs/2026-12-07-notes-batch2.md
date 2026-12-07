# 笔记第二批：搜索语法 / 未链接提及 / 历史快照

- 日期：2026-12-07
- 分级：L2（`apps/desktop-host` 笔记检索与历史、`apps/notes-ui`、bundle 白名单、E2E）
- 来源：`docs/research/2026-12-07-obsidian-notion-features.md`
- 目标：补齐检索与安全网能力，不引入数据库或协作

## 一、范围

1. **搜索语法**：一个查询框支持排除、短语、标签、标题、属性与正则。
2. **未链接提及**：正文提到标题但未用 `[[...]]` 链接的笔记，显示在反向链接下方。
3. **历史快照**：自动保存前状态快照、列表查看与一键恢复。

不做：增量全文索引、跨库搜索、历史差异对比（diff）、云备份。

## 二、搜索语法

新模块 `notes-search.ts`，把查询解析为谓词，`notes.search` 统一应用。

### 2.1 语法

| 语法 | 含义 |
|---|---|
| `词1 词2` | AND，标题/正文/标签包含（大小写不敏感） |
| `"精确短语"` | 短语包含 |
| `-词` / `-"短语"` | 排除 |
| `tag:标签` | 必须带该标签（可多次，AND） |
| `title:词` | 仅匹配标题（兼容写法 `path:` 等价于 `title:`，因为笔记平铺存储） |
| `[键:值]` | 属性键存在且值包含；`[键]` 表示键存在 |
| `/正则/` | JavaScript 正则，匹配标题或正文；长度上限 200 |

- 未知前缀按普通词处理（例如 `foo:bar` 是普通文本）。
- 正则编译失败时返回空结果并在结果中附带错误？简化：视为字面词，避免整个查询报错。
- 与现有 UI 的标签下拉、属性下拉可叠加：下拉条件先过滤，再应用查询语法。

### 2.2 接口

`notes.search` 入参不变（`query` 内嵌语法）；结果保持 `NoteSummary[]`。

## 三、未链接提及

- `notes.links` 返回值增加 `mentions: NoteSummary[]`。
- 规则：其他笔记正文包含目标标题文本（大小写不敏感、整词不要求），跳过代码块与行内代码；排除已通过 `[[标题]]` 建立的反向链接；最多 20 条；按更新时间倒序。
- 短标题（≤1 字符）不计算提及，避免噪音。

## 四、历史快照

### 4.1 存储

- 目录：`data/notes-store/history/<noteId>/<epochMs>.md`，内容为完整笔记文件文本（含 frontmatter）。
- 对齐 Obsidian File recovery 默认值：最多每 **5 分钟**快照一次，保留 **7 天**；另加单笔记最多 **200 份**上限，超出删最旧。
- 恢复时整份文件恢复（标题/标签/属性/正文），与 Obsidian 一致；恢复前强制为当前内容补一份快照。
- 环境变量 `WORKBENCH_HISTORY_INTERVAL_MS`、`WORKBENCH_HISTORY_RETENTION_MS` 可覆盖间隔与保留时长（间隔 0 = 每次保存都快照），供 E2E 使用。
- 删除笔记时保留历史目录（不做清理，个人量级可接受；后续可加清理）。

### 4.2 接口

```ts
notes.history { action: 'list', id } -> { snapshots: Array<{ id: string; savedAt: string; size: number }> }
notes.history { action: 'restore', id, snapshot } -> { note: Note }
```

- `restore` 前强制为当前内容补一份快照，再以快照内容覆盖标题/标签/属性/正文。
- 快照 id 使用 epoch 毫秒字符串；路径校验复用 `resolveWithin` 与笔记 uuid 校验。

### 4.3 UI

- 笔记工具条新增「历史」按钮（`notes-history`）。
- 弹窗列出时间与大小，选中条目显示前 800 字符预览；「恢复」需二次确认。
- 恢复成功后刷新编辑器、列表、待办与链接。

## 五、文件与规模

| 文件 | 变化 |
|---|---|
| `apps/desktop-host/src/notes-search.ts`（新） | 查询解析与谓词 |
| `apps/desktop-host/src/notes-history.ts`（新） | 快照写/列/恢复 |
| `apps/desktop-host/src/notes-store.ts` | search 接入解析器；links 增加 mentions；保存后触发快照 |
| `apps/desktop-host/src/notes-plugin.ts` | 注册 `notes.history` |
| `apps/desktop-host/src/index.ts` | 路由 `notes.history` |
| `bundles/notes/workbench.patch.yml` | 白名单加 `notes.history` |
| `apps/notes-ui/src/HistoryModal.tsx`（新） | 历史列表/预览/恢复 |
| `apps/notes-ui/src/NoteLinks.tsx` | 未链接提及区块 |
| `apps/notes-ui/src/NotesToolbar.tsx` / `App.tsx` | 历史按钮与接线 |
| `apps/notes-ui/src/types.ts` | mentions、快照类型 |

## 六、测试 seam

| seam | 能抓到 | 漏掉 |
|---|---|---|
| `tests/host/notes-search.test.ts` | 语法解析（短语/排除/tag/title/属性/正则）与组合 | UI 输入体验 |
| `tests/host/notes-history.test.ts` | 间隔策略、20 份保留、恢复内容与路径校验 | 真实时间流逝 |
| 扩展 `tests/host/notes-store.test.ts` | links.mentions 排除代码块/已链接 | UI 展示 |
| `tests/e2e/notes-search-history.spec.ts` | 语法筛选结果、未链接提及、历史恢复（env 间隔 0） | 极端并发 |

提交前只跑这一个 E2E；发版前全量。

## 七、风险

- 正则可写得很慢：限制长度，个人本地数据可接受；后续可加超时保护。
- 快照与自动保存频率耦合：默认 60 秒避免磁盘膨胀；恢复前强制补快照，防止恢复动作丢失。
- 未链接提及是 O(n²) 文本扫描，个人量级可接受。

## 八、已确认

1. 快照对齐 Obsidian：5 分钟 / 保留 7 天 / 每笔记最多 200 份。
2. 平铺存储下 `path:` 作为 `title:` 别名。
3. 恢复整份文件（标题、标签、属性、正文）。
