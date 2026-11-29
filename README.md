# Shui - 喝水提醒助手

**简体中文** | [English](README.en.md)

<p align="center">
  <img src="public/screenshot-0.png" alt="Shui Screenshot" width="350"/>
  <br/>
</p>

一个专注喝水提醒的跨端应用（macOS / Windows / Linux / Android）：全屏饮水提醒、桌面托盘倒计时、手机通知快捷记水，饮水记录与统计跨端同步，帮你在工作间隙保持规律饮水。💧

> Cross-platform hydration reminder for desktop and Android — fullscreen water breaks, tray countdown, one-tap logging from notifications, and synced hydration stats.

## ✨ 主要特性

- 🎯 每日饮水目标设定
- 🖥️ 全屏提醒 - 优雅且不可忽视的休息提示
- ⏰ 智能时间管理
  - 自定义提醒间隔
  - 工作日智能提醒
  - 自定义时间范围
- 🔔 多样化提醒方式
  - 全屏通知页面
  - 系统原生通知
  - 托盘实时倒计时
  - 目标完成音效提醒
- 💡 智能且人性化
  - 静默开机自启：登录后后台计时，可从托盘打开设置（[使用说明](docs/silent-autostart.md)）
  - 自动识别工作日
  - 息屏、锁屏自动暂停
  - 托盘快捷操作
  - 应用白名单（默认：腾讯会议, Zoom, Google Meet, Microsoft Teams）
- 📝 饮水记录（[使用说明](docs/drink-records.md)）
  - 手动记录 50/100/200/300 ml，系统通知模式下也可补记
  - 查看近 7 天或 30 天的每日总量与逐笔明细
  - 二次确认后撤销新记录，多屏操作和失败重试不重复记水
- 🎨 外观主题（[使用说明](docs/themes.md)）
  - 浅色、深色和跟随系统，保存选择并同步同源窗口
- 📊 饮水统计与分析（[使用说明](docs/hydration-statistics.md)）
  - 近 7 天或 30 天饮水趋势、日均饮水量与达标天数
  - 饮水时间分布及同一天内的饮水间隔分析
  - 全屏提醒次数、确认/跳过/超时结果及展示时长统计
  - CSV 导出全部日期的饮水总量与逐笔明细
- 💾 饮水记录备份与导入（[使用说明](docs/data-backup.md)）
  - JSON 备份保留每日总量、历史目标、逐笔明细及撤销标识
  - 导入前预览，确认后只补充缺失日期，不覆盖已有日期
  - 重复导入不累加，保存失败可重试
- 🔄 多端同步（可选，[产品方案](docs/cross-device-sync-prd.md)）
  - 1 台电脑 + 1 台手机，用 8 位配对码连接，无需注册账号
  - 饮水记录、提醒设置与主题双向同步；同一时间只由一台设备负责提醒，避免两端同时响
  - 默认关闭；不开同步时数据只留在本机，断网照常记录，恢复后自动补同步

## 🖥 应用界面

<p align="center">
  <img src="public/screenshot-2.png" alt="Settings"/>
  <br/>
  <img src="public/screenshot-3.png" alt="Notification"/>
</p>

## 🚀 开始使用

### Platform Support

- ✅ macOS
- ✅ Windows
- ✅ Linux
- ✅ Android

### 下载安装

- [官网下载](https://getshui.com/)
- 从 [Releases](https://github.com/rock-zhang/Shui/releases/) 页面下载最新版本。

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

Android 端与桌面端同批发布，产物位于同一个 Release 页面（目前仅提供 arm64 通用包）：

- 侧载安装：下载 `app-universal-release.apk`，在手机上允许「安装未知来源应用」后直接安装

#### 注意

<img src="public/install_error.png" />

`macOS`下如果遇到`"Shui"已损坏，无法打开`的提示，请在终端运行

```shell
sudo xattr -r -d com.apple.quarantine /Applications/Shui.app
```

## 📱 Android 端

Android 版作为独立 App 发布，与桌面端共用同一套饮水数据，但提醒、通知、系统栏等原生能力全部重写。

功能映射、系统栏样式、后台提醒链路等差异，以及 **APK / AAB 生产打包的完整流程**（release keystore、签名配置、版本号推导、验签、CI、排障），统一记录在 **[README-ANDROID.md](README-ANDROID.md)**。

## 🛣 开发路线

### 已实现功能

- [x] 基础提醒功能
- [x] 自定义提醒间隔
- [x] 工作日智能提醒
- [x] 系统托盘支持
- [x] 全局快捷键
- [x] 应用白名单管理
- [x] 息屏、锁屏自动暂停
- [x] 托盘快捷操作
- [x] 桌面小组件（可拖动小窗，快捷记水）
- [x] 自定义时间范围
- [x] 系统原生通知
- [x] 托盘实时倒计时
- [x] 手动饮水记录（50/100/200/300 ml）
- [x] 饮水明细查看（近 7 天或 30 天）
- [x] 饮水记录安全撤销与请求去重
- [x] 多端同步（1 电脑 + 1 手机，Firebase 匿名身份，可选开启）

### 开发计划

- [x] Windows 适配
- [x] Linux 适配
- [x] 提醒音效
- [x] 多语言支持（9 种：简体中文 / 繁體中文 / English / Deutsch / Español / Français / 日本語 / 한국어 / Português (BR)，默认跟随系统，可手动固定）
- [x] 数据统计与分析
  - [x] 饮水量趋势图表（近 7 天或 30 天）
  - [x] 休息提醒统计（次数与展示时长）
  - [x] 饮水记录导出（CSV）
  - [x] 饮水时间分布
  - [x] 饮水时间间隔分析
- [x] 外观主题切换（浅色、深色、跟随系统）
- [x] 饮水记录备份与导入（JSON，详见 [说明](docs/data-backup.md)）

提醒展示时长不代表实际休息时长。CSV 用于查看和分析；JSON 用于备份和导入饮水记录，保留明细、历史目标及撤销信息。导入只补充缺失日期，不支持 CSV 导入。

## 🛠 技术栈

- [Tauri](https://tauri.app/) - 跨平台桌面应用框架
- [Next.js](https://nextjs.org/) - React 应用框架
- [React](https://reactjs.org/) - 用户界面框架
- [Rust](https://www.rust-lang.org/) - 后端逻辑实现
- [shadcn/ui](https://ui.shadcn.com/) - UI 组件库

## 社区交流

欢迎 PR 和 Issue，一起探讨和改进 Shui！
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/rock-zhang/Shui)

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
