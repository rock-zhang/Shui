//! 原生侧轻量本地化。
//!
//! 语言偏好由前端写入 Tauri config store 的 `language` 键（见
//! `src/lib/i18n/locales.ts`），取值与前端一致：
//! `"system" | "zh-CN" | "zh-TW" | "en-US" | "es-ES" | "pt-BR" | "ja-JP" | "de-DE" | "fr-FR" | "ko-KR"`。
//! 这里在启动时读取一次并缓存到进程内，之后由 `store://change` 事件在偏好变化时刷新；
//! 托盘标题 / tooltip 在计时器循环里每秒重设、通知在发送时取当前语言，因此切换语言后
//! 无需重启即可生效。
//!
//! 语言清单与前端 `SUPPORTED_LOCALES` 对齐（`Locale::all()`）。词典外置在
//! `src-tauri/locales/{locale}.json`（扁平 key，`{name}` 占位符与前端 i18next 配置
//! 一致，也便于 Crowdin 等翻译平台协作），编译期 `include_str!` 嵌入，首次访问时
//! 解析并固定为 `'static`，因此 [`t`] 保持返回 `&'static str`，调用方零改动。
//! 未命中的 key 回退英文（与前端 fallbackLng 一致），再兜底空串。
//!
//! 归一化规则与前端 `localeFromLanguageTag` 对齐：语言标签按清单前缀匹配（`-` 与
//! `_` 分隔符都接受，`sys-locale` 返回下划线风格），未命中一律英文。
//! 未写入偏好等同于前端的 `"system"` → 检测系统语言；
//! 仅进程内缓存尚未初始化时（`CURRENT`）保留中文首帧兜底，与静态导出的首屏一致。
//!
//! # 新增语言 checklist
//!
//! 1. 新建 `src-tauri/locales/{locale}.json`，key 与 zh-CN 对齐（缺失的回落英文）；
//! 2. 在 [`Locale`] 枚举与 [`Locale::tag`] / [`Locale::all`] 清单中注册；
//! 3. 在 [`load_dict`] 的 `include_str!` 分支加一行；
//! 4. [`reminder_copy_pool`] 提醒文案池补对应语言的四档文案。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;

use tauri::{AppHandle, Listener};
use tauri_plugin_store::StoreExt;

/// 应用支持的语言。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Locale {
    Zh,
    ZhTw,
    En,
    Es,
    Pt,
    Ja,
    De,
    Fr,
    Ko,
}

impl Locale {
    /// config store / 词典文件使用的 BCP 47 标签，与前端 `Locale` 取值一致。
    pub fn tag(self) -> &'static str {
        match self {
            Locale::Zh => "zh-CN",
            Locale::ZhTw => "zh-TW",
            Locale::En => "en-US",
            Locale::Es => "es-ES",
            Locale::Pt => "pt-BR",
            Locale::Ja => "ja-JP",
            Locale::De => "de-DE",
            Locale::Fr => "fr-FR",
            Locale::Ko => "ko-KR",
        }
    }

    /// 支持的语言清单，与前端 `SUPPORTED_LOCALES` 顺序一致。
    pub fn all() -> &'static [Locale] {
        &[
            Locale::Zh,
            Locale::ZhTw,
            Locale::En,
            Locale::Es,
            Locale::Pt,
            Locale::Ja,
            Locale::De,
            Locale::Fr,
            Locale::Ko,
        ]
    }
}

/// config store 中语言偏好的键，与前端 `LANGUAGE_STORE_KEY` 一致。
pub const LANGUAGE_STORE_KEY: &str = "language";
/// config store 中通用配置的键（对象），前端 `patchGeneral` 整体写入。
pub const GENERAL_STORE_KEY: &str = "general";
/// `general` 对象里的提醒语气字段，与前端 `GeneralConfig.reminderTone` 一致。
const TONE_STORE_KEY: &str = "reminderTone";
/// config store 文件名，与 `core::store::settings::store_files::CONFIG` 一致。
const CONFIG_STORE: &str = "config_store.json";

/// 当前语言缓存：0=中文 1=繁中 2=英文 3=西语 4=葡语 5=日语 6=德语 7=法语 8=韩语（0 含未初始化回退态）。
static CURRENT: AtomicU8 = AtomicU8::new(0);

/// 提醒语气：标准 / 打工人。决定通知标题与正文走哪套文案池。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReminderTone {
    Default,
    Office,
}

/// 当前语气缓存：0=标准 1=打工人（0 含未初始化回退态）。
static CURRENT_TONE: AtomicU8 = AtomicU8::new(0);

pub fn current_tone() -> ReminderTone {
    if CURRENT_TONE.load(Ordering::Relaxed) == 1 {
        ReminderTone::Office
    } else {
        ReminderTone::Default
    }
}

fn set_tone(tone: ReminderTone) {
    CURRENT_TONE.store(
        if tone == ReminderTone::Office { 1 } else { 0 },
        Ordering::Relaxed,
    );
}

/// 解析配置里的语气取值：只有 `"office"` 是打工人语气，其它一律标准。
pub fn resolve_tone(value: Option<&str>) -> ReminderTone {
    match value {
        Some(value) if value.eq_ignore_ascii_case("office") => ReminderTone::Office,
        _ => ReminderTone::Default,
    }
}

