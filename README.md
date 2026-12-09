**English** | [简体中文](README.zh-CN.md)

<p align="center">
  <img src="public/app-icon.png" width="96" alt="Shui" />
</p>

<h1 align="center">Shui</h1>

<p align="center">
  Desktop-first water reminders · no ads, no subscriptions, no sign-up<br/>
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
  <img src="public/sync-desktop-en.png" alt="Shui desktop" width="820"/>
  <br/>
  <sub>Desktop first: tray countdown, menu-bar progress ring and fullscreen water breaks; the phone logs a drink with an 8-digit pairing code.</sub>
</p>

A cross-platform water reminder app for macOS / Windows / Linux / Android — fullscreen water breaks, tray countdown on desktop, one-tap logging from phone notifications, and synced intake history and stats to help you build a steady drinking habit during work. 💧

## Why another water reminder?

Most water apps are phone-first: the desktop side is either missing or just a system notification. Shui flips that. The desktop app is the full experience — tray countdown, menu-bar progress ring, fullscreen water breaks — while the phone is there to log a drink when you step away.

| | Most water apps | Shui |
| --- | --- | --- |
| Ads | Yes | No |
| Account | Required | Not required |
| Desktop experience | Phone app / web | Native desktop + tray / menu bar |
| Phone ↔ desktop | Not supported | 8-digit pairing sync |
| Open source | No | Apache-2.0 |

## Core Features

### Desktop is the full experience

- Live countdown in the tray, visible at a glance
- Menu-bar progress ring and a draggable desktop widget
- Fullscreen water breaks that are elegant and hard to ignore

### Reminders that don't interrupt you

- Custom interval, start/end time and repeat days
- Smart workday reminders with automatic workday detection
- Meeting whitelist (default: Tencent Meeting, Zoom, Google Meet, Microsoft Teams)
- Auto-pause on screen lock and sleep

### The phone is for quick logging

- Log a drink right from the notification, without opening the app
- Log a cup when you step away from your desk
- 8-digit pairing sync; only one device owns reminders at a time, so you never get double alerts

### Your data stays with you

- Local-first: logging works offline
- JSON backup and import that only fills missing dates
- Light, dark and system appearance
- 9 languages, following the system language by default

## 📱 Android

The Android build ships as a standalone app. It shares the same drink data with the desktop build, while reminders, notifications, system bars and other native capabilities are reimplemented. The phone keeps notification quick-logging, a home-screen widget and fullscreen reminders, so you can log a drink when you step away from your desk.

<p align="center">
  <img src="public/android-notification-en.png" alt="Android notification quick-log" width="300"/>
</p>

## 🚀 Getting Started

### Download and Installation

- Download the latest version from the [Releases](https://github.com/rock-zhang/Shui/releases/) page.
- [Official website](https://getshui.com/)

#### macOS

- Apple Silicon: Download `Shui_x.x.x_aarch64.dmg`
- Intel Chip: Download `Shui_x.x.x_x64.dmg`

#### Windows

- Package manager (recommended): `winget install rock-zhang.Shui`
- 64-bit System: Download `Shui_x.x.x_x64-setup.exe`
- 32-bit System: Download `Shui_x.x.x_x86-setup.exe`
- ARM64 Architecture: Download `Shui_x.x.x_arm64-setup.exe`

#### Linux

- x86_64 Architecture: Download `Shui_x.x.x_amd64.deb`
- ARM64 Architecture: Download `Shui_x.x.x_arm64.deb`

#### Android

Recommended: install from Google Play. Updates arrive on their own and there is no "unknown sources" prompt.

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=com.shui.app"><img alt="Get it on Google Play" src="https://img.shields.io/badge/Google_Play-Install-3DDC84?style=flat-square&logo=googleplay&logoColor=white" /></a>
</p>

<p align="center">
  <img src="public/play-qr.png" alt="Scan to install from Google Play" width="180"/>
</p>

<details>
<summary>Prefer not to use an app store?</summary>

Every Release page still ships `app-universal-release.apk` (arm64 universal). Download it, allow "Install unknown apps" on your phone, then install. This route does not receive store updates — new versions have to be downloaded manually.

</details>

#### Note

<img src="public/install_error.png" />

If you encounter the "Shui is damaged and can't be opened" message on `macOS`, please run the following command in Terminal:

```shell
sudo xattr -r -d com.apple.quarantine /Applications/Shui.app
```

## 🛠 Tech Stack

- [Tauri](https://tauri.app/) - Cross-platform Desktop App Framework
- [Next.js](https://nextjs.org/) - React Application Framework
- [React](https://reactjs.org/) - User Interface Framework
- [Rust](https://www.rust-lang.org/) - Backend Logic Implementation
- [shadcn/ui](https://ui.shadcn.com/) - UI Component Library

## ☕ Support

If you find this project helpful, please give the author a free Star. Thank you for your support!

## Star History

<a href="https://www.star-history.com/#rock-zhang/Shui&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=rock-zhang/Shui&type=Date" />
 </picture>
</a>
