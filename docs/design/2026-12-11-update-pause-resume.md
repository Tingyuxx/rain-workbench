# 应用更新下载增强：暂停 / 继续 / 取消（2026-12-11）

- 分级：L3（替换更新下载与安装链路，高风险）
- 用户选择：取消 + 暂停/继续（多线下载暂不做）

## 一、现状与限制（已核实）

1. `electron-updater` 的 `downloadUpdate(cancellationToken)` 只支持取消；底层 HTTP 不带 `Range`，取消后重下从头开始。
2. 下载完成后的安装依赖其内部 `downloadedUpdateHelper` / `installerPath`，自研下载的文件无法交给它安装。
3. 实测 GitHub Release 资产支持 Range：`Range: bytes=0-1023` 返回 `206` 与 `Content-Range: bytes 0-1023/115785543`。
4. `latest.yml` 提供 `sha512`、`size`、`path`；`update-available` 的 info 含 `tag`（GitHubProvider 返回）。
5. electron-updater 的 NSIS 安装即 `spawn(installerPath, ['--updated'])`，随后 `app.quit()`。

结论：要实现真正的暂停/续传，必须自研下载器，并接管安装执行。

## 二、方案

### 1. 自研下载器（主进程，Electron net）

- 使用 `net.request`，自动走系统代理；自动跟随 GitHub 的 302 重定向。
- 下载写入同目录 `.part` 文件；暂停时中止请求并保留已下载字节，继续时带 `Range: bytes=<offset>-` 续传。
- 服务端返回 `200`（不支持 Range）时清空 `.part` 从头下载；`206` 时按 `Content-Range` 取总大小。
- 进度按已有字节 + 本次增量计算，速度用时间窗口估算；保留 90 秒无进度超时。
- 网络类失败自动重试一次（从断点继续）；磁盘/权限错误不重试。
- 完成时流式计算 sha512（base64）并与 latest.yml 比对，不符则删除并报「安装包校验失败」。
- 同一文件名 `.part` 存在时自动续传，因此暂停后重启应用也能继续。

### 2. 安装

- 校验通过后：`spawn(installerPath, ['--updated'], { detached: true })`，随后 `setImmediate(() => app.quit())`。
- 启动失败：用 `shell.openPath` 打开安装包让用户手动安装（不依赖 `elevate.exe`）。
- 仍保留「重启并安装」二次确认与「退出时安装」。

### 3. 数据流

- `UpdateInfoLike` 扩展 `tag?` 和 `files[].sha512?`。
- 下载地址 = `releaseBaseUrl` 的 `/tag` 替换为 `/download` + `/<tag>/<文件名>`。
- 检查时把下载描述（url、sha512、size、文件名）存入服务内部态，不对外暴露。
- info 缺 `tag`/`sha512`（旧元数据或假 updater）时回退到 `electron-updater` 原下载路径。

### 4. 状态与 UI

- `UpdateState.phase` 增加 `paused`。
- 下载中：暂停 / 取消；已暂停：继续 / 取消；失败：重试下载。
- 暂停时保留进度百分比与已下载大小，message 显示「已暂停」。
- 取消后回到 `available`，删除 `.part`。

### 5. 不做

- 多连接/分片下载。
- 差分更新（每次全量下载安装包）。
- 应用内代理配置（依赖 Windows 系统代理 / VPN TUN）。
- Authenticode 签名校验（以 sha512 + HTTPS 为准）。

## 三、测试 seam

| Seam | 方式 | 能抓到 | 漏掉 |
|---|---|---|---|
| S1 HTTP 下载 | 本地 http server 支持 Range | 暂停/继续偏移、取消清理、校验失败、200 回退 | 真实 GitHub 重定向与代理行为 |
| S2 状态机 | 假 DownloaderLike | pause/resume/cancel、重试、超时、迟到事件 | 真实网络时序 |
| S3 安装器 | 假 spawn/app | `--updated` 参数、退出时序、错误兜底 | 真实 NSIS 安装 |
| S4 E2E | 假下载器 | 按钮与状态接线 | 真实下载与安装 |

发版后必须用旧版本人工验证一次完整自更新流程；安装失败时兜底手动打开安装包。

## 四、风险

- 安装链路不再由 electron-updater 托管，是本方案最大风险；需要发版后真实验证。
- 代理依赖系统代理；应用内无独立代理开关。
- `.part` 残留由校验兜底；可在启动时清理超过 7 天的残留文件。