/// 从 `general` 配置对象解析提醒语气；缺字段 / 类型不对一律标准。
pub fn tone_from_general(general: Option<&serde_json::Value>) -> ReminderTone {
    resolve_tone(
        general
            .and_then(|general| general.get(TONE_STORE_KEY))
            .and_then(|value| value.as_str()),
    )
}

pub fn current_locale() -> Locale {
    match CURRENT.load(Ordering::Relaxed) {
        1 => Locale::ZhTw,
        2 => Locale::En,
        3 => Locale::Es,
        4 => Locale::Pt,
        5 => Locale::Ja,
        6 => Locale::De,
        7 => Locale::Fr,
        8 => Locale::Ko,
        _ => Locale::Zh,
    }
}

fn set_current(locale: Locale) {
    CURRENT.store(
        match locale {
            Locale::Zh => 0,
            Locale::ZhTw => 1,
            Locale::En => 2,
            Locale::Es => 3,
            Locale::Pt => 4,
            Locale::Ja => 5,
            Locale::De => 6,
            Locale::Fr => 7,
            Locale::Ko => 8,
        },
        Ordering::Relaxed,
    );
}

/// 语言标签 → Locale 的前缀匹配表，按声明顺序命中第一个，
/// 与前端 `LOCALE_MATCHERS` 保持同一组前缀。
/// 标签匹配表，顺序敏感：zh 系先列繁体后列简体再列裸 zh（与前端 LOCALE_MATCHERS 一致）。
const TAG_MATCHERS: &[(&str, Locale)] = &[
    ("zh-hant", Locale::ZhTw),
    ("zh-tw", Locale::ZhTw),
    ("zh-hk", Locale::ZhTw),
    ("zh-mo", Locale::ZhTw),
    ("zh-cn", Locale::Zh),
    ("zh-sg", Locale::Zh),
    ("zh-my", Locale::Zh),
    ("zh", Locale::Zh),
    ("en", Locale::En),
    ("es", Locale::Es),
    ("pt", Locale::Pt),
    ("ja", Locale::Ja),
    ("de", Locale::De),
    ("fr", Locale::Fr),
    ("ko", Locale::Ko),
];

/// BCP 47 语言标签归一：按清单前缀匹配（`-` / `_` 分隔符均可），未命中 → 英文。
/// 与前端 `localeFromLanguageTag` 一致，用于系统语言检测与偏好解析。
pub fn locale_from_tag(tag: &str) -> Locale {
    let normalized = tag.to_lowercase().replace('_', "-");
    for (prefix, locale) in TAG_MATCHERS {
        if normalized == *prefix || normalized.starts_with(&format!("{prefix}-")) {
            return *locale;
        }
    }
    Locale::En
}

/// 用 `sys-locale` 取系统语言并归一；读不到则回退中文。
pub fn detect_system_locale() -> Locale {
    match sys_locale::get_locale() {
        Some(tag) => locale_from_tag(&tag),
        None => Locale::Zh,
    }
}

/// 解析 config store 中存储的语言偏好。归一化规则与前端 `localeFromLanguageTag` 一致。
///
/// - `None`（未写入 / 读取失败）与 `"system"` → 检测系统语言（`sys-locale`）；
/// - 任意语言标签：按 [`TAG_MATCHERS`] 前缀匹配，未命中 → 英文。
pub fn resolve_preference(preference: Option<&str>) -> Locale {
    match preference {
        None | Some("system") => detect_system_locale(),
        Some(value) => locale_from_tag(value),
    }
}

fn read_preference(app: &AppHandle) -> Option<String> {
    let store = app.store(CONFIG_STORE).ok()?;
    store.get(LANGUAGE_STORE_KEY)?.as_str().map(str::to_string)
}

fn read_tone(app: &AppHandle) -> ReminderTone {
    let general = app
        .store(CONFIG_STORE)
        .ok()
        .and_then(|store| store.get(GENERAL_STORE_KEY));
    tone_from_general(general.as_ref())
}

/// 启动时初始化：从 config store 读语言偏好，未写入则回退系统语言。
pub fn init(app: &AppHandle) {
    refresh_from_store(app);
}

/// 监听 `store://change`，只在 config store 的 `language` 键变化时刷新缓存。
///
/// 事件负载自带 `value`，所以这里全程不碰 store：插件是持着 store 锁派发事件的，
/// 回读会自锁（原因见 [`apply_preference`]）。
pub fn watch_store_changes(app: &AppHandle) {
    let handle = app.clone();
    handle.listen("store://change", move |event| {
        let Ok(payload) = serde_json::from_str::<serde_json::Value>(event.payload()) else {
            return;
        };
        let path = payload
            .get("path")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        let key = payload
            .get("key")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        if !is_config_store_path(path) {
            return;
        }
        match key {
            LANGUAGE_STORE_KEY => {
                let preference = payload
                    .get("value")
                    .and_then(|value| value.as_str())
                    .map(str::to_string);
                apply_preference(preference.as_deref());
            }
            // 提醒语气写在 `general` 对象里，事件负载自带整个对象，同样不碰 store。
            GENERAL_STORE_KEY => set_tone(tone_from_general(payload.get("value"))),
            _ => {}
        }
    });
}

/// `store://change` 事件里的 store 文件路径是否就是 config store。
/// 其它 store（drink_history 等）也可能带同名键，按文件名过滤一次。
pub fn is_config_store_path(path: &str) -> bool {
    path.ends_with(CONFIG_STORE)
}

