/**
 * 桌面全屏提醒 Esc 抢占回归护栏（issue #67 / #40 / #30）：
 *
 * 1. Linux / Windows 绝不注册系统级全局 Esc：XGrabKey / RegisterHotKey 只要漏
 *    注销一次，其他应用的 ESC keydown 就会被吞掉，直到退出应用才恢复。
 * 2. macOS 保留全局 Esc，但注销统一走带日志的 helper，并有看门狗 + 窗口隐藏
 *    + 主窗口失活 + 退出四重兜底。
 * 3. Linux / Windows 提醒窗口必须可聚焦，并在上屏后主动聚焦主提醒窗口，
 *    让页面本地 keydown 能收到 Esc。
 * 4. 前端 Linux / Windows 的 Escape 监听要 preventDefault，且只在窗口可见
 *    时关闭提醒。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const COMMANDS_RS = 'src-tauri/src/commands.rs';
const SESSION_RS = 'src-tauri/src/reminder_session.rs';
const LIB_RS = 'src-tauri/src/lib.rs';
const LINUX_WINDOW_RS = 'src-tauri/src/core/window/linux/window_impl.rs';
const WINDOWS_WINDOW_RS = 'src-tauri/src/core/window/windows.rs';
const MACOS_WINDOW_RS = 'src-tauri/src/core/window/macos.rs';
const REMINDER_PAGE_TSX = 'src/app/reminder/page.tsx';
const WINDOW_MOD_RS = 'src-tauri/src/core/window/mod.rs';

test('Linux / Windows 不注册全局 Esc，只有 macOS 保留', () => {
  const commands = read(COMMANDS_RS);
  assert.match(
    commands,
    /#\[cfg\(target_os = "macos"\)\]\s*fn register_escape_shortcut/,
  );
  // macOS + Linux 共用的 call_reminder 在注册前必须被 cfg 拦住
  const unixCall = commands.slice(
    commands.indexOf('#[cfg(any(target_os = "macos", target_os = "linux"))]'),
    commands.indexOf('#[cfg(target_os = "windows")]'),
  );
  assert.match(unixCall, /#\[cfg\(target_os = "macos"\)\]\s*register_escape_shortcut/);
  // Windows 的 call_reminder 不再注册系统级 Esc
  const windowsCall = commands.slice(
    commands.indexOf('#[cfg(target_os = "windows")]'),
    commands.indexOf('pub(crate) fn cancel_reminder_countdown'),
  );
  assert.doesNotMatch(windowsCall, /register_escape_shortcut/);
  assert.doesNotMatch(read(SESSION_RS), /global_shortcut\(\)\.unregister\("Esc"\)/);
});

test('macOS Esc 注销统一走带日志的 helper，不静默吞错也不重复注销报错', () => {
  const commands = read(COMMANDS_RS);
  assert.match(
    commands,
    /#\[cfg\(target_os = "macos"\)\]\s*pub\(crate\) fn unregister_escape_shortcut/,
  );
  assert.match(
    commands,
    /fn unregister_escape_shortcut\([^)]*\)\s*\{[\s\S]*?is_registered\("Esc"\)[\s\S]*?unregister\("Esc"\)/,
  );
  assert.doesNotMatch(commands, /let _ = [^\n]*global_shortcut\(\)\.unregister\("Esc"\)/);
  assert.match(read(SESSION_RS), /#\[cfg\(target_os = "macos"\)\]\s*crate::commands::unregister_escape_shortcut\(app\)/);
});

test('macOS 有会话结束巡检、窗口隐藏、主窗口失活与退出四重兜底', () => {
  const commands = read(COMMANDS_RS);
  assert.match(commands, /pub\(crate\) fn start_escape_shortcut_watchdog/);
  assert.match(
    commands,
    /if !reminder_session::is_active\(\) && app\.global_shortcut\(\)\.is_registered\("Esc"\)/,
  );

  const lib = read(LIB_RS);
  assert.match(lib, /crate::commands::start_escape_shortcut_watchdog\(&app_handle\)/);
  assert.match(lib, /tauri::WindowEvent::Focused\(false\)/);
  assert.match(lib, /!crate::reminder_session::is_active\(\)/);
  assert.match(lib, /RunEvent::Exit = _event[\s\S]*?crate::commands::unregister_escape_shortcut\(_app\)/);

  const macosWindow = read(MACOS_WINDOW_RS);
  assert.match(macosWindow, /pub fn hide_reminder\([\s\S]*?crate::commands::unregister_escape_shortcut\(app\)/);
  assert.match(macosWindow, /pub fn hide_reminder_single\([\s\S]*?if !crate::reminder_session::is_active\(\)/);
  // 多屏只隐藏一块屏时，commands.rs 不能无条件注销全局 Esc
  const hideSingle = commands.slice(
    commands.indexOf('pub fn hide_reminder_window('),
    commands.indexOf('// Android 下同名命令'),
  );
  assert.doesNotMatch(hideSingle, /unregister_escape_shortcut/);
});

function assertMultiscreenLocalEscape(source, focusCall, cursorCall) {
  assert.match(source, /\.focusable\(true\)/);
  assert.match(source, /fn focus_reminder_window\(/);
  assert.match(source, /start_focus_guard\(window, focus_window_once\)/);
  // 焦点跟随鼠标所在屏，而不是固定 targets.first()
  assert.match(source, /\.cursor_position\(\)/);
  assert.match(source, new RegExp(`let focus_index = ${focusCall}\\(&targets, &rects, cursor\\);`));
  // 新建窗口上屏后聚焦
  assert.match(source, /if focus \{\s*focus_reminder_window\(&window\);\s*\}/);
  // 所有窗口 show 完成后统一聚焦主窗口，避免后续窗口抢焦
  assert.match(
    source,
    /if let Some\(index\) = focus_index \{[\s\S]*?is_visible\(\)\.unwrap_or\(false\)[\s\S]*?focus_reminder_window\(&window\)/,
  );
  // 单独隐藏持有焦点的窗口时，把焦点转给另一块还可见的提醒窗口
  assert.match(source, /let was_focused = [\s\S]*?is_focused\(\)\.unwrap_or\(false\)/);
  assert.match(source, /pub fn hide_reminder_single\([\s\S]*?was_focused && crate::reminder_session::is_active\(\)/);
  assert.match(source, new RegExp(`${cursorCall}\\(app_handle, &visible_targets\\)`));
  assert.match(source, /focus_reminder_window\(&next\)/);
}

test('Linux 提醒窗口可聚焦，多屏下聚焦最后收敛且隐藏时转移焦点', () => {
  const linuxWindow = read(LINUX_WINDOW_RS);
  assert.match(linuxWindow, /gtk_window\.set_accept_focus\(true\)/);
  assert.match(linuxWindow, /gtk_window\.set_can_focus\(true\)/);
  // linux/window_impl 的 super 指向 linux 模块，定义在 core::window 的函数必须走 crate 路径
  assert.doesNotMatch(linuxWindow, /super::(resolve_focus_index|focus_index_for_cursor)/);
  // 统一 Normal 类型提示，避免 Splashscreen / Utility 被 WM 排除出焦点策略
  assert.doesNotMatch(linuxWindow, /WindowTypeHint::(Splashscreen|Utility)/);
  assert.match(linuxWindow, /WindowTypeHint::Normal/);
  assertMultiscreenLocalEscape(linuxWindow, 'resolve_focus_index', 'focus_index_for_cursor');
});

test('Windows 提醒窗口可聚焦，多屏下聚焦最后收敛且隐藏时转移焦点', () => {
  const windowsWindow = read(WINDOWS_WINDOW_RS);
  assert.match(windowsWindow, /let _ = window\.set_focus\(\);/);
  assertMultiscreenLocalEscape(
    windowsWindow,
    'super::resolve_focus_index',
    'super::focus_index_for_cursor',
  );
});

test('失焦重聚兜底只对当前代次、活跃会话且可见的未聚焦窗口生效', () => {
  const mod = read(WINDOW_MOD_RS);
  assert.match(mod, /static FOCUS_GENERATION: AtomicU64/);
  assert.match(mod, /fn should_refocus\(/);
  // 任意提醒窗口聚焦即视为成功，避免多屏时把焦点抢回主目标屏
  assert.match(mod, /fn any_reminder_window_focused\(/);
  assert.match(mod, /if any_reminder_window_focused\(&app\) \{\s*continue;\s*\}/);
  assert.match(mod, /run_on_main_thread\(move \|\|/);
  assert.match(mod, /REFOCUS_GUARD_TICKS: usize = 10/);
});

test('macOS 全局 Esc 注销在主线程内完成检查与注销，不持锁跨线程等待主线程', () => {
  const commands = read(COMMANDS_RS);
  // 插件内部 unregister 会阻塞等主线程执行，若外面持 std Mutex 再与主线程闭包
  // 里的注销互抢，会形成死锁；因此不再持有外部锁。
  assert.doesNotMatch(commands, /ESC_SHORTCUT_LOCK/);
  assert.match(
    commands,
    /pub\(crate\) fn unregister_escape_shortcut\([^)]*\)\s*\{[\s\S]*?run_on_main_thread\([\s\S]*?is_registered\("Esc"\)[\s\S]*?unregister\("Esc"\)/,
  );
});

test('前端 Linux 与 Windows Esc 只在可见窗口内生效并阻止默认行为', () => {
  const page = read(REMINDER_PAGE_TSX);
  assert.match(page, /const \{ isLinux, isWindows \} = usePlatform\(\);/);
  assert.match(page, /const usesLocalEscape = isLinux \|\| isWindows;/);
  const handler = page.slice(
    page.indexOf('const handleKeyDown = (event: KeyboardEvent) => {'),
    page.indexOf('document.addEventListener("keydown", handleKeyDown);'),
  );
  assert.match(handler, /event\.preventDefault\(\)/);
  assert.match(handler, /lastEscAt\.current < 500/);
  assert.match(handler, /isVisible\(\)/);
  assert.match(handler, /hideWindowAction\("skipped"\)/);
  assert.match(page, /if \(usesLocalEscape\) \{\s*document\.addEventListener\("keydown", handleKeyDown\);\s*\}/);
});
