# 今日待办（Today Todo）

简洁好用的「今日待办」清单软件：支持**账号登录、云端存储、跨平台实时同步**，手机与桌面均有原生般体验。

## ✨ 功能特性

- **新增任务**：回车或点击「添加」，自动去除首尾空格，**空白任务一律不添加**（数据库层同样带非空约束）。
- **勾选完成**：圆形勾选按钮，划线动画与完成进度环实时更新。
- **删除任务**：一键删除，失败自动回滚提示。
- **剩余计数**：顶部大字展示未完成任务数，附带完成百分比与进度条，Mac 客户端 Dock 图标同步显示未办角标。
- **账号登录**：支持手机号验证码、邮箱验证码、微信扫码/快捷登录。
- **云端同步**：数据存储在云端 PostgreSQL 数据库（行级安全 RLS 隔离，每人只能读写自己的待办），切换设备后自动拉取最新数据（15 秒自动同步 + 切回页面立即同步）。
- **手机优先适配**：支持刘海屏安全区、16px 输入框防 iOS 自动缩放、大触控热区、深色模式自动适配。

## 📱💻 全平台使用方式（iOS / Android / Mac / Windows）

### 方式一：下载桌面客户端（Mac / Windows）
前往 **[GitHub Releases](../../releases)** 下载对应安装包：

| 平台 | 下载文件 | 说明 |
|---|---|---|
| Mac（M1/M2/M3/M4 芯片） | `TodayTodo-*-mac-arm64.dmg` | 首次打开请 **右键图标 → 打开**（应用未购买开发者签名） |
| Mac（Intel 芯片） | `TodayTodo-*-mac-x64.dmg` | 同上，右键打开即可 |
| Windows 10/11 | `TodayTodo-*-win-x64.exe` | 安装版自动建桌面快捷方式；portable 版双击即用 |

> Windows 首次运行若弹出 SmartScreen 提示，点击「更多信息」→「仍要运行」即可。
> 桌面客户端连接线上正式服务，与网页版、手机端共用同一套云端账号与数据。

### 方式二：安装为手机 / 电脑 App（PWA）
直接访问线上网址，无需下载安装包：

- **iOS（iPhone / iPad）**：用 Safari 打开线上网址 → 点击底部 **分享** 按钮 → **添加到主屏幕**，桌面即出现「今日待办」图标，点开全屏运行。
- **Android**：用 Chrome 打开线上网址 → 右上角菜单 → **安装应用 / 添加到主屏幕**。
- **Mac / Windows**：用 Chrome / Edge 打开线上网址 → 地址栏右侧点击 **安装图标**，即可像普通软件一样独立窗口运行。

## 🛠 本地开发与打包

### 网页端
纯静态项目（无需构建），任意静态服务器即可运行：

```bash
python3 -m http.server 8080
# 浏览器访问 http://localhost:8080
```

### 桌面客户端（Electron）
```bash
cd desktop
npm install
# 开发运行（TODO_APP_URL 可指定连接的线上地址）
npm start

# 打包当前平台安装包
npx electron-builder --mac --arm64
npx electron-builder --win --x64
```

### 自动构建发布
推送形如 `v1.0.0` 的 Git 标签，或在 GitHub 仓库 **Actions → Build Desktop Release → Run workflow** 手动触发，即可自动构建 Mac (ARM64 / x64) 与 Windows 安装包并上传到对应的 GitHub Release。

## 📄 License
MIT