/// 用事件负载里带的偏好值直接刷新缓存。
///
/// **不要改成回读 store**：`tauri-plugin-store` 在持有 store 互斥锁的情况下
/// 同步派发 `store://change`（`Store::set` → `StoreInner::set` → `app.emit`），
/// 监听器里再 `app.store(..).get(..)` 就是对同一把非重入锁自锁 —— 该线程永久挂起
/// 并一直占着锁，随后计时线程的 `AppSettings::load_from_store`、设置页的
/// `store.get` 全部堵死（表现为切语言后托盘倒计时冻住、设置页读不出数据）。
/// 事件负载本身已带 `value`，直接用即可，全程不碰 store。
pub fn apply_preference(preference: Option<&str>) {
    set_current(resolve_preference(preference));
}

/// 从 store 读取偏好并刷新缓存，仅用于启动初始化。
///
/// 运行时（`store://change`）必须走 [`apply_preference`]：事件由插件持锁派发，
/// 在这里回读 store 会自锁。
pub fn refresh_from_store(app: &AppHandle) {
    let preference = read_preference(app);
    set_current(resolve_preference(preference.as_deref()));
    set_tone(read_tone(app));
}

// ---------------------------------------------------------------------------
// 词典：外置 JSON 编译期嵌入，解析结果固定为 'static。
// ---------------------------------------------------------------------------

type Dict = HashMap<&'static str, &'static str>;

/// 把字符串泄漏为 'static：词典体量固定（每语言约二十条），一次性泄漏可忽略。
fn leak_str(value: String) -> &'static str {
    Box::leak(value.into_boxed_str())
}

fn load_dict(locale: Locale) -> Dict {
    let raw = match locale {
        Locale::Zh => include_str!("../locales/zh-CN.json"),
        Locale::ZhTw => include_str!("../locales/zh-TW.json"),
        Locale::En => include_str!("../locales/en-US.json"),
        Locale::Es => include_str!("../locales/es-ES.json"),
        Locale::Pt => include_str!("../locales/pt-BR.json"),
        Locale::Ja => include_str!("../locales/ja-JP.json"),
        Locale::De => include_str!("../locales/de-DE.json"),
        Locale::Fr => include_str!("../locales/fr-FR.json"),
        Locale::Ko => include_str!("../locales/ko-KR.json"),
    };
    let map: serde_json::Map<String, serde_json::Value> = serde_json::from_str(raw)
        .unwrap_or_else(|err| panic!("locale dictionary for {tag:?} is invalid: {err}", tag = locale.tag()));
    map.into_iter()
        .map(|(key, value)| {
            let text = value.as_str().unwrap_or_else(|| {
                panic!(
                    "locale dictionary for {tag:?} has a non-string value for {key}",
                    tag = locale.tag()
                )
            });
            (leak_str(key), leak_str(text.to_string()))
        })
        .collect()
}

fn dicts() -> &'static HashMap<Locale, Dict> {
    static DICTS: OnceLock<HashMap<Locale, Dict>> = OnceLock::new();
    DICTS.get_or_init(|| Locale::all().iter().map(|&locale| (locale, load_dict(locale))).collect())
}

