# 个人工作台功能缺口调研

- 日期：2026-12-07
- 档位：standard（4 个项目，GitHub 一手 README）
- 目的：对照现有功能，找出下一批值得开发的模块

## 一、调研对象

| 项目 | 定位 | README 明确能力 |
|---|---|---|
| [Flow-Launcher/Flow.Launcher](https://github.com/Flow-Launcher/Flow.Launcher) | Windows 启动器 | 应用/文件/文件内容/浏览器书签搜索、计算器、系统命令、PowerShell、预览面板、拼音搜索、插件生态 |
| [microsoft/PowerToys](https://github.com/microsoft/PowerToys) | Windows 效率工具集 | 30+ 工具，含 Command Palette、Advanced Paste、Text Extractor（OCR）、FancyZones、Run、Workspaces、Always on Top |
| [johannesjo/super-productivity](https://github.com/johannesjo/super-productivity) | 任务与时间追踪 | 自然语言日期、子任务/项目/标签、看板与 Eisenhower、时间追踪、番茄钟/专注模式、休息提醒、CalDAV 日历 |
| [karakeep-app/karakeep](https://github.com/karakeep-app/karakeep) | 书签 / 稍后读 | 链接/笔记/图片/PDF 保存、自动抓取、全文存档、自动标签、全文与语义搜索、浏览器扩展、导入 |

## 二、现有工作台对照

已有：工作台首页（运行状态）、笔记（编辑/双链/属性/看板/任务/搜索/历史）、图片与视频库、网址导航（分组/搜索/状态/图标库）、设置与更新。

对照后缺口集中在四类：

1. **全局入口缺失**：Flow Launcher / PowerToys Command Palette 的核心价值是「任意时刻一个快捷键唤起，搜一切」。当前工作台必须切到对应页面再搜索，没有跨模块入口，也没有全局快捷键。
2. **剪贴板与片段**：Advanced Paste / Clipboard+ 是 Windows 用户高频工具；当前没有剪贴板历史、常用文本片段。
3. **本地启动**：导航只能打开网址；PowerToys Run / Flow Launcher 都能启动本机程序、打开文件夹、执行命令。
4. **任务与专注**：现有任务清单依附于笔记，缺少独立的任务视图、时间追踪和番茄钟/休息提醒（Super Productivity 的核心）。

## 三、候选功能评估

| 候选 | 价值 | 成本 | 说明 |
|---|---|---|---|
| 全局命令面板（Ctrl+Space） | 高 | 中高 | 全局快捷键 + 无边框悬浮窗；跨笔记/导航/媒体搜索，可执行「打开页面、新建笔记、打开站点」等命令 |
| 剪贴板历史 | 高 | 中 | 主进程监听剪贴板，存文本/图片，快捷键唤出并回填；需考虑容量与隐私 |
| 本地应用启动器 | 中 | 低 | 导航加「本地程序/文件夹」类型，选择路径后用 `shell.openPath` 打开 |
| 工作台今日概览 | 中 | 低 | 首页聚合今日任务、最近笔记、常用站点、最近媒体；比现在只有运行状态更有用 |
| 番茄钟 / 专注计时 | 中 | 低 | 工作台首页卡片或独立小窗，休息提醒 |
| 稍后读 / 网页存档 | 中 | 高 | Karakeep 式全文存档与检索，抓取、存储、渲染链路都重，暂不建议 |
| 统一搜索页 | 中 | 中 | 若做命令面板可覆盖大部分需求 |
| OCR 截图取字 | 低中 | 中 | 依赖 Windows OCR 能力，与工作台主题关联弱 |

## 四、建议顺序

1. 全局命令面板（跨模块搜索 + 命令，最能体现「工作台」价值）
2. 剪贴板历史（高频刚需，独立插件）
3. 本地应用启动器 + 工作台今日概览（低成本补齐）
4. 番茄钟 / 深度任务功能（后续按需）

不建议近期做：稍后读网页存档、OCR、Docker/系统监控类 widgets——与个人离线工作台定位关联弱、维护成本高。
