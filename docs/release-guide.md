# 发版指南

## 版本号规则

- 显示 / Git tag / GitHub Release：`vYYYY.MM.DD.N`，例如 `v2026.12.06.1`。
- `package.json` 的 `version` 必须是合法 semver：`YYYY.M.D-N`，例如 `2026.12.6-1`。
- `N` 是当天的第几个版本，从 1 递增；脚本会读取当天已有 tag 自动加 1，**一天多版不会撞号**。
- 日期按运行发版脚本的机器本地时区计算。

## 发版前检查

1. 工作区干净：`git status` 无未提交改动（发版脚本会强制检查）。
2. `CHANGELOG.md` 的 `## [Unreleased]` 已写好本次变更；没有内容会记为“- 无”。
3. 快测 / 门禁通过。
4. 如果是公开发布，确认没有敏感信息进入本次提交或构建产物。

## 本地发版命令

```sh
pnpm release
```

脚本会：

1. 读取 `git tag`，计算今天的下一个版本号；
2. 更新 `package.json` 的 `version`；
3. 把 `CHANGELOG.md` 的 `## [Unreleased]` 内容移动到新的 `## [vYYYY.MM.DD.N] - YYYY-MM-DD` 段落，并保留一个新的空 `## [Unreleased]`；
4. 提交 `chore(release): vYYYY.MM.DD.N`；
5. 打 tag `vYYYY.MM.DD.N`。

脚本**不会自动推送**。确认后执行：

```sh
git push origin main
git push origin vYYYY.MM.DD.N
```

推送 tag 后，GitHub Actions 的 `release.yml` 会在 `windows-latest` 上完成全部构建与发布：

1. 安装依赖；
2. 执行 `pnpm check` 与全量 `pnpm test:e2e`；
3. 执行 `pnpm package:win`（内部先 `pnpm build`，再由 electron-builder 打包，`--publish never`）；
4. 校验 `release/latest.yml` 与 `release/win-unpacked/resources/app-update.yml`；
5. 生成 `release/SHA256SUMS.txt`；
6. 运行 `scripts/check-release-artifacts.mjs`，校验 tag/package/latest.yml 版本一致，安装包、blockmap、app-update.yml 与校验和齐全；
7. 从 `CHANGELOG.md` 提取当前版本说明；
8. 创建 GitHub Release 并上传安装包、blockmap、`latest.yml` 与校验和。

应用内更新说明优先使用更新元数据；缺失时客户端会读取 GitHub Release 的正文（公开 API，失败静默），因此发布时仍应保证 Release 正文来自 CHANGELOG。

日常发版不需要在本地构建安装包，Release 里的产物就是云端构建的那一份。只有改动打包配置、依赖、更新逻辑，或需要提前验证安装包时，才建议本地执行一次 `pnpm package:win`。

## 发布速度

- 本地 `pnpm release` 与推送只需几秒；主要耗时在 GitHub Actions 的 Windows 云端构建，约 2 分钟。
- Release 工作流已缓存 Electron 与 electron-builder 工具，首次运行可能是冷缓存，后续发版会更快。
- 小改动建议先在本地开发版验证，攒几个改动发一次版；不必为每个微调单独发版。

## Release 说明模板

```markdown
## [v2026.12.06.1] - 2026-12-06

### 新增
- 功能点

### 变更
- 行为变化

### 修复
- 问题修复

### 移除
- 删除内容

### 已知问题
- 限制说明

安装包：
- TingyuWorkbench-Setup-2026.12.06.1.exe
- SHA-256 见 SHA256SUMS.txt

系统要求：Windows 10/11 x64。
说明：首版安装包未做代码签名，Windows SmartScreen 可能提示“未知发布者”。
```

## 一天多个版本

- 每次运行 `pnpm release` 都会生成递增的 `N`；
- 每次推送新 tag 都会触发一次独立 Release；
- `CHANGELOG.md` 按版本追加，不覆盖历史；
- 若同一天发版频繁，建议每版只写实际变更，不必重复整篇说明。

## 发版失败与回滚

- 构建失败：修复后重新发一个版本（`N+1`），不要复用已推送的 tag。
- 需要撤回：在 GitHub Release 页面删除对应 Release 与 tag，然后发布新版本；已在本地 clone 的 tag 需要手动清理。
- 不要修改已推送 tag 指向的 commit；发版 commit 应只包含版本号与 CHANGELOG。

## 安装包命名

为避免中文编码问题，构建产物使用 ASCII 文件名：

```
TingyuWorkbench-Setup-<version>.exe
```

应用显示名、窗口标题、开始菜单名称仍使用「听雨工作台」。

## 签名与自动更新

- 暂不做 Windows 代码签名；公开下载会出现 SmartScreen 提示。
- 应用已接入 `electron-updater`，从包含该功能的首个版本开始支持自动更新：
  - 应用启动 5 秒后自动检查更新（仅安装版，开发环境不检查）；
  - 「设置 → 应用更新」可手动检查、下载、重启并安装；
  - 更新源使用固定 generic feed：`https://github.com/Tingyuxx/rain-workbench/releases/latest/download`，客户端直接读取该地址下的 `latest.yml`，无需令牌。
- 每个 Release 必须包含 `latest.yml`（工作流已自动上传并校验），否则客户端无法发现更新。
- 更新源不依赖 GitHub API 的 tag 解析，因此四段时间 tag（如 `v2026.12.06.1`）不影响更新；`latest.yml` 内的 `version` 是合法 semver（如 `2026.12.6-1`），同日序号递增可被正确比较。
- Release 不要标记为 prerelease，否则 GitHub 的 `releases/latest` 不会指向它。
- 早于自动更新功能的旧版本（如 `v2026.12.06.1`）需要手动安装一次新版本，之后才能自动更新。
