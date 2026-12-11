# 应用更新体验优化（2026-12-11）

- 分级：L2（主进程更新服务 + 设置页 + 侧边栏/首页提示）
- 用户选择：完整体验
- 默认值：自动检查开启、自动下载关闭、稍后提醒 24 小时、跳过版本可取消

## 一、现状与问题

1. 每次启动 5 秒后自动检查；离线或更新源抖动时，错误会常驻为「更新检查失败」。
2. 无检查节流，手动检查也无冷却；长期运行不会再次检查。
3. 下载没有停滞/超时保护；卡住时只能等待。
4. 安装直接 `quitAndInstall`，没有二次确认，也没有防重复点击。
5. 只有版本号，没有更新说明、发布时间、安装包大小。
6. 进度只有百分比，没有已下载/总大小、速度与剩余时间。
7. 没有「自动下载」「稍后提醒」「跳过此版本」；偏好不跨重启保存。
8. 更新提示只有侧边栏小字，升级完成后也没有一次性反馈。
9. Release 工作流只跑 `pnpm check`（本方案暂不改发布链路，另行评估）。

## 二、目标与不做

### 目标

- 自动检查：默认开启，同一天最多一次（24 小时节流）；启动、窗口聚焦和定时器都遵守；手动检查不受限。
- 自动检查失败静默：状态回到 idle，只在设置页显示「自动检查失败，可手动重试」，不污染侧边栏。
- 自动下载：设置项，默认关闭；开启后检查到可用版本即自动下载。
- 稍后提醒：针对当前可用版本 24 小时内不再自动提示；手动检查仍可看到。
- 跳过此版本：隐藏该版本，直到出现更高版本；设置页可取消跳过。
- 更新说明：展示更新元数据中的说明（纯文本，最多 4000 字）；没有说明时提供 GitHub Release 链接。
- 下载保护：下载进度 90 秒无变化判定超时；网络类中断自动重试一次，失败后可「重试下载」。
- 安装保护：点击「重启并安装」先确认；安装中状态防重复；失败给出错误。
- 已更新提示：升级后首次启动显示一次「已更新到 vX（原 vY）」。
- 进度详情：百分比、已下载/总大小、速度、剩余时间。
- 更新提示：侧边栏红点 + 全局横幅；设置页保留完整操作。

### 不做

- 代码签名与证书采购。
- 灰度/多通道（beta/stable）切换。
- 云同步或强制更新。
- 修改 Release 工作流与打包流程（后续单独评估）。

## 三、状态与偏好

### UpdatePreferences（持久化）

```ts
interface UpdatePreferences {
  autoCheck: boolean;       // 默认 true
  autoDownload: boolean;    // 默认 false
  skippedVersion: string | null;   // 展示版本，如 v2026.12.11.1
  snoozeVersion: string | null;
  snoozeUntil: string | null;      // ISO
  lastCheckedAt: string | null;    // ISO
  lastRunVersion: string | null;   // 上次启动版本，用于“已更新”提示
}
```

存储位置：`<profile>/data/update/settings.json`，写入采用临时文件 + rename；读取失败回退默认值，不阻断启动。

### UpdateState 扩展

新增 phase：`skipped`、`snoozed`、`installing`。

新增字段：`releaseNotes?: string[]`、`releaseDate?: string`、`updateSize?: number`、`releaseUrl?: string`、`updatedFromVersion?: string`、`preferences: UpdatePreferences`。

## 四、行为规则

- 自动检查：`autoCheck=false` 或距 `lastCheckedAt` 不足 24 小时则跳过；启动 5 秒后、窗口聚焦、6 小时定时器触发。
- 手动检查：忽略 24 小时节流与稍后提醒；仍尊重「跳过此版本」（显示 skipped 状态与取消入口）。
- 自动检查失败：phase=idle，message=「自动检查失败，可手动重试」；手动检查失败才进入 error。
- 自动下载：仅当 `autoDownload=true` 且检查结果为 available 时触发一次，不递归。
- 稍后提醒：记录版本与 24 小时截止时间；自动检查命中同版本时进入 snoozed。
- 跳过版本：同版本自动检查进入 skipped；更高版本正常提示。
- 下载停滞：最后进度时间超过 90 秒且未完成 → error「下载超时，请重试」；网络类失败自动重试一次。
- 安装：确认后设置 installing，再调用 `quitAndInstall(false, true)`；重复点击无效；同步异常转 error。
- 已更新：构造服务时若 `lastRunVersion` 与当前版本不同，记录 `updatedFromVersion`，并更新 `lastRunVersion`。

## 五、IPC 与 UI

IPC（仅主窗口 mainFrame）：`get-state`、`check`、`download`、`retry-download`、`install`、`set-preferences`、`snooze`、`skip`、`unskip`、`open-release`。

- 设置页：更新说明/发布时间/大小；进度详情；上次检查时间；自动检查/自动下载开关；稍后提醒、跳过此版本、取消跳过、查看 Release。
- 侧边栏：available/downloaded 显示红点；skipped/snoozed/installing 文案。
- 全局横幅：available → 「发现新版本 vX」+ 查看更新/稍后提醒；downloaded → 去安装；一次性「已更新到 vX」。

## 六、测试

- 单测：偏好持久化、自动检查节流逻辑、后台失败静默、跳过/稍后/取消、自动下载、下载停滞、安装防重入、发布说明与已更新版本。
- E2E：新增假 updater（仅 `WORKBENCH_UPDATE_E2E=1`），覆盖 available → download（进度）→ downloaded、稍后提醒、跳过版本、自动下载开关；不影响正式包。
- 门禁：`pnpm check`、`pnpm build`、定向更新 E2E、全量 `pnpm gate`。

## 七、第二批（2026-12-11）

用户选择：发布链路加固、安装体验、补测试与冒烟。

1. 发布链路：
   - Release 工作流在打包前跑 `pnpm test:e2e`（含构建），不再只跑 `pnpm check`。
   - 新增 `scripts/check-release-artifacts.mjs`：校验 tag 与 package 版本映射、`latest.yml` 版本一致、安装包/blockmap/`app-update.yml` 存在。
   - 客户端在更新元数据缺少说明时，调用 GitHub Release API 拉取 `body`、发布时间与安装包大小；失败静默，不影响更新。
2. 安装体验：
   - 已下载状态增加「退出时安装」，设置 `autoInstallOnAppQuit`。
   - 升级完成横幅增加「查看本次更新内容」，使用当前版本 Release 链接。
   - 设置页显示已跳过版本，并可直接取消跳过。
3. 测试：
   - 假 updater 增加 `error` 场景；E2E 覆盖检查失败、升级完成提示与 Release 链接。
   - 产物校验脚本补单测；发布工作流冒烟由 `pnpm test:e2e` 承担。

## 八、第三批：下载容错（2026-12-11）

用户反馈：应用更新下载偶尔很慢或中断（代理与直连都出现过）。

1. 停滞超时从 30 秒放宽到 90 秒，避免慢网被误判超时。
2. 网络类下载错误（ECONNRESET/ETIMEDOUT/ENOTFOUND/EPIPE/socket hang up/checksum 等）自动重试一次，间隔 3 秒；磁盘/权限错误不重试。
3. 下载失败（`errorStage=download`）提供「重试下载」；重试前取消并等待挂起请求结束，确保真正发起新下载，而不是复用 electron-updater 的挂起 Promise。
4. 下载器拆分为 `DownloadController`；旧尝试迟到的结果按代际丢弃，不覆盖重新检查后的状态。