/// 按 key 取当前语言的文案。未命中回退英文，再兜底空串。
pub fn t(key: &'static str) -> &'static str {
    t_in(current_locale(), key)
}

/// 按指定语言取文案（便于测试与确定语境）。
pub fn t_in(locale: Locale, key: &'static str) -> &'static str {
    let dicts = dicts();
    dicts
        .get(&locale)
        .and_then(|dict| dict.get(key))
        .or_else(|| dicts.get(&Locale::En).and_then(|dict| dict.get(key)))
        .copied()
        .unwrap_or("")
}

/// 轻量插值：把 `{name}` 占位符替换成给定值，与前端 i18next 配置一致。
pub fn format_message(template: &str, params: &[(&str, String)]) -> String {
    let mut out = template.to_string();
    for (name, value) in params {
        out = out.replace(&format!("{{{name}}}"), value);
    }
    out
}

// ---------------------------------------------------------------------------
// 提醒文案池：按今日完成度分四档，每档 12 条。与 Android ReminderReceiver.kt
// 的 ReminderCopy 逐条对应；改文案时两端要同步。
// ---------------------------------------------------------------------------

const COPY_START_ZH: [&str; 12] = [
    "新的一天从一杯水开始，来一杯吧",
    "刚起步，先喝口水润润嗓子",
    "身体刚开始补水，别停下",
    "现在喝一杯，今天会很轻松",
    "第一杯水永远最值，先从这杯开始",
    "还早，慢慢把节奏建立起来",
    "起身走走，顺便接杯水",
    "提醒一下：该补水了",
    "别等到口渴才喝，现在正好",
    "一小口水也是进步，来吧",
    "给身体开个好头，干杯",
    "先来一杯，给今天开个好头",
];
const COPY_START_EN: [&str; 12] = [
    "Start your day with a glass of water",
    "Just getting started — take a sip",
    "You're rehydrating. Keep it going",
    "A glass now makes the day easier",
    "The first glass counts most. Start here",
    "Plenty of time — build your rhythm",
    "Stand up, stretch, and grab some water",
    "Friendly reminder: time to hydrate",
    "Don't wait for thirst — now is perfect",
    "Every sip counts. Cheers!",
    "Give your body a good start — cheers",
    "Start with one glass and set the tone",
];

const COPY_HALF_ZH: [&str; 12] = [
    "已经四分之一了，继续保持",
    "进度不错，再来一杯稳稳推进",
    "节奏起来了，别断",
    "喝一口，离目标更近一点",
    "身体正在变好，别停下来",
    "这一杯下去，状态会更清醒",
    "补水进行中，保持这个势头",
    "再补几杯，进度会更稳",
    "现在的你比刚起床时更水润了",
    "不必大口，小口多次最有效",
    "继续按节奏来，稳稳的",
    "记得喝水，也记得起身活动",
];
const COPY_HALF_EN: [&str; 12] = [
    "A quarter done — keep it up",
    "Good progress — one more to keep moving",
    "You've found your rhythm. Don't stop",
    "One sip brings you closer",
    "Your body is thanking you. Keep going",
    "This glass will sharpen your focus",
    "Hydrating nicely — hold this pace",
    "A few more and you're on solid ground",
    "You're more hydrated than when you woke up",
    "Small sips, often, work best",
    "Keep the steady pace going",
    "Remember to drink — and to move",
];

const COPY_NEAR_ZH: [&str; 12] = [
    "已经过半，胜利在望",
    "再补几杯，今天就很稳了",
    "势头很好，别松懈",
    "今天的目标越来越近了",
    "继续喝，身体会感谢你",
    "过半的进度，值得再喝一杯",
    "保持住，这个节奏刚刚好",
    "再来一杯，向目标冲刺",
    "你已经比大多数人喝得多了",
    "喝口水，给自己一个小小的奖励",
    "补水过半，状态在线",
    "剩下的交给每一杯水",
];
const COPY_NEAR_EN: [&str; 12] = [
    "Over halfway — the finish is in sight",
    "A few more and today's a win",
    "Great momentum — stay with it",
    "Today's goal is getting closer",
    "Keep drinking — your body will thank you",
    "Past halfway — you've earned another glass",
    "Hold it — this pace is just right",
    "One more, then sprint to the goal",
    "You've had more water than most today",
    "Take a sip — a little reward for yourself",
    "Halfway hydrated and feeling sharp",
    "Let each glass carry you the rest",
];

const COPY_ALMOST_ZH: [&str; 12] = [
    "只差最后几杯，别放弃",
    "快到目标了，一鼓作气",
    "胜利就在眼前，再来一杯",
    "最后冲刺，今天的目标马上达成",
    "已经很接近了，坚持一下",
    "再喝一杯就离目标更近了",
    "收尾阶段，稳稳喝完",
    "今天的你非常自律，继续",
    "最后这一段，交给这杯水",
    "差距不大了，喝完就达标",
    "保持住，马上就能完成目标",
    "再补一杯，今天就算圆满",
];
const COPY_ALMOST_EN: [&str; 12] = [
    "Just a few glasses left — don't quit now",
    "Almost there — give it one last push",
    "Victory in sight — one more glass",
    "Final stretch — today's goal is within reach",
    "So close — hang in there",
    "Another glass brings you even closer",
    "The home stretch — finish strong",
    "You've been so disciplined today. Keep it up",
    "Let this glass carry you through the last stretch",
    "Almost even — finish this and you're there",
    "Hold on — you'll hit your goal any moment",
    "One more and today is complete",
];

const COPY_START_ES: [&str; 12] = [
    "Empieza el día con un vaso de agua",
    "Apenas empiezas: bebe un sorbo",
    "Ya te estás hidratando. Sigue así",
    "Un vaso ahora y el día será más fácil",
    "El primer vaso es el que más cuenta. Empieza aquí",
    "Vas con tiempo: crea tu ritmo poco a poco",
    "Levántate, estírate y sirve un vaso de agua",
    "Recuerda: toca hidratarse",
    "No esperes a tener sed: ahora es el momento",
    "Cada sorbo cuenta. ¡Salud!",
    "Dale un buen comienzo a tu cuerpo. ¡Salud!",
    "Empieza con un vaso y marca el ritmo de hoy",
];

const COPY_HALF_ES: [&str; 12] = [
    "Un cuarto hecho. Sigue así",
    "Buen avance: un vaso más te mantiene en camino",
    "Ya encontraste tu ritmo. No lo cortes",
    "Un sorbo y estás más cerca del objetivo",
    "Tu cuerpo te lo agradece. No pares ahora",
    "Este vaso te ayudará a sentirte más despierto",
    "Hidratándote muy bien: mantén este impulso",
    "Unos vasos más y irás sobre seguro",
    "Estás más hidratado que al despertar",
    "No hace falta beber a tragos: poco y a menudo funciona mejor",
    "Mantén el ritmo constante",
    "Recuerda beber y también moverte",
];

const COPY_NEAR_ES: [&str; 12] = [
    "Más de la mitad: la meta ya se ve",
    "Unos vasos más y el día es un éxito",
    "Buen impulso: no aflojes",
    "El objetivo de hoy está cada vez más cerca",
    "Sigue bebiendo: tu cuerpo te lo agradecerá",
    "Pasaste la mitad: te has ganado otro vaso",
    "Aguanta este ritmo: está justo bien",
    "Un vaso más y esprintas hacia la meta",
    "Hoy has bebido más que la mayoría",
    "Un sorbito: una pequeña recompensa",
    "Más de la mitad hidratado y en plena forma",
    "Deja que cada vaso te lleve hasta el final",
];

const COPY_ALMOST_ES: [&str; 12] = [
    "Quedan unos pocos vasos: no abandones ahora",
    "Casi allí: un último empujón",
    "La meta está a la vista: un vaso más",
    "Tramo final: el objetivo de hoy está al alcance",
    "Tan cerca: aguanta un poco más",
    "Un vaso más te deja aún más cerca",
    "La última recta: remata con fuerza",
    "Hoy has sido muy constante. Sigue así",
    "Deja que este vaso te lleve hasta el final",
    "Casi parejo: termina esto y lo lograste",
    "Aguanta: en un momento cumples el objetivo",
    "Un vaso más y el día está completo",
];

const COPY_START_PT: [&str; 12] = [
    "Comece o dia com um copo de água",
    "Só no comecinho: beba um golinho",
    "Você já está se hidratando. Continue assim",
    "Um copo agora e o dia fica mais leve",
    "O primeiro copo é o que mais conta. Comece aqui",
    "Dá tempo: crie seu ritmo com calma",
    "Levante, alongue e encha um copo de água",
    "Lembrete rápido: hora de se hidratar",
    "Não espere a sede — agora é o momento",
    "Cada golinho conta. Um brinde!",
    "Dê um bom começo para o corpo. Um brinde!",
    "Comece com um copo e dite o ritmo de hoje",
];

const COPY_HALF_PT: [&str; 12] = [
    "Um quarto batido. Continue assim",
    "Bom avanço: mais um copo pra manter o ritmo",
    "Você achou seu ritmo. Não pare agora",
    "Um golinho e você chega mais perto da meta",
    "Seu corpo agradece. Não pare agora",
    "Esse copo vai deixar a mente mais desperta",
    "Hidratando muito bem: mantenha o embalo",
    "Mais alguns copos e você chega com folga",
    "Você está mais hidratado do que ao acordar",
    "Sem exagero: golinhos frequentes funcionam melhor",
    "Mantenha o ritmo constante",
    "Lembre de beber — e também de se mover",
];

const COPY_NEAR_PT: [&str; 12] = [
    "Mais da metade: a meta já está à vista",
    "Mais alguns copos e o dia é um sucesso",
    "Bom embalo: não afrouxe agora",
    "A meta de hoje está cada vez mais perto",
    "Continue bebendo — seu corpo agradece",
    "Passou da metade: você merece mais um copo",
    "Segure esse ritmo: está no ponto certo",
    "Mais um copo e é sprint até a meta",
    "Hoje você bebeu mais que a maioria",
    "Um golinho: uma pequena recompensa",
    "Mais da metade hidratado e em forma",
    "Deixe cada copo te levar até o fim",
];

const COPY_ALMOST_PT: [&str; 12] = [
    "Faltam poucos copos: não desista agora",
    "Quase lá: um último empurrão",
    "A meta está à vista: mais um copo",
    "Reta final: a meta de hoje está ao seu alcance",
    "Tão perto: aguente mais um pouquinho",
    "Mais um copo e você chega ainda mais perto",
    "A última reta: termine com força",
    "Hoje você foi muito disciplinado. Continue assim",
    "Deixe esse copo te levar pela última reta",
    "Quase empatando: termine e a meta é sua",
    "Resista: em instantes você cumpre a meta",
    "Mais um copo e o dia está completo",
];

/// 取某语言、某档位的提醒文案池。bucket: 0=START, 1=HALF, 2=NEAR, 3=ALMOST。
/// 新增语言的提醒文案池放 copy_pools/ 模块（zh/en/es/pt 仍在本文件内）。
mod copy_pools;
/// 打工人语气（Workday voice）的文案池；九种语言各一套。
mod office_pools;
/// 手机接管提醒的文案池（宽松语气，九种语言各一套）。
mod takeover_pools;

/// 按当前语气取某语言、某档位的提醒文案池。
pub fn reminder_copy_pool(locale: Locale, bucket: usize) -> &'static [&'static str] {
    reminder_copy_pool_for(locale, bucket, current_tone())
}

/// 指定语气取文案池：office 且该语言有 office 池时用 office 池，否则回退标准池。
pub fn reminder_copy_pool_for(
    locale: Locale,
    bucket: usize,
    tone: ReminderTone,
) -> &'static [&'static str] {
    if tone == ReminderTone::Office {
        if let Some(pool) = office_pools::pool(locale, bucket) {
            return pool;
        }
    }
    default_copy_pool(locale, bucket)
}

