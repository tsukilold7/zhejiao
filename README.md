# 折角 · Android APK 打包工程

用 [Capacitor](https://capacitorjs.com/) 把「折角」网页打包成 Android APK，通过 GitHub Actions 云端构建，**本机无需装 Android Studio/SDK**。

## 一键出包（推荐）

1. 在 GitHub 新建一个**空仓库**（例如 `zhejiao`，设为公开或私有都行）。
2. 把本目录整个上传/推送到该仓库（见下方「推送步骤」）。
3. 推送后 GitHub 会自动开始构建（Actions 页可看到进度），约 3-5 分钟。
4. 构建完成后，在仓库 **Actions → 最近一次运行 → Artifacts** 下载 `zhejiao-apk`。
5. 解压得到 `app-debug.apk`，传到手机安装即可。

> 也可手动触发：仓库 **Actions → Build Android APK → Run workflow**。

## 推送步骤（任选）

**方式 A：网页上传**（最省事）
1. 仓库首页点「uploading an existing file」。
2. 把本目录的文件（含 `.github/workflows/build-apk.yml` 和 `www/`）全部拖进去提交。
3. 注意 `.github` 文件夹也要传（它是隐藏目录，网页上传时要显示出来）。

**方式 B：命令行**（本机装了 git 时）
```bash
git init
git add .
git commit -m "折角 APK 工程"
git branch -M main
git remote add origin https://github.com/你的用户名/zhejiao.git
git push -u origin main
```

## 云同步在 APK 里照常可用

APK 打开的就是同一个网页，登录邮箱后即可同步。**唯一要注意**：CloudBase 的「Web 安全域名」里要加上 `localhost`（Capacitor 的 WebView 源是 `https://localhost`）。

- 控制台 → 环境 →「安全配置/Web 安全域名」→ 添加 `localhost`（本地测试的 `localhost:8765` 也一并加）。

## 目录说明

| 文件/目录 | 作用 |
|---|---|
| `www/` | 网页资源（index.html、cloud-sync.js、manifest、图标等） |
| `capacitor.config.json` | 应用配置（appId、appName、webDir） |
| `package.json` | 依赖（@capacitor/core、android、cli） |
| `.github/workflows/build-apk.yml` | 云端构建流程 |

## 个性化（可选）

- **改应用名/图标**：`capacitor.config.json` 里 `appName`；原生图标可用 `@capacitor/assets` 从 `www/icon-512.png` 生成（后续可按需加）。
- **正式签名版**：当前产出的是 debug 版（可直接安装，够个人用）。若要发布应用商店的 release 签名版，需再加签名配置，需要时我再帮你配。
