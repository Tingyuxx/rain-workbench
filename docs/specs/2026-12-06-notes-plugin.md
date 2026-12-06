# 笔记插件首版方案

- 日期：2026-12-06
- 状态：待确认后实现
- 背景调研：`docs/research/2026-12-06-note-app-landscape.md`
- 已确认的产品选择：**所见即所得编辑**、**标签 + 搜索**、**首版不做双链/反向链接**

## 目标

做一个每天能用的本地笔记功能，同时验证工作台的「宿主存储插件 + UI 插件」组合：

- 笔记保存在本地，可备份、可用其他编辑器打开。
- 写作体验接近 Notion/Bear 的所见即所得，而不是纯 Markdown 源码。
- 首版聚焦：新建、编辑、自动保存、标签、搜索、删除。
- 不做：双链/反向链接、图谱、数据库、块引用、多端同步、账号、协作。

## 产品形态

一个 `notes` bundle，包含两个插件：

- `notes-store`（宿主插件）：本地文件读写、列表、搜索、删除、路径校验。
- `notes-ui`（UI 插件）：笔记列表、标题/标签、WYSIWYG 编辑器、搜索与筛选。

UI 插件在现有插件页的全高 iframe 中运行，通过 postMessage → 宿主 RPC 调用 `notes.*` 方法。

## 数据与存储

### 目录

```text
<userData>/profile/data/notes-store/notes/
  <note-id>.md
```

- `<userData>` 由主进程传入；宿主加载插件时提供独立的 `dataDir`（位于 profile 目录内，随 profile 一起备份/清理）。
- 每篇笔记一个 Markdown 文件，文件名使用 UUID，避免中文路径问题。
- 笔记目录可以直接备份或复制到其他电脑。

### 文件格式

使用 YAML frontmatter + Markdown 正文：

```md
---
title: 今天要做的事
tags:
  - 工作
  - 待办
created: 2026-12-06T10:00:00+08:00
updated: 2026-12-06T10:20:00+08:00
---

正文...
```

- UI 只编辑正文；frontmatter 由宿主读写，避免编辑器把元数据当正文显示。
- 写入采用「临时文件 + 原子替换」，避免崩溃/断电写坏笔记。
- 如果 frontmatter 缺失或损坏，回退为「标题取第一个一级标题，标签为空」，不让整篇笔记打不开。

### 宿主 RPC

```text
notes.info    -> { dataDir }
notes.list    -> { notes: NoteSummary[] }
notes.read    { id } -> Note
notes.create  { title? } -> Note
notes.save    { id, title, tags, body } -> Note
notes.delete  { id } -> { ok: true }
notes.search  { query?, tag? } -> { notes: NoteSummary[] }
```

- `NoteSummary`：`id / title / tags / created / updated / excerpt`。
- 所有 `id` 必须是 UUID，路径限制在笔记目录内；拒绝 `..`、绝对路径和非法字符。
- 首版搜索直接扫描标题、标签和正文；笔记数量变大后再考虑索引。

## 编辑器与 UI

### WYSIWYG 编辑器

- 选用 **Milkdown Crepe**（`@milkdown/crepe`）：
  - Markdown 优先，`getMarkdown()` 返回 Markdown，正好写入 `.md` 文件。
  - 自带块编辑、斜杠菜单、工具栏、列表、表格、代码块等，接近 Notion 的写作体验。
  - 可通过 `features` 关闭首版不需要的功能。
- 首版启用：`BlockEdit`、`Toolbar`、`ListItem`、`LinkTooltip`、`Table`、`CodeMirror`、`Placeholder`。
- 首版关闭：`ImageBlock`、`Latex`、`AI`、`TopBar`（避免附件/上传/模型等额外依赖）。
- 切换笔记时销毁并重建编辑器（Crepe 文档没有暴露 `setMarkdown`），用 `key={note.id}` 控制。

### 布局

```text
┌────────────────┬─────────────────────────────────────────────┐
│ 笔记列表 280px  │ 标题输入框    标签 chips        保存状态      │
│ 搜索            ├─────────────────────────────────────────────┤
│ 标签筛选        │                                             │
│ 笔记条目        │ WYSIWYG 编辑器（Crepe）                     │
│ + 新建          │                                             │
└────────────────┴─────────────────────────────────────────────┘
```

- 左侧列表显示标题、标签、更新时间、摘要。
- 顶部工具栏：标题输入、标签添加/移除、保存状态（保存中/已保存/失败）。
- 编辑器占满剩余高度，不出现双层滚动条。
- 视觉沿用工作台 Fluent 浅色 token；插件 iframe 内复制同一套 CSS 变量。
- 空状态：没有笔记时显示「新建第一篇笔记」。