/// 标准语气的提醒文案池（不随配置变化）。
fn default_copy_pool(locale: Locale, bucket: usize) -> &'static [&'static str] {
    match (locale, bucket) {
        (Locale::Zh, 0) => &COPY_START_ZH,
        (Locale::En, 0) => &COPY_START_EN,
        (Locale::Es, 0) => &COPY_START_ES,
        (Locale::Pt, 0) => &COPY_START_PT,
        (Locale::ZhTw, 0) => &copy_pools::zh_tw::START,
        (Locale::Ja, 0) => &copy_pools::ja_jp::START,
        (Locale::De, 0) => &copy_pools::de_de::START,
        (Locale::Fr, 0) => &copy_pools::fr_fr::START,
        (Locale::Ko, 0) => &copy_pools::ko_kr::START,
        (Locale::Zh, 1) => &COPY_HALF_ZH,
        (Locale::En, 1) => &COPY_HALF_EN,
        (Locale::Es, 1) => &COPY_HALF_ES,
        (Locale::Pt, 1) => &COPY_HALF_PT,
        (Locale::ZhTw, 1) => &copy_pools::zh_tw::HALF,
        (Locale::Ja, 1) => &copy_pools::ja_jp::HALF,
        (Locale::De, 1) => &copy_pools::de_de::HALF,
        (Locale::Fr, 1) => &copy_pools::fr_fr::HALF,
        (Locale::Ko, 1) => &copy_pools::ko_kr::HALF,
        (Locale::Zh, 2) => &COPY_NEAR_ZH,
        (Locale::En, 2) => &COPY_NEAR_EN,
        (Locale::Es, 2) => &COPY_NEAR_ES,
        (Locale::Pt, 2) => &COPY_NEAR_PT,
        (Locale::ZhTw, 2) => &copy_pools::zh_tw::NEAR,
        (Locale::Ja, 2) => &copy_pools::ja_jp::NEAR,
        (Locale::De, 2) => &copy_pools::de_de::NEAR,
        (Locale::Fr, 2) => &copy_pools::fr_fr::NEAR,
        (Locale::Ko, 2) => &copy_pools::ko_kr::NEAR,
        (Locale::Zh, 3) => &COPY_ALMOST_ZH,
        (Locale::En, 3) => &COPY_ALMOST_EN,
        (Locale::Es, 3) => &COPY_ALMOST_ES,
        (Locale::Pt, 3) => &COPY_ALMOST_PT,
        (Locale::ZhTw, 3) => &copy_pools::zh_tw::ALMOST,
        (Locale::Ja, 3) => &copy_pools::ja_jp::ALMOST,
        (Locale::De, 3) => &copy_pools::de_de::ALMOST,
        (Locale::Fr, 3) => &copy_pools::fr_fr::ALMOST,
        (Locale::Ko, 3) => &copy_pools::ko_kr::ALMOST,
        _ => &COPY_START_ZH,
    }
}

