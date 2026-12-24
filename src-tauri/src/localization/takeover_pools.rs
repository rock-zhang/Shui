//! 手机接管提醒的文案池：九种语言各 4 条，语气宽松（「方便时喝一杯」）。
//!
//! 手机只在「离开电脑 / 锁屏 / 合盖」时接手提醒，用户多半不在水杯旁，
//! 所以远程推送不用到点催办的标准池，改用这里的宽松池。与 Android
//! `ReminderCopy.TAKEOVER_*` 逐条一致，改文案时两端同步。

use super::Locale;

pub fn pool(locale: Locale) -> &'static [&'static str] {
    match locale {
        Locale::Zh => &ZH,
        Locale::ZhTw => &ZH_TW,
        Locale::En => &EN,
        Locale::Es => &ES,
        Locale::Pt => &PT,
        Locale::Ja => &JA,
        Locale::De => &DE,
        Locale::Fr => &FR,
        Locale::Ko => &KO,
    }
}

const ZH: [&str; 4] = [
    "方便时喝一杯，不用赶",
    "回来再喝一杯水也不迟",
    "手边有水的话，记得喝一口",
    "忙完这阵，给身体补杯水",
];

const ZH_TW: [&str; 4] = [
    "方便時喝一杯，不用趕",
    "回來再喝一杯水也不遲",
    "手邊有水就記得喝一口",
    "忙完這陣，給身體補杯水",
];

const EN: [&str; 4] = [
    "Whenever you get a chance, take a sip of water",
    "No rush — have a glass when you’re back",
    "If water is handy, take a quick sip",
    "After this task, grab a glass of water",
];

const ES: [&str; 4] = [
    "Cuando puedas, bebe un poco de agua",
    "Sin prisa: toma un vaso cuando vuelvas",
    "Si tienes agua a mano, da un sorbo",
    "Cuando termines, date un vaso de agua",
];

const PT: [&str; 4] = [
    "Quando puder, beba um pouco de água",
    "Sem pressa: tome um copo quando voltar",
    "Se tiver água por perto, dê um gole",
    "Quando terminar, beba um copo de água",
];

const JA: [&str; 4] = [
    "タイミングが良ければ、水を一口どうぞ",
    "戻ってから一杯でも大丈夫です",
    "お水が手元にあれば、ひと口どうぞ",
    "ひと段落したら、水を一杯飲みましょう",
];

const DE: [&str; 4] = [
    "Trink ein Glas Wasser, wenn es gerade passt",
    "Keine Eile — ein Glas Wasser, wenn du zurück bist",
    "Wenn Wasser in Reichweite ist, nimm einen Schluck",
    "Nach dieser Aufgabe erst mal ein Glas Wasser",
];

const FR: [&str; 4] = [
    "Un verre d’eau quand vous pouvez, sans vous presser",
    "Pas d’urgence : un verre d’eau à votre retour",
    "Si de l’eau est à portée, prenez une gorgée",
    "Une fois cette tâche finie, offrez-vous un verre d’eau",
];

const KO: [&str; 4] = [
    "편할 때 물 한 모금 마셔요",
    "돌아와서 한 잔 마셔도 늦지 않아요",
    "물이 가까이 있으면 한 모금 들이켜요",
    "이 일 끝나면 물 한 잔 챙겨 마셔요",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_locale_has_a_non_empty_pool() {
        for locale in Locale::all() {
            let pool = pool(*locale);
            assert!(!pool.is_empty(), "{locale:?} takeover pool is empty");
            assert!(pool.iter().all(|line| !line.trim().is_empty()));
        }
    }
}