### 自动保存

- 编辑器 `markdownUpdated`、标题输入、标签变化后，600ms 防抖保存。
- 保存中显示「保存中…」，成功后显示「已保存」，失败显示错误并保留内容。
- 切换笔记前先 flush 当前保存。

## 技术落地

### 文件

- `apps/desktop-host/src/notes-store.ts`：宿主笔记插件。
- `apps/desktop-host/src/index.ts`：注册插件、路由 `notes.*`、给宿主插件传 `dataDir`。
- `apps/notes-ui/`：独立 Vite + React 应用，构建到 `apps/desktop/resources/plugins/notes/`。
- `bundles/notes/package.json`、`bundles/notes/workbench.patch.yml`：功能包声明。
- `tests/host/notes-store.test.ts`：存储层单测。
- `tests/e2e/notes.spec.ts`：创建/编辑/搜索/重启持久化。

### 构建

- 根脚本增加 `build:notes-ui`，`build` 与 `dev` 先构建笔记 UI。
- `@milkdown/crepe` 放在 devDependencies（构建期打包进插件静态资源，不进 Electron node_modules）。
- `apps/notes-ui` 的 Vite `base: './'`，保证自定义协议下资源路径正确。
- 插件 iframe 继续使用 `sandbox="allow-scripts allow-same-origin"`；如剪贴板受限，再评估是否需要额外权限。

### 验证

- **单测**：创建/读取/保存/删除；frontmatter 往返；标签/搜索；非法 id/路径；原子写入。
- **E2E**：打开笔记插件 → 新建 → 输入标题/正文 → 自动保存 → 搜索 → 标签筛选 → 重启应用后笔记仍在。
- **打包**：`pnpm package:win` 后，笔记 UI 静态资源进入安装包；干净目录启动可打开笔记并读写。
- **门禁**：typecheck / lint / 单测 / E2E / 构建。

## 里程碑

- **N1 存储闭环**：notes-store + 列表/新建/编辑/保存 + 重启读取。
- **N2 写作体验**：Crepe 编辑器、标题/标签、自动保存、搜索与标签筛选。
- **N3 后续增强**：反向链接、模板、图片/附件、导入导出、快捷键。

## N3 反向链接（已实现）

- 正文用 `[[笔记标题]]` 表示双链；编辑器内实时识别为可点击的 inline 节点，保存时仍输出原始 `[[标题]]`。
- 宿主新增 `notes.links { id }`：扫描全部笔记正文，返回 `outgoing`（链接到）与 `backlinks`（被谁引用）；`notes.resolve { title }` 按标题精确解析目标。
- UI 在编辑器下方展示反向链接/出链；点击已存在目标直接打开，目标不存在时自动新建，同名多篇则提示歧义、不自动新建。
- 匹配规则：标题忽略大小写与多余空白；重名标题视为歧义；代码块与行内代码里的 `[[...]]` 不算真实链接。
- 已知限制：改标题不会批量更新旧链接；暂不支持 `[[标题|别名]]` 与输入自动补全。

## 大纲面板（已实现）

- 工具栏「大纲」按钮控制右侧面板显隐，状态存 `localStorage`。
- 从正文 Markdown 的 `#`～`######` 标题生成目录；跳过代码块，清理行内 Markdown 后显示。
- 点击条目滚动到编辑器对应标题；没有标题时显示引导文案。

## 风险与取舍

- **Crepe 依赖 Vue**：插件 UI 会打包 Vue，体积增大，但只在本地 iframe 加载，可接受。
- **Crepe 没有公开 `setMarkdown`**：切换笔记时重建编辑器；对长笔记可能有轻微延迟，首版可接受。
- **iframe 剪贴板**：复制/粘贴可能受 sandbox 限制；E2E 和手动验收会覆盖，必要时调整 sandbox 或通过宿主处理。
- **Markdown 兼容性**：WYSIWYG 编辑器可能改写部分 Markdown 写法；以 Crepe 产出的 Markdown 为准，保证文件可读、可迁移。
- **首版不做双链**：笔记之间的关系留到 N3；先把日常记录跑顺。

## 验收标准

- 新建、编辑、删除、搜索、标签筛选全部可用。
- 关闭应用再打开，笔记内容和标签完整保留。
- 笔记文件是普通 Markdown，带可读 frontmatter。
- 打包后的安装版能正常打开笔记插件并读写。
- 不破坏现有插件、bundle、更新与设置功能。
