**简体中文** | [English](README.md)

<p align="center">
  <img src="public/app-icon.png" width="96" alt="Shui" />
</p>

<h1 align="center">Shui</h1>

<p align="center">
  桌面优先的喝水提醒 · 无广告、无订阅、无需注册<br/>
  <sub>macOS / Windows / Linux / Android</sub>
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" />
  <img alt="release" src="https://img.shields.io/github/v/release/rock-zhang/Shui?style=flat-square&color=orange" />
  <img alt="macOS" src="https://img.shields.io/badge/macOS-000000?style=flat-square&logo=apple&logoColor=white" />
  <img alt="Windows" src="https://img.shields.io/badge/Windows-0078D6?style=flat-square&logo=windows&logoColor=white" />
  <img alt="Linux" src="https://img.shields.io/badge/Linux-FCC624?style=flat-square&logo=linux&logoColor=black" />
  <img alt="Android" src="https://img.shields.io/badge/Android-3DDC84?style=flat-square&logo=android&logoColor=white" />
</p>

<p align="center">
  <a href="https://github.com/rock-zhang/Shui/releases/latest"><img alt="Download for desktop" src="https://img.shields.io/badge/Download_for_desktop-1f2328?style=flat-square" /></a>
  <a href="https://play.google.com/store/apps/details?id=com.shui.app"><img alt="Google Play" src="https://img.shields.io/badge/Google_Play-Download-3DDC84?style=flat-square&logo=googleplay&logoColor=white" /></a>
  <a href="https://getshui.com/"><img alt="Website" src="https://img.shields.io/badge/Website-getshui.com-0969da?style=flat-square" /></a>
</p>

<p align="center">
  <img src="public/sync-desktop-zh.png" alt="Shui 桌面端" width="820"/>
  <br/>
  <sub>桌面是主场：托盘倒计时、菜单栏进度环、全屏水休息；手机用 8 位配对码辅助记录。</sub>
</p>

一个专注喝水提醒的跨端应用（macOS / Windows / Linux / Android）：全屏饮水提醒、桌面托盘倒计时、手机通知快捷记水，饮水记录与统计跨端同步，帮你在工作间隙保持规律饮水。💧

> Cross-platform hydration reminder for desktop and Android — fullscreen water breaks, tray countdown, one-tap logging from notifications, and synced hydration stats.

## 为什么不是又一个喝水提醒

大多数喝水 App 是手机优先：桌面端要么没有，要么只是一条系统通知。Shui 反过来，桌面端是完整应用——托盘倒计时、菜单栏进度环、全屏水休息；手机则作为随手记水的辅助设备。

| | 大多数喝水 App | Shui |
| --- | --- | --- |
| 广告 | 有 | 无 |
| 账号 | 必须注册 | 无需注册 |
| 桌面体验 | 手机 App / 网页 | 原生桌面 + 托盘 / 菜单栏 |
| 手机 ↔ 电脑 | 不支持 | 8 位配对码同步 |
| 开源 | 否 | Apache-2.0 |

## 核心能力

### 桌面，是完整的应用

- 托盘实时倒计时，抬头就能看到
- 菜单栏进度环、可拖动桌面小组件
- 全屏水休息提醒，优雅且不可忽视

### 提醒，不打断你

- 自定义提醒间隔、起止时间、重复日
- 工作日智能提醒，自动识别工作日
- 会议白名单（默认：腾讯会议、Zoom、Google Meet、Microsoft Teams）
- 息屏、锁屏自动暂停

### 手机，随手记水

- 通知栏直接点杯量记水，不用打开 App
- 离开工位也能记一杯
- 8 位配对码与桌面同步；同一时间只由一台设备负责提醒，不会两端同时响

### 数据，留在你手里

- 本地优先，断网照常记录
- JSON 备份与导入，只补充缺失日期
- 浅色、深色、跟随系统三种外观
- 9 种语言，默认跟随系统

## 📱 Android 端

Android 版作为独立 App 发布，与桌面端共用同一套饮水数据，但提醒、通知、系统栏等原生能力全部重写。手机端保留通知栏快捷记水、小组件和全屏提醒，离开工位也能随手记一杯。

<p align="center">
  <img src="public/android-notification-zh.png" alt="Android 通知栏记水" width="300"/>
</p>

## 🚀 开始使用

### 下载安装

- 从 [Releases](https://github.com/rock-zhang/Shui/releases/) 页面下载最新版本。
- [官网下载](https://getshui.com/)

#### macOS

- Apple Silicon：下载 `Shui_x.x.x_aarch64.dmg`
- Intel Chip：下载 `Shui_x.x.x_x64.dmg`

#### Windows

- 包管理器（推荐）：`winget install rock-zhang.Shui`
- 64 位系统：下载 `Shui_x.x.x_x64-setup.exe`
- 32 位系统：下载 `Shui_x.x.x_x86-setup.exe`
- ARM64 架构：下载 `Shui_x.x.x_arm64-setup.exe`

#### Linux

- x86_64 架构：下载 `Shui_x.x.x_amd64.deb`
- ARM64 架构：下载 `Shui_x.x.x_arm64.deb`

#### Android

推荐从 Google Play 安装：版本自动更新，也不用开「未知来源」。

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=com.shui.app"><img alt="Google Play 下载" src="https://img.shields.io/badge/Google_Play-立即安装-3DDC84?style=flat-square&logo=googleplay&logoColor=white" /></a>
</p>

<p align="center">
  <img src="public/play-qr.png" alt="扫码从 Google Play 安装" width="180"/>
</p>

<details>
<summary>不想用应用商店？</summary>

每个 Release 页面同时提供 `app-universal-release.apk`（arm64 通用包）。下载后在手机上允许「安装未知来源应用」即可直接安装。这条路不会自动更新，新版本需要手动下载。

</details>

#### 注意

<img src="public/install_error.png" />

`macOS`下如果遇到`"Shui"已损坏，无法打开`的提示，请在终端运行

```shell
sudo xattr -r -d com.apple.quarantine /Applications/Shui.app
```

## 🛠 技术栈

- [Tauri](https://tauri.app/) - 跨平台桌面应用框架
- [Next.js](https://nextjs.org/) - React 应用框架
- [React](https://reactjs.org/) - 用户界面框架
- [Rust](https://www.rust-lang.org/) - 后端逻辑实现
- [shadcn/ui](https://ui.shadcn.com/) - UI 组件库

## ☕ 支持

如果你觉得本项目帮助到了你，请给作者一个免费的 Star，感谢你的支持！

## Star History

<a href="https://www.star-history.com/#rock-zhang/Shui&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date" />
 </picture>
</a>
