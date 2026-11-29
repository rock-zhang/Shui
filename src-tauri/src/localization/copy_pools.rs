//! 按语言拆分的提醒文案池模块。
//!
//! 每个文件导出四档常量（`START` / `HALF` / `NEAR` / `ALMOST`，各 12 条），
//! 由 `localization::reminder_copy_pool` 引用；新增语言在此加一个 mod，
//! 文案需与 Android `ReminderCopy` 同步维护。
//!
//! 注意：zh / en / es / pt 四个语言的文案池仍在 `localization.rs` 内联维护。

pub mod de_de;
pub mod fr_fr;
pub mod ja_jp;
pub mod ko_kr;
pub mod zh_tw;
