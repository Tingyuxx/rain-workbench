# 发版检查清单

## 本地准备

日常发版只跑本地门禁；本地打包是可选项，仅在改动打包配置、依赖或更新逻辑时执行。

- [ ] `pnpm install --frozen-lockfile` 通过
- [ ] `pnpm typecheck:host` 通过
- [ ] `pnpm typecheck:web` 通过
- [ ] `pnpm lint` 通过
- [ ] `pnpm test --run` 通过
- [ ] `pnpm test:e2e` 通过

以下为可选的本地打包检查：

- [ ] `pnpm package:win` 成功，`release/` 下有安装包、blockmap 与 `latest.yml`
- [ ] `release/win-unpacked/resources/host/echo-worker.js` 存在
- [ ] `release/win-unpacked/resources/bundles/` 存在
- [ ] `release/win-unpacked/resources/THIRD_PARTY_NOTICES.md` 与 `LICENSE` 存在
- [ ] `app.asar` 内包含 `node_modules`（至少 `zod`、`electron-updater`）
- [ ] 把 `release/win-unpacked` 复制到项目目录外仍能正常启动（验证不依赖开发目录）

## 干净 Windows 冒烟（Windows 10/11 x64）

在干净系统或新用户配置下：

- [ ] 运行 `TingyuWorkbench-Setup-<version>.exe` 完成安装
- [ ] 开始菜单/桌面快捷方式存在，名称为「听雨工作台」
- [ ] 启动后窗口标题为「听雨工作台」，无白屏或崩溃
- [ ] 「工作台」页：`app.ping`、`app.greet` 返回正常
- [ ] 「工作台」页：`worker.echo` 返回 pid；`worker.crash` 后再次 echo 得到新 pid
- [ ] 「插件」页：iframe 正常加载，按钮可经宿主调用 `app.ping`
- [ ] 「设置」页：功能包与插件列表可见
- [ ] 关闭一个插件 → 提示已保存 → 重启后该插件消失/禁用
- [ ] 关闭应用后，`听雨工作台.exe`、desktop-host、worker 进程退出
- [ ] 卸载程序可正常卸载；用户数据目录保留（预期行为）
- [ ] 未签名的 SmartScreen 提示为已知限制，记录在 Release 说明中

## 发布

- [ ] `CHANGELOG.md` 的 `## [Unreleased]` 已写好
- [ ] `pnpm release` 生成时间版本 tag
- [ ] 推送 `main` 与 tag
- [ ] GitHub Actions Release 成功（Release 资产由云端构建，不需要本地安装包）
- [ ] Release 页面包含安装包、blockmap、`latest.yml`、`SHA256SUMS.txt`、完整中文说明
- [ ] 需要冒烟时，下载 Release 里的安装包验证（与本地打包版二选一）
- [ ] 安装上一版本后发布新版本，设置页能发现、下载并安装更新
- [ ] 记录首次发布版本号与日期