/// 手机接管提醒的文案池：宽松的「方便时喝一杯」，与 Android 同一套。
pub fn takeover_copy_pool(locale: Locale) -> &'static [&'static str] {
    takeover_pools::pool(locale)
}

/// 手机接管提醒的标题（九种语言见各 locale 的 `notification.takeover.title`）。
pub fn takeover_title() -> &'static str {
    t("notification.takeover.title")
}

/// 提醒通知的标题：按当前语言与语气取；九种语言都有 office 标题。
pub fn reminder_title() -> &'static str {
    reminder_title_for(current_locale(), current_tone())
}

/// 指定语言与语气取提醒标题。
pub fn reminder_title_for(locale: Locale, tone: ReminderTone) -> &'static str {
    if tone == ReminderTone::Office {
        if let Some(title) = office_pools::title(locale) {
            return title;
        }
    }
    t_in(locale, "notification.title")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_from_tag_normalizes_zh_vs_others() {
        assert_eq!(locale_from_tag("zh-CN"), Locale::Zh);
        assert_eq!(locale_from_tag("zh"), Locale::Zh);
        assert_eq!(locale_from_tag("zh_Hans_CN"), Locale::Zh);
        assert_eq!(locale_from_tag("ZH-tw"), Locale::ZhTw);
        assert_eq!(locale_from_tag("en-US"), Locale::En);
        assert_eq!(locale_from_tag("fr-FR"), Locale::Fr);
        assert_eq!(locale_from_tag("es-419"), Locale::Es);
        assert_eq!(locale_from_tag("es_MX"), Locale::Es);
        assert_eq!(locale_from_tag("pt-PT"), Locale::Pt);
        assert_eq!(locale_from_tag("pt_BR"), Locale::Pt);
        // zh 系：繁体区命中繁中，简体区/裸 zh 命中简中，其余 zh 变体归简中兜底。
        assert_eq!(locale_from_tag("zh-TW"), Locale::ZhTw);
        assert_eq!(locale_from_tag("zh_Hant_TW"), Locale::ZhTw);
        assert_eq!(locale_from_tag("zh-HK"), Locale::ZhTw);
        assert_eq!(locale_from_tag("zh-CN"), Locale::Zh);
        assert_eq!(locale_from_tag("zh-Hans"), Locale::Zh);
        assert_eq!(locale_from_tag("zh-SG"), Locale::Zh);
        assert_eq!(locale_from_tag("ja-JP"), Locale::Ja);
        assert_eq!(locale_from_tag("ja_JP"), Locale::Ja);
        assert_eq!(locale_from_tag("de-AT"), Locale::De);
        assert_eq!(locale_from_tag("fr-CA"), Locale::Fr);
        assert_eq!(locale_from_tag("ko-KR"), Locale::Ko);
        assert_eq!(locale_from_tag("ko_KR"), Locale::Ko);
        // "pt" 前缀命中巴葡清单（pt-PT 也归一到 pt-BR），与前端匹配表一致。
        // "zha"（壮语）不应被 zh 前缀误吞，与前端匹配表一致。
        assert_eq!(locale_from_tag("zha-CN"), Locale::En);
        assert_eq!(locale_from_tag(""), Locale::En);
    }

    #[test]
    fn resolves_explicit_preferences() {
        assert_eq!(resolve_preference(Some("zh-CN")), Locale::Zh);
        assert_eq!(resolve_preference(Some("zh")), Locale::Zh);
        assert_eq!(resolve_preference(Some("zh-Hans-CN")), Locale::Zh);
        assert_eq!(resolve_preference(Some("zh_Hans_CN")), Locale::Zh);
        assert_eq!(resolve_preference(Some("en-US")), Locale::En);
        assert_eq!(resolve_preference(Some("en")), Locale::En);
        // 标准支持值直接命中；非标准标签与非法值按清单前缀归一，与前端 localeFromLanguageTag 一致。
        assert_eq!(resolve_preference(Some("fr-FR")), Locale::Fr);
        assert_eq!(resolve_preference(Some("not-a-language")), Locale::En);
    }

    #[test]
    fn missing_preference_falls_back_to_system_locale() {
        // 未写入偏好等价于前端 "system"：英文系统新用户的托盘/通知也应是英文。
        assert_eq!(resolve_preference(None), detect_system_locale());
        assert_eq!(resolve_preference(Some("system")), detect_system_locale());
    }

    #[test]
    fn system_preference_uses_detected_locale() {
        // "system" 的结果必须是一个合法 Locale（具体值取决于测试机系统语言）。
        let locale = resolve_preference(Some("system"));
        assert!(locale == Locale::Zh || locale == Locale::En);
        assert_eq!(locale, detect_system_locale());
    }

    #[test]
    fn locale_manifest_matches_frontend() {
        // 清单与前端 SUPPORTED_LOCALES 一致，新增语言时两端要同步。
        assert_eq!(
            Locale::all(),
            &[
                Locale::Zh,
                Locale::ZhTw,
                Locale::En,
                Locale::Es,
                Locale::Pt,
                Locale::Ja,
                Locale::De,
                Locale::Fr,
                Locale::Ko
            ]
        );
        assert_eq!(Locale::Zh.tag(), "zh-CN");
        assert_eq!(Locale::ZhTw.tag(), "zh-TW");
        assert_eq!(Locale::En.tag(), "en-US");
        assert_eq!(Locale::Es.tag(), "es-ES");
        assert_eq!(Locale::Pt.tag(), "pt-BR");
        assert_eq!(Locale::Ja.tag(), "ja-JP");
        assert_eq!(Locale::De.tag(), "de-DE");
        assert_eq!(Locale::Fr.tag(), "fr-FR");
        assert_eq!(Locale::Ko.tag(), "ko-KR");
    }

    #[test]
    fn t_returns_both_languages_for_key_copy() {
        assert_eq!(t_in(Locale::Zh, "notification.title"), "该喝水啦");
        assert_eq!(t_in(Locale::En, "notification.title"), "Time for a drink");
        assert_eq!(t_in(Locale::Zh, "status.paused.title"), "已暂停");
        assert_eq!(t_in(Locale::En, "status.paused.title"), "Paused");
        assert_eq!(t_in(Locale::Zh, "tray.whitelist_paused.tooltip"), "白名单应用前台运行中");
        assert_eq!(
            t_in(Locale::En, "tray.whitelist_paused.tooltip"),
            "Whitelisted app is in the foreground"
        );
        assert_eq!(t_in(Locale::Zh, "notification.skip_action"), "稍后再说");
        assert_eq!(t_in(Locale::En, "notification.skip_action"), "Later");
    }

    #[test]
    fn t_returns_empty_for_unknown_key() {
        // 词典完全缺失的 key 两层兜底都落空，返回空串。
        assert_eq!(t_in(Locale::En, "definitely.missing.key"), "");
        assert_eq!(t_in(Locale::Zh, "definitely.missing.key"), "");
    }

    #[test]
    fn fallback_locale_is_zh_before_init() {
        // 未调用 init 时（含单元测试环境）必须回退中文，与前端首帧一致。
        assert_eq!(current_locale(), Locale::Zh);
        assert_eq!(t("notification.title"), "该喝水啦");
    }

    #[test]
    fn format_message_replaces_named_placeholders() {
        let out = format_message(
            t_in(Locale::Zh, "notification.progress"),
            &[
                ("total", "300".into()),
                ("goal", "1000".into()),
                ("percent", "30".into()),
            ],
        );
        assert_eq!(out, "已喝 300 / 1000ml · 30%");
        assert_eq!(
            format_message(
                t_in(Locale::En, "notification.progress_no_goal"),
                &[("total", "250".into())]
            ),
            "250ml today"
        );
    }

    #[test]
    fn config_store_path_matching() {
        assert!(is_config_store_path(
            "/Users/me/Library/Application Support/com.shui.app/config_store.json"
        ));
        assert!(is_config_store_path("config_store.json"));
        // 其它 store 即使写了同名 language 键也不该触发刷新。
        assert!(!is_config_store_path(
            "/Users/me/Library/Application Support/com.shui.app/drink_history_store.json"
        ));
        assert!(!is_config_store_path(""));
    }

    #[test]
    fn copy_pools_have_matching_buckets_in_both_languages() {
        for bucket in 0..4 {
            for locale in [
                Locale::Zh,
                Locale::ZhTw,
                Locale::En,
                Locale::Es,
                Locale::Pt,
                Locale::Ja,
                Locale::De,
                Locale::Fr,
                Locale::Ko,
            ] {
                let pool = reminder_copy_pool(locale, bucket);
                assert_eq!(pool.len(), 12);
            }
            let zh = reminder_copy_pool(Locale::Zh, bucket);
            let en = reminder_copy_pool(Locale::En, bucket);
            assert_ne!(zh[0], en[0]);
        }
        assert_eq!(reminder_copy_pool(Locale::Zh, 0)[0], "新的一天从一杯水开始，来一杯吧");
        assert_eq!(
            reminder_copy_pool(Locale::En, 0)[0],
            "Start your day with a glass of water"
        );
        assert_eq!(
            reminder_copy_pool(Locale::Es, 0)[0],
            "Empieza el día con un vaso de agua"
        );
        assert_eq!(
            reminder_copy_pool(Locale::Pt, 0)[0],
            "Comece o dia com um copo de água"
        );
    }

    #[test]
    fn office_tone_pools_exist_for_every_locale() {
        let locales = [
            Locale::Zh,
            Locale::ZhTw,
            Locale::En,
            Locale::Es,
            Locale::Pt,
            Locale::Ja,
            Locale::De,
            Locale::Fr,
            Locale::Ko,
        ];
        for locale in locales {
            for bucket in 0..4 {
                let office = reminder_copy_pool_for(locale, bucket, ReminderTone::Office);
                let default = reminder_copy_pool_for(locale, bucket, ReminderTone::Default);
                assert_eq!(office.len(), 12, "{locale:?} bucket {bucket}");
                // 每档都是独立写的一套文案，不是把标准池原样抄过来。
                assert_ne!(office[0], default[0], "{locale:?} bucket {bucket}");
                // 同一条池里不要有重复文案。
                for (i, line) in office.iter().enumerate() {
                    assert!(!line.is_empty());
                    assert!(
                        !office[..i].contains(line),
                        "duplicate office copy for {locale:?} bucket {bucket}: {line}"
                    );
                }
            }
        }
        // 抽查各语言 office 池的口吻差异（第 0 档第 0 条）。
        assert_eq!(
            reminder_copy_pool_for(Locale::Zh, 0, ReminderTone::Office)[0],
            "开工先来一杯，状态马上到位"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::En, 0, ReminderTone::Office)[0],
            "Start the workday with a glass of water"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::Es, 0, ReminderTone::Office)[0],
            "Empieza la jornada con un vaso de agua"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::Pt, 0, ReminderTone::Office)[0],
            "Comece o expediente com um copo de água"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::Ja, 0, ReminderTone::Office)[0],
            "出社したらまず一杯、水を飲みましょう"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::De, 0, ReminderTone::Office)[0],
            "Starten Sie den Arbeitstag mit einem Glas Wasser"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::Fr, 0, ReminderTone::Office)[0],
            "Commencez la journée de travail avec un verre d'eau"
        );
        assert_eq!(
            reminder_copy_pool_for(Locale::Ko, 0, ReminderTone::Office)[0],
            "출근했으면 물 한 잔부터 시작해요"
        );
    }

    #[test]
    fn office_tone_title_and_resolution() {
        assert_eq!(reminder_title_for(Locale::Zh, ReminderTone::Default), "该喝水啦");
        assert_eq!(reminder_title_for(Locale::En, ReminderTone::Default), "Time for a drink");
        assert_eq!(reminder_title_for(Locale::Zh, ReminderTone::Office), "喝水时间到");
        assert_eq!(reminder_title_for(Locale::ZhTw, ReminderTone::Office), "喝水時間到");
        assert_eq!(reminder_title_for(Locale::En, ReminderTone::Office), "Water break");
        assert_eq!(reminder_title_for(Locale::Es, ReminderTone::Office), "Pausa de agua");
        assert_eq!(reminder_title_for(Locale::Pt, ReminderTone::Office), "Pausa para a água");
        assert_eq!(reminder_title_for(Locale::Ja, ReminderTone::Office), "水分補給タイム");
        assert_eq!(reminder_title_for(Locale::De, ReminderTone::Office), "Wasserpause");
        assert_eq!(reminder_title_for(Locale::Fr, ReminderTone::Office), "Pause hydratation");
        assert_eq!(reminder_title_for(Locale::Ko, ReminderTone::Office), "수분 충전 타임");
        // 每种语言的 office 标题都不同于标准标题。
        for locale in [
            Locale::Zh,
            Locale::ZhTw,
            Locale::En,
            Locale::Es,
            Locale::Pt,
            Locale::Ja,
            Locale::De,
            Locale::Fr,
            Locale::Ko,
        ] {
            assert_ne!(
                reminder_title_for(locale, ReminderTone::Office),
                reminder_title_for(locale, ReminderTone::Default),
                "{locale:?}"
            );
        }
        assert_eq!(resolve_tone(Some("office")), ReminderTone::Office);
        assert_eq!(resolve_tone(Some("default")), ReminderTone::Default);
        assert_eq!(resolve_tone(None), ReminderTone::Default);
        assert_eq!(
            tone_from_general(Some(&serde_json::json!({ "reminderTone": "office" }))),
            ReminderTone::Office
        );
        // 旧配置没有该字段 / 类型不对 → 标准语气。
        assert_eq!(
            tone_from_general(Some(&serde_json::json!({ "quietEnabled": true }))),
            ReminderTone::Default
        );
        assert_eq!(tone_from_general(None), ReminderTone::Default);
    }
}
