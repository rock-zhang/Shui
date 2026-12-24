package com.shui.app

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * 原生侧本地化：语言偏好解析 + 通知文案池。
 *
 * 语言清单与前端 `SUPPORTED_LOCALES` 一致（[AppLocale.SUPPORTED]）；文案采用
 * 「英文兜底 + 逐语言覆写」词典结构，与前端 i18next（fallbackLng=英文）、
 * Rust localization.rs（locales 目录下按语言的词典文件）同构。新增语言 checklist：
 *
 * 1. [AppLocale.SUPPORTED] 与 [AppLocale.MATCHERS] 加一项；
 * 2. [AppStrings.overrides] 加一份该语言的词典（未覆盖的 key 自动落英文兜底）；
 * 3. [ReminderCopy.pools] 补该语言的四档文案池。
 *
 * 偏好来源与前端保持一致：Tauri plugin-store 的 config_store.json 中 `language`
 * 键（前端 I18nProvider.persistPreference 写入）。不使用 Android 资源目录的
 * values-zh / values-en 自动切换，因为 App 内语言偏好可能与系统语言不同，
 * 强行改 WebView 的 Configuration 风险更大；全部在代码内按归一化后的 locale
 * 选文案，行为可控且不影响 Tauri 的前端渲染。
 */
internal object AppLocale {
    /** 支持的语言清单，与前端 SUPPORTED_LOCALES 一致，顺序即语言选择器展示顺序。 */
    val SUPPORTED = listOf("zh-CN", "zh-TW", "en-US", "es-ES", "pt-BR", "ja-JP", "de-DE", "fr-FR", "ko-KR")

    /** 清单外的语言标签（含系统语言）统一兜底英文，与前端 DEFAULT_LOCALE 一致。 */
    const val DEFAULT = "en-US"

    /**
     * 语言标签 → 应用语言匹配表，按声明顺序命中第一个；与前端 LOCALE_MATCHERS 同前缀。
     * 顺序敏感：zh 系必须先繁体（hant/tw/hk/mo）再简体（cn/sg/my）最后裸 zh，
     * 否则 zh-TW 会被靠前的 zh 规则抢先归一到 zh-CN。
     */
    private val MATCHERS = listOf(
        "zh-hant" to "zh-TW",
        "zh-tw" to "zh-TW",
        "zh-hk" to "zh-TW",
        "zh-mo" to "zh-TW",
        "zh-cn" to "zh-CN",
        "zh-sg" to "zh-CN",
        "zh-my" to "zh-CN",
        "zh" to "zh-CN",
        "en" to "en-US",
        "es" to "es-ES",
        "pt" to "pt-BR",
        "ja" to "ja-JP",
        "de" to "de-DE",
        "fr" to "fr-FR",
        "ko" to "ko-KR"
    )

    /** BCP 47 标签归一：`-` / `_` 分隔符均可，按前缀匹配清单，未命中落英文。 */
    fun normalize(tag: String): String {
        val text = tag.lowercase().replace('_', '-')
        for ((prefix, locale) in MATCHERS) {
            if (text == prefix || text.startsWith("$prefix-")) return locale
        }
        return DEFAULT
    }

    /** 读取并归一化语言偏好；未写入或 "system" 都跟随 Locale.getDefault()。 */
    fun current(context: Context): String {
        val pref = readPreference(context)
        val tag = when {
            // 未写入偏好时前端就是「跟随系统」（I18nProvider 默认 system），
            // 这里必须直接取系统语言。曾把未写入归一成字符串 "system" 再判断，
            // 它不以 zh 开头，结果中文系统上原生通知全是英文。
            pref.isNullOrBlank() || pref.equals("system", ignoreCase = true) ->
                Locale.getDefault().language.ifBlank { DEFAULT }
            else -> pref
        }
        return normalize(tag)
    }

    fun isEnglish(context: Context): Boolean = current(context) == DEFAULT

    /**
     * 直接读 Tauri config store 的落盘文件（与前端同一个文件）。
     * 读不到时返回 null，交由 current() 回落到 "system"（与前端默认偏好一致）。
     * tauri_plugin_store 的 store 文件是普通 JSON 对象，键即 set 时用的 key。
     */
    private fun readPreference(context: Context): String? = try {
        when (val value = readConfig(context)?.opt("language")) {
            is String -> value
            else -> null
        }
    } catch (_: Exception) {
        null
    }

    /**
     * 提醒语气偏好：config_store.json 的 `general.reminderTone`。
     * 只有 "office" 是打工人语气，缺字段 / 读取失败都回退 "default"（与 Rust resolve_tone 一致）。
     */
    fun reminderTone(context: Context): String = try {
        readConfig(context)
            ?.optJSONObject("general")
            ?.optString("reminderTone")
            ?.takeIf { it == "office" || it == "default" }
            ?: "default"
    } catch (_: Exception) {
        "default"
    }

    /** 读整个 config_store.json；文件缺失或损坏返回 null。 */
    private fun readConfig(context: Context): JSONObject? = try {
        JSONObject(File(context.dataDir, "config_store.json").readText())
    } catch (_: Exception) {
        null
    }
}

/** 通知相关的固定文案：英文兜底词典 + 逐语言覆写，新增语言无需改任何函数。 */
internal object AppStrings {
    /** 英文兜底。key 为本地约定；{name} 占位符与前端 i18next、Rust format_message 同风格。 */
    private val en = mapOf(
        "channel.name.sound" to "Water Reminder",
        "channel.name.silent" to "Water Reminder (Silent)",
        "channel.desc.sound" to "Timed water reminders — log a glass right from the notification.",
        "channel.desc.silent" to "Reminder sound is off: you'll still be reminded, just without sound.",
        "reminder.title" to "Time to hydrate",
        "notification.takeover.title" to "A glass when you can",
        "notification.takeover.pause" to "Pause 1h",
        "goal.title" to "Daily goal reached",
        "goal.text" to "You've had {total}ml / {goal}ml goal. That's all for today's reminders.",
        // ── 桌面小组件 ──
        "widget.today" to "Today",
        "widget.goal" to "Goal {goal}ml",
        "widget.next" to "Next at {time}",
        "widget.remaining" to "{left}ml left",
        "widget.streak" to "{days}-day streak",
        "notification.streak" to "{days}-day streak",
        "goal.text.streak" to "You've had {total}ml / {goal}ml goal. {streak}-day streak.",
        "widget.done" to "Done",
        "widget.paused" to "Paused",
        "widget.set_goal" to "Set a daily goal first",
        // ── 原生报错 ──
        // 这些字符串会经 invoke.reject 原样冒到前端 Toast。过去只有标题走
        // AppLocale、详情是硬编码中文，英文界面会出现「英文标题 + 中文详情」。
        "share.chooser.title" to "Share Shui file",
        "share.file.missing" to "The file to share does not exist.",
        "share.failed" to "Sharing failed. Try again or use Export instead.",
        "picker.open.failed" to "Could not open the system file picker.",
        "file.read.failed" to "Could not read the selected file.",
        "import.failed" to "Import failed. The file may be damaged or not a Shui backup.",
        "notification.send.failed" to "Could not send the notification. Check notification permission.",
        "goal.invalid" to "The goal value is invalid, so the goal notification was not created.",
        "goal.send.failed" to "Could not send the goal notification. Check notification permission.",
        "autostart.open.failed" to "Could not open autostart settings. Go to System settings → Apps manually.",
        "app.settings.open.failed" to "Could not open app settings.",
    )

    /** 逐语言覆写；新增语言加一份 map，未覆盖的 key 自动落英文兜底。 */
    private val overrides = mapOf(
        "zh-CN" to mapOf(
            "channel.name.sound" to "喝水提醒",
            "channel.name.silent" to "喝水提醒（静音）",
            "channel.desc.sound" to "定时喝水提醒，可直接在通知里记一杯水",
            "channel.desc.silent" to "已关闭提醒音效：照常提醒，但不发出声音",
            "reminder.title" to "该喝水啦",
            "notification.takeover.title" to "方便时喝一杯",
            "notification.takeover.pause" to "暂停1小时",
            "goal.title" to "今日目标已完成",
            "goal.text" to "已喝 {total}ml / 目标 {goal}ml，今天的提醒就到这里",
            "widget.today" to "今日",
            "widget.goal" to "目标 {goal}ml",
            "widget.next" to "下一杯 {time}",
            "widget.remaining" to "还差 {left}ml",
            "widget.streak" to "连续 {days} 天",
            "notification.streak" to "连续 {days} 天",
            "goal.text.streak" to "已喝 {total}ml / 目标 {goal}ml，连续达标 {streak} 天",
            "widget.done" to "已达成",
            "widget.paused" to "已暂停",
            "widget.set_goal" to "先设置每日目标",
            "share.chooser.title" to "分享 Shui 文件",
            "share.file.missing" to "要分享的文件不存在",
            "share.failed" to "分享失败，请重试或改用导出",
            "picker.open.failed" to "无法打开系统文件选择器",
            "file.read.failed" to "无法读取所选文件",
            "import.failed" to "读取备份失败，文件可能已损坏或不是 Shui 的备份",
            "notification.send.failed" to "发送通知失败，请检查通知权限",
            "goal.invalid" to "目标值无效，无法生成达标通知",
            "goal.send.failed" to "发送达标通知失败，请检查通知权限",
            "autostart.open.failed" to "无法打开自启动设置，请手动进入系统设置 → 应用",
            "app.settings.open.failed" to "无法打开应用设置",
        ),
        "zh-TW" to mapOf(
            "channel.name.sound" to "喝水提醒",
            "channel.name.silent" to "喝水提醒（靜音）",
            "channel.desc.sound" to "定時喝水提醒，可直接在通知裡記一杯水",
            "channel.desc.silent" to "已關閉提醒音效：照常提醒，但不發出聲音",
            "reminder.title" to "該喝水囉",
            "notification.takeover.title" to "方便時喝一杯",
            "notification.takeover.pause" to "暫停1小時",
            "goal.title" to "今日目標已完成",
            "goal.text" to "已喝 {total}ml / 目標 {goal}ml，今天的提醒就到這裡",
            "widget.today" to "今日",
            "widget.goal" to "目標 {goal}ml",
            "widget.next" to "下一杯 {time}",
            "widget.remaining" to "還差 {left}ml",
            "widget.streak" to "連續 {days} 天",
            "notification.streak" to "連續 {days} 天",
            "goal.text.streak" to "已喝 {total}ml / 目標 {goal}ml，連續達標 {streak} 天",
            "widget.done" to "已達成",
            "widget.paused" to "已暫停",
            "widget.set_goal" to "先設定每日目標",
            "share.chooser.title" to "分享 Shui 檔案",
            "share.file.missing" to "要分享的檔案不存在",
            "share.failed" to "分享失敗，請重試或改用匯出",
            "picker.open.failed" to "無法開啟系統檔案選擇器",
            "file.read.failed" to "無法讀取所選檔案",
            "import.failed" to "讀取備份失敗，檔案可能已損壞或不是 Shui 的備份",
            "notification.send.failed" to "傳送通知失敗，請檢查通知權限",
            "goal.invalid" to "目標值無效，無法產生達標通知",
            "goal.send.failed" to "傳送達標通知失敗，請檢查通知權限",
            "autostart.open.failed" to "無法開啟自動啟動設定，請手動前往系統設定 → 應用程式",
            "app.settings.open.failed" to "無法開啟應用程式設定",
        ),
        "es-ES" to mapOf(
            "channel.name.sound" to "Recordatorio de agua",
            "channel.name.silent" to "Recordatorio de agua (silencioso)",
            "channel.desc.sound" to "Recordatorios de agua con hora fija: registra un vaso desde la propia notificación.",
            "channel.desc.silent" to "Sonido del recordatorio apagado: seguirás recibiendo avisos, solo que sin sonido.",
            "reminder.title" to "Toca beber agua",
            "notification.takeover.title" to "Un vaso cuando puedas",
            "notification.takeover.pause" to "Pausar 1 h",
            "goal.title" to "Objetivo diario alcanzado",
            "goal.text" to "Has bebido {total}ml / {goal}ml del objetivo. Los recordatorios de hoy terminan aquí.",
            "widget.today" to "Hoy",
            "widget.goal" to "Meta {goal}ml",
            "widget.next" to "Próxima a las {time}",
            "widget.remaining" to "Faltan {left}ml",
            "widget.streak" to "{days} días seguidos",
            "notification.streak" to "{days} días seguidos",
            "goal.text.streak" to "Has bebido {total}ml de {goal}ml. Racha de {streak} días.",
            "widget.done" to "Completado",
            "widget.paused" to "En pausa",
            "widget.set_goal" to "Configura primero una meta diaria",
            "share.chooser.title" to "Compartir archivo de Shui",
            "share.file.missing" to "El archivo para compartir no existe.",
            "share.failed" to "No se pudo compartir. Inténtalo de nuevo o usa Exportar.",
            "picker.open.failed" to "No se pudo abrir el selector de archivos del sistema.",
            "file.read.failed" to "No se pudo leer el archivo seleccionado.",
            "import.failed" to "No se pudo importar. El archivo puede estar dañado o no es una copia de Shui.",
            "notification.send.failed" to "No se pudo enviar la notificación. Revisa el permiso de notificaciones.",
            "goal.invalid" to "El valor del objetivo no es válido, así que no se creó la notificación de objetivo.",
            "goal.send.failed" to "No se pudo enviar la notificación de objetivo. Revisa el permiso de notificaciones.",
            "autostart.open.failed" to "No se pudo abrir los ajustes de inicio automático. Ve a mano a Ajustes del sistema → Apps.",
            "app.settings.open.failed" to "No se pudo abrir los ajustes de la app.",
        ),
        "pt-BR" to mapOf(
            "channel.name.sound" to "Lembrete de água",
            "channel.name.silent" to "Lembrete de água (silencioso)",
            "channel.desc.sound" to "Lembretes de água com hora fixa: registre um copo direto pela notificação.",
            "channel.desc.silent" to "Som do lembrete desativado: você continua sendo avisado, só sem som.",
            "reminder.title" to "Hora de beber água",
            "notification.takeover.title" to "Um copo quando puder",
            "notification.takeover.pause" to "Pausar 1 h",
            "goal.title" to "Meta diária alcançada",
            "goal.text" to "Você bebeu {total}ml / {goal}ml da meta. Os lembretes de hoje terminam aqui.",
            "widget.today" to "Hoje",
            "widget.goal" to "Meta {goal}ml",
            "widget.next" to "Próximo às {time}",
            "widget.remaining" to "Faltam {left}ml",
            "widget.streak" to "{days} dias seguidos",
            "notification.streak" to "{days} dias seguidos",
            "goal.text.streak" to "Você bebeu {total}ml de {goal}ml. Sequência de {streak} dias.",
            "widget.done" to "Concluído",
            "widget.paused" to "Pausado",
            "widget.set_goal" to "Defina primeiro uma meta diária",
            "share.chooser.title" to "Compartilhar arquivo do Shui",
            "share.file.missing" to "O arquivo para compartilhar não existe.",
            "share.failed" to "Falha ao compartilhar. Tente de novo ou use Exportar.",
            "picker.open.failed" to "Não foi possível abrir o seletor de arquivos do sistema.",
            "file.read.failed" to "Não foi possível ler o arquivo selecionado.",
            "import.failed" to "Falha na importação. O arquivo pode estar danificado ou não é um backup do Shui.",
            "notification.send.failed" to "Não foi possível enviar a notificação. Verifique a permissão de notificações.",
            "goal.invalid" to "O valor da meta é inválido, então a notificação de meta não foi criada.",
            "goal.send.failed" to "Não foi possível enviar a notificação de meta. Verifique a permissão de notificações.",
            "autostart.open.failed" to "Não foi possível abrir as configurações de início automático. Vá manualmente em Ajustes do sistema → Apps.",
            "app.settings.open.failed" to "Não foi possível abrir as configurações do app.",
        ),
        "ja-JP" to mapOf(
            "channel.name.sound" to "水分補給リマインダー",
            "channel.name.silent" to "水分補給リマインダー（サイレント）",
            "channel.desc.sound" to "定時の水分補給リマインダー。通知から直接一杯を記録できます",
            "channel.desc.silent" to "サウンドはオフ：通常どおり通知されますが、音は鳴りません",
            "reminder.title" to "お水の時間です",
            "notification.takeover.title" to "都合のいいときに一杯",
            "notification.takeover.pause" to "1時間一時停止",
            "goal.title" to "今日の目標を達成しました",
            "goal.text" to "{total}ml / 目標 {goal}ml を達成。今日のリマインダーはここまで",
            "widget.today" to "今日",
            "widget.goal" to "目標 {goal}ml",
            "widget.next" to "次の一杯 {time}",
            "widget.remaining" to "あと {left}ml",
            "widget.streak" to "{days}日連続",
            "notification.streak" to "{days}日連続",
            "goal.text.streak" to "{goal}ml の目標に対して {total}ml 飲みました。{streak} 日連続達成。",
            "widget.done" to "達成",
            "widget.paused" to "一時停止中",
            "widget.set_goal" to "まず毎日の目標を設定しましょう",
            "share.chooser.title" to "Shui ファイルを共有",
            "share.file.missing" to "共有するファイルが存在しません",
            "share.failed" to "共有に失敗しました。再試行するか、書き出しをご利用ください",
            "picker.open.failed" to "システムのファイル選択画面を開けませんでした",
            "file.read.failed" to "選択したファイルを読み込めませんでした",
            "import.failed" to "バックアップを読み込めませんでした。破損しているか、Shui のバックアップではありません",
            "notification.send.failed" to "通知を送信できませんでした。通知権限をご確認ください",
            "goal.invalid" to "目標値が無効なため、達成通知は作成されませんでした",
            "goal.send.failed" to "達成通知を送信できませんでした。通知権限をご確認ください",
            "autostart.open.failed" to "自動起動設定を開けませんでした。システム設定 → アプリから手動で開いてください",
            "app.settings.open.failed" to "アプリ設定を開けませんでした",
        ),
        "de-DE" to mapOf(
            "channel.name.sound" to "Trinkerinnerung",
            "channel.name.silent" to "Trinkerinnerung (stumm)",
            "channel.desc.sound" to "Trinkerinnerungen nach Zeitplan: tragen Sie ein Glas direkt aus der Benachrichtigung ein.",
            "channel.desc.silent" to "Ton ausgeschaltet: Sie werden weiterhin erinnert, nur ohne Ton.",
            "reminder.title" to "Zeit zu trinken",
            "notification.takeover.title" to "Ein Glas, wenn es passt",
            "notification.takeover.pause" to "1 Std. Pause",
            "goal.title" to "Tagesziel erreicht",
            "goal.text" to "Sie haben {total}ml / {goal}ml vom Ziel getrunken. Die heutigen Erinnerungen enden hier.",
            "widget.today" to "Heute",
            "widget.goal" to "Ziel {goal}ml",
            "widget.next" to "Nächste um {time}",
            "widget.remaining" to "Noch {left}ml",
            "widget.streak" to "{days} Tage in Folge",
            "notification.streak" to "{days} Tage in Folge",
            "goal.text.streak" to "{total}ml von {goal}ml geschafft. {streak} Tage in Folge.",
            "widget.done" to "Erreicht",
            "widget.paused" to "Pausiert",
            "widget.set_goal" to "Zuerst ein Tagesziel festlegen",
            "share.chooser.title" to "Shui-Datei teilen",
            "share.file.missing" to "Die zu teilende Datei existiert nicht.",
            "share.failed" to "Teilen fehlgeschlagen. Versuchen Sie es erneut oder verwenden Sie den Export.",
            "picker.open.failed" to "Der System-Dateidialog konnte nicht geöffnet werden.",
            "file.read.failed" to "Die ausgewählte Datei konnte nicht gelesen werden.",
            "import.failed" to "Import fehlgeschlagen. Die Datei ist möglicherweise beschädigt oder kein Shui-Backup.",
            "notification.send.failed" to "Die Benachrichtigung konnte nicht gesendet werden. Prüfen Sie die Benachrichtigungsberechtigung.",
            "goal.invalid" to "Der Zielwert ist ungültig, daher wurde keine Ziel-Benachrichtigung erstellt.",
            "goal.send.failed" to "Die Ziel-Benachrichtigung konnte nicht gesendet werden. Prüfen Sie die Benachrichtigungsberechtigung.",
            "autostart.open.failed" to "Die Autostart-Einstellungen konnten nicht geöffnet werden. Öffnen Sie manuell Systemeinstellungen → Apps.",
            "app.settings.open.failed" to "Die App-Einstellungen konnten nicht geöffnet werden.",
        ),
        "fr-FR" to mapOf(
            "channel.name.sound" to "Rappel d'hydratation",
            "channel.name.silent" to "Rappel d'hydratation (silencieux)",
            "channel.desc.sound" to "Rappels d'hydratation à heure fixe : notez un verre directement depuis la notification.",
            "channel.desc.silent" to "Son désactivé : les rappels continuent, simplement sans son.",
            "reminder.title" to "C'est l'heure de boire",
            "notification.takeover.title" to "Un verre quand vous pouvez",
            "notification.takeover.pause" to "Pause 1 h",
            "goal.title" to "Objectif du jour atteint",
            "goal.text" to "Vous avez bu {total}ml / {goal}ml de l'objectif. Les rappels du jour s'arrêtent ici.",
            "widget.today" to "Aujourd'hui",
            "widget.goal" to "Objectif {goal}ml",
            "widget.next" to "Prochain à {time}",
            "widget.remaining" to "Encore {left}ml",
            "widget.streak" to "{days} jours d'affilée",
            "notification.streak" to "{days} jours d'affilée",
            "goal.text.streak" to "{total}ml sur {goal}ml. Série de {streak} jours.",
            "widget.done" to "Atteint",
            "widget.paused" to "En pause",
            "widget.set_goal" to "Définis d'abord un objectif quotidien",
            "share.chooser.title" to "Partager un fichier Shui",
            "share.file.missing" to "Le fichier à partager n'existe pas.",
            "share.failed" to "Échec du partage. Réessayez ou utilisez l'export.",
            "picker.open.failed" to "Impossible d'ouvrir le sélecteur de fichiers du système.",
            "file.read.failed" to "Impossible de lire le fichier sélectionné.",
            "import.failed" to "Import impossible. Le fichier est peut-être endommagé ou n'est pas une sauvegarde de Shui.",
            "notification.send.failed" to "Impossible d'envoyer la notification. Vérifiez l'autorisation de notification.",
            "goal.invalid" to "La valeur de l'objectif est invalide, la notification d'objectif n'a pas été créée.",
            "goal.send.failed" to "Impossible d'envoyer la notification d'objectif. Vérifiez l'autorisation de notification.",
            "autostart.open.failed" to "Impossible d'ouvrir les paramètres de démarrage automatique. Allez manuellement dans Paramètres système → Apps.",
            "app.settings.open.failed" to "Impossible d'ouvrir les paramètres de l'app.",
        ),
        "ko-KR" to mapOf(
            "channel.name.sound" to "물 마시기 알림",
            "channel.name.silent" to "물 마시기 알림(무음)",
            "channel.desc.sound" to "정해진 시간에 물 마시기를 알려드려요. 알림에서 바로 한 잔을 기록할 수 있어요.",
            "channel.desc.silent" to "알림 소리가 꺼져 있어요. 소리 없이 평소처럼 알려드려요.",
            "reminder.title" to "물 마실 시간이에요",
            "notification.takeover.title" to "편할 때 한 잔",
            "notification.takeover.pause" to "1시간 일시정지",
            "goal.title" to "오늘 목표를 달성했어요",
            "goal.text" to "{total}ml / 목표 {goal}ml을 마셨어요. 오늘 알림은 여기까지예요.",
            "widget.today" to "오늘",
            "widget.goal" to "목표 {goal}ml",
            "widget.next" to "다음 {time}",
            "widget.remaining" to "{left}ml 남음",
            "widget.streak" to "{days}일 연속",
            "notification.streak" to "{days}일 연속",
            "goal.text.streak" to "{goal}ml 목표 중 {total}ml 마셨어요. {streak}일 연속 달성.",
            "widget.done" to "달성",
            "widget.paused" to "일시정지",
            "widget.set_goal" to "먼저 일일 목표를 설정하세요",
            "share.chooser.title" to "Shui 파일 공유",
            "share.file.missing" to "공유할 파일이 존재하지 않아요.",
            "share.failed" to "공유하지 못했어요. 다시 시도하거나 내보내기를 이용해 주세요.",
            "picker.open.failed" to "시스템 파일 선택기를 열지 못했어요.",
            "file.read.failed" to "선택한 파일을 읽지 못했어요.",
            "import.failed" to "가져오지 못했어요. 파일이 손상되었거나 Shui 백업이 아닐 수 있어요.",
            "notification.send.failed" to "알림을 보내지 못했어요. 알림 권한을 확인해 주세요.",
            "goal.invalid" to "목표 값이 올바르지 않아 목표 달성 알림을 만들지 않았어요.",
            "goal.send.failed" to "목표 달성 알림을 보내지 못했어요. 알림 권한을 확인해 주세요.",
            "autostart.open.failed" to "자동 실행 설정을 열지 못했어요. 시스템 설정 → 앱에서 직접 열어 주세요.",
            "app.settings.open.failed" to "앱 설정을 열지 못했어요.",
        ),
    )

    /** 目标语言覆写 → 英文兜底 → key 本身，三层与前端/Rust 行为一致。 */
    private fun tr(
        context: Context,
        key: String,
        params: Map<String, String> = emptyMap(),
    ): String {
        val dict = overrides[AppLocale.current(context)] ?: en
        var text = dict[key] ?: en[key] ?: key
        for ((name, value) in params) text = text.replace("{$name}", value)
        return text
    }

    fun channelName(context: Context, soundEnabled: Boolean): String =
        tr(context, if (soundEnabled) "channel.name.sound" else "channel.name.silent")

    fun channelDescription(context: Context, soundEnabled: Boolean): String =
        tr(context, if (soundEnabled) "channel.desc.sound" else "channel.desc.silent")

    /**
     * 提醒通知标题：打工人语气时换成 office 标题（与 Rust localization::reminder_title_for 一致），
     * 九种语言各一版；标准语气仍用各语言的 reminder.title。
     */
    fun reminderTitle(context: Context): String {
        if (AppLocale.reminderTone(context) == "office") {
            when (AppLocale.current(context)) {
                "zh-CN" -> return "喝水时间到"
                "zh-TW" -> return "喝水時間到"
                "en-US" -> return "Water break"
                "es-ES" -> return "Pausa de agua"
                "pt-BR" -> return "Pausa para a água"
                "ja-JP" -> return "水分補給タイム"
                "de-DE" -> return "Wasserpause"
                "fr-FR" -> return "Pause hydratation"
                "ko-KR" -> return "수분 충전 타임"
            }
        }
        return tr(context, "reminder.title")
    }

    /** 手机接管提醒的标题：「方便时喝一杯」，不催人。 */
    fun takeoverTitle(context: Context): String = tr(context, "notification.takeover.title")

    /** 接管提醒上的「暂停提醒」按钮（等同提醒标签页的暂停功能）。 */
    fun takeoverPause(context: Context): String = tr(context, "notification.takeover.pause")

    fun goalTitle(context: Context): String = tr(context, "goal.title")

    fun goalText(context: Context, total: Long, goal: Long): String =
        tr(context, "goal.text", mapOf("total" to "$total", "goal" to "$goal"))

    /** 小组件上的「今日」标签。 */
    fun widgetToday(context: Context): String = tr(context, "widget.today")

    /** 目标行：「目标 1600ml」。 */
    fun widgetGoal(context: Context, goal: Long): String =
        tr(context, "widget.goal", mapOf("goal" to "$goal"))

    /** 下一杯时间：「下一杯 14:30」。 */
    fun widgetNext(context: Context, time: String): String =
        tr(context, "widget.next", mapOf("time" to time))

    /** 还差多少：「还差 500ml」。 */
    fun widgetRemaining(context: Context, left: Long): String =
        tr(context, "widget.remaining", mapOf("left" to "$left"))

    /** 连续打卡：「连续 3 天」。 */
    fun widgetStreak(context: Context, days: Int): String =
        tr(context, "widget.streak", mapOf("days" to "$days"))

    /** 通知副标题里的连续天数：「连续 3 天」。 */
    fun streakLabel(context: Context, days: Int): String =
        tr(context, "notification.streak", mapOf("days" to "$days"))

    /** 带连续天数的达标通知正文。 */
    fun goalTextWithStreak(context: Context, total: Long, goal: Long, streak: Int): String =
        tr(
            context,
            "goal.text.streak",
            mapOf("total" to "$total", "goal" to "$goal", "streak" to "$streak")
        )

    /** 达标徽章。 */
    fun widgetDone(context: Context): String = tr(context, "widget.done")

    /** 暂停徽章。 */
    fun widgetPaused(context: Context): String = tr(context, "widget.paused")

    /** 未设目标时的引导文案（代替 0/0 显示）。 */
    fun widgetSetGoal(context: Context): String = tr(context, "widget.set_goal")

    fun shareChooserTitle(context: Context): String = tr(context, "share.chooser.title")

    fun notificationSendFailed(context: Context): String =
        tr(context, "notification.send.failed")

    fun invalidGoal(context: Context): String = tr(context, "goal.invalid")

    fun goalNotificationSendFailed(context: Context): String =
        tr(context, "goal.send.failed")

    fun openAutoStartFailed(context: Context): String =
        tr(context, "autostart.open.failed")

    fun openAppSettingsFailed(context: Context): String =
        tr(context, "app.settings.open.failed")

    fun shareFileMissing(context: Context): String = tr(context, "share.file.missing")

    fun shareFailed(context: Context): String = tr(context, "share.failed")

    fun pickerOpenFailed(context: Context): String = tr(context, "picker.open.failed")

    fun readFileFailed(context: Context): String = tr(context, "file.read.failed")

    fun importFailed(context: Context): String = tr(context, "import.failed")
}

/**
 * 提醒正文文案池：按完成度分四档，逐语言覆写（未覆盖语言落英文），连续两条不重复。
 *
 * 切换语言后 last 下标仍按档位共用，不会重复（撞上一条就顺移），也不必为每种
 * 语言各存一个游标。
 */
internal object ReminderCopy {
    private const val KEY_PREFIX = "reminder_copy_last_"

    /** 档位标识，同时用作 last-index 的存储 key。 */
    private val BUCKETS = listOf("start", "half", "near", "almost")

    /** 完成度 < 25%：刚起步，重点是「开始喝」。 */
    private val START = listOf(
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
        "先来一杯，给今天开个好头"
    )

    /** 完成度 25% ~ 50%：节奏建立起来了，强调「保持」。 */
    private val HALF = listOf(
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
        "记得喝水，也记得起身活动"
    )

    /** 完成度 50% ~ 75%：过半，强调「推进」。 */
    private val NEAR = listOf(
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
        "剩下的交给每一杯水"
    )

    /** 完成度 >= 75%：收尾，强调「就差一点」。 */
    private val ALMOST = listOf(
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
        "再补一杯，今天就算圆满"
    )

    private val START_EN = listOf(
        "Start your day with a glass of water.",
        "Just getting started — take a sip.",
        "You're starting to rehydrate. Keep it up.",
        "Have a glass now and the day will feel easier.",
        "The first glass counts most. Start here.",
        "It's early. Build your rhythm slowly.",
        "Get up, stretch, and grab a glass of water.",
        "Just a reminder: time to hydrate.",
        "Don't wait until you're thirsty. Now is perfect.",
        "Even a small sip is progress. Go on.",
        "Give your body a good start. Cheers!",
        "Start with a glass and set the tone for today."
    )

    private val HALF_EN = listOf(
        "A quarter done. Keep it going.",
        "Good progress. One more glass keeps you on track.",
        "You've found your rhythm. Don't break it.",
        "Take a sip and get closer to your goal.",
        "Your body is thanking you. Don't stop now.",
        "This glass will help you feel more alert.",
        "Hydrating nicely. Keep this momentum.",
        "A few more glasses and you're in a steady place.",
        "You're more hydrated than when you woke up.",
        "No need to gulp. Small, frequent sips work best.",
        "Keep the pace steady. You're doing great.",
        "Remember to drink — and to move around."
    )

    private val NEAR_EN = listOf(
        "Over halfway there. Victory in sight.",
        "A few more glasses and today's a win.",
        "Great momentum. Don't ease up.",
        "Today's goal is getting closer.",
        "Keep drinking. Your body will thank you.",
        "You're over halfway — worth another glass.",
        "Hold this pace. It's just right.",
        "One more glass and you're sprinting to the goal.",
        "You're drinking more than most people today.",
        "Have a sip — a little reward for yourself.",
        "Over halfway hydrated and going strong.",
        "Let each glass take you the rest of the way."
    )

    private val ALMOST_EN = listOf(
        "Just a few glasses left. Don't give up.",
        "Almost at your goal. Push through.",
        "The finish line is here. One more glass.",
        "Final stretch — you'll hit today's goal soon.",
        "So close. Hang in there.",
        "One more glass brings you closer.",
        "The home stretch. Finish strong.",
        "You've been so disciplined today. Keep going.",
        "Let this glass carry you through the last bit.",
        "Barely any left. Finish it and you've made it.",
        "Stay with it. You'll reach your goal in no time.",
        "One more glass and today is complete."
    )

    private val START_ES = listOf(
        "Empieza el día con un vaso de agua.",
        "Apenas empiezas: bebe un sorbo.",
        "Ya te estás hidratando. Sigue así.",
        "Un vaso ahora y el día será más fácil.",
        "El primer vaso es el que más cuenta. Empieza aquí.",
        "Vas con tiempo: crea tu ritmo poco a poco.",
        "Levántate, estírate y sirve un vaso de agua.",
        "Recuerda: toca hidratarse.",
        "No esperes a tener sed. Ahora es el momento.",
        "Cada sorbo cuenta. ¡Salud!",
        "Dale un buen comienzo a tu cuerpo. ¡Salud!",
        "Empieza con un vaso y marca el ritmo de hoy."
    )

    private val HALF_ES = listOf(
        "Un cuarto hecho. Sigue así.",
        "Buen avance: un vaso más te mantiene en camino.",
        "Ya encontraste tu ritmo. No lo cortes.",
        "Un sorbo y estás más cerca del objetivo.",
        "Tu cuerpo te lo agradece. No pares ahora.",
        "Este vaso te ayudará a sentirte más despierto.",
        "Hidratándote muy bien: mantén este impulso.",
        "Unos vasos más y irás sobre seguro.",
        "Estás más hidratado que al despertar.",
        "No hace falta beber a tragos: poco y a menudo funciona mejor.",
        "Mantén el ritmo constante. Vas muy bien.",
        "Recuerda beber y también moverte."
    )

    private val NEAR_ES = listOf(
        "Más de la mitad: la meta ya se ve.",
        "Unos vasos más y el día es un éxito.",
        "Buen impulso: no aflojes.",
        "El objetivo de hoy está cada vez más cerca.",
        "Sigue bebiendo: tu cuerpo te lo agradecerá.",
        "Pasaste la mitad: te has ganado otro vaso.",
        "Aguanta este ritmo: está justo bien.",
        "Un vaso más y esprintas hacia la meta.",
        "Hoy has bebido más que la mayoría.",
        "Un sorbito: una pequeña recompensa.",
        "Más de la mitad hidratado y en plena forma.",
        "Deja que cada vaso te lleve hasta el final."
    )

    private val ALMOST_ES = listOf(
        "Quedan unos pocos vasos: no abandones ahora.",
        "Casi allí: un último empujón.",
        "La meta está a la vista: un vaso más.",
        "Tramo final: el objetivo de hoy está al alcance.",
        "Tan cerca: aguanta un poco más.",
        "Un vaso más te deja aún más cerca.",
        "La última recta: remata con fuerza.",
        "Hoy has sido muy constante. Sigue así.",
        "Deja que este vaso te lleve hasta el final.",
        "Casi parejo: termina esto y lo lograste.",
        "Aguanta: en un momento cumples el objetivo.",
        "Un vaso más y el día está completo."
    )

    private val START_PT = listOf(
        "Comece o dia com um copo de água.",
        "Só no comecinho: beba um golinho.",
        "Você já está se hidratando. Continue assim.",
        "Um copo agora e o dia fica mais leve.",
        "O primeiro copo é o que mais conta. Comece aqui.",
        "Dá tempo: crie seu ritmo com calma.",
        "Levante, alongue e encha um copo de água.",
        "Lembrete rápido: hora de se hidratar.",
        "Não espere a sede — agora é o momento.",
        "Cada golinho conta. Um brinde!",
        "Dê um bom começo para o corpo. Um brinde!",
        "Comece com um copo e dite o ritmo de hoje."
    )

    private val HALF_PT = listOf(
        "Um quarto batido. Continue assim.",
        "Bom avanço: mais um copo pra manter o ritmo.",
        "Você achou seu ritmo. Não pare agora.",
        "Um golinho e você chega mais perto da meta.",
        "Seu corpo agradece. Não pare agora.",
        "Esse copo vai deixar a mente mais desperta.",
        "Hidratando muito bem: mantenha o embalo.",
        "Mais alguns copos e você chega com folga.",
        "Você está mais hidratado do que ao acordar.",
        "Sem exagero: golinhos frequentes funcionam melhor.",
        "Mantenha o ritmo constante. Você vai muito bem.",
        "Lembre de beber — e também de se mover."
    )

    private val NEAR_PT = listOf(
        "Mais da metade: a meta já está à vista.",
        "Mais alguns copos e o dia é um sucesso.",
        "Bom embalo: não afrouxe agora.",
        "A meta de hoje está cada vez mais perto.",
        "Continue bebendo. Seu corpo agradece.",
        "Passou da metade: você merece mais um copo.",
        "Segure esse ritmo: está no ponto certo.",
        "Mais um copo e é sprint até a meta.",
        "Hoje você bebeu mais que a maioria.",
        "Um golinho: uma pequena recompensa.",
        "Mais da metade hidratado e em forma.",
        "Deixe cada copo te levar até o fim."
    )

    private val ALMOST_PT = listOf(
        "Faltam poucos copos: não desista agora.",
        "Quase lá: um último empurrão.",
        "A meta está à vista: mais um copo.",
        "Reta final: a meta de hoje está ao seu alcance.",
        "Tão perto: aguente mais um pouquinho.",
        "Mais um copo e você chega ainda mais perto.",
        "A última reta: termine com força.",
        "Hoje você foi muito disciplinado. Continue assim.",
        "Deixe esse copo te levar pela última reta.",
        "Quase empatando: termine e a meta é sua.",
        "Resista: em instantes você cumpre a meta.",
        "Mais um copo e o dia está completo."
    )

    // 日语（ja-JP）：与 src-tauri/src/copy_pools/ja_jp.rs 同步，句尾补全角句号。
    private val START_JA = listOf(
        "新しい一日は、一杯の水から。",
        "まずは一口、喉を潤しましょう。",
        "水分補給がスタート。この調子で。",
        "今の一杯で、今日が楽になります。",
        "最初の一杯がいちばん大切です。",
        "まだ余裕あります。ゆっくりリズムを。",
        "少し歩いて、水を一杯どうぞ。",
        "お知らせ：水分補給の時間です。",
        "渇く前に飲むのがコツです。",
        "一口でも立派な一歩です。",
        "体にいい一日を、乾杯。",
        "一杯飲んで、今日をいい一日に。"
    )

    private val HALF_JA = listOf(
        "4分の1達成、この調子で。",
        "いいペースです。もう一杯どうぞ。",
        "リズムができてきました。止めずに。",
        "一口ごとに目標に近づいています。",
        "体が喜んでいます。続けましょう。",
        "この一杯で頭もすっきりします。",
        "水分補給は順調。この勢いをキープ。",
        "あと数杯でさらに安定します。",
        "起きたときより潤っています。",
        "ゴクゴクより、ちびちびが効率的。",
        "自分のペースで、ゆっくり確実に。",
        "水分も、少しのストレッチも忘れずに。"
    )

    private val NEAR_JA = listOf(
        "半分超え、もう少しでゴール。",
        "あと数杯で今日は完璧です。",
        "いい流れです。このまま続けて。",
        "今日の目標がどんどん近づいています。",
        "続ければ体がきっと応えてくれます。",
        "半分達成。もう一杯の価値ありです。",
        "このペース、ちょうどいいです。",
        "もう一杯で目標へラストスパート。",
        "多くの人よりしっかり飲めています。",
        "一杯のご褒美に、どうぞ。",
        "水分補給は過半、調子は絶好調。",
        "残りは一杯ずつで確実に。"
    )

    private val ALMOST_JA = listOf(
        "あと数杯です。もう少し。",
        "目標まであと少し、一気にいきましょう。",
        "ゴールは目の前。もう一杯を。",
        "ラストスパート、もうすぐ達成です。",
        "かなり接近しています。あと少し。",
        "もう一杯で目標にぐっと接近。",
        "仕上げの時間、落ち着いて飲み切りましょう。",
        "今日はとても頑張り屋さん。続けて。",
        "最後のひと押しは、この一杯で。",
        "あとわずか。飲み切れば達成です。",
        "この調子で、もうすぐ目標完成。",
        "もう一杯で、今日は満点です。"
    )

    // 德语（de-DE）：与 src-tauri/src/copy_pools/de_de.rs 同步，句尾补英文句号。
    private val START_DE = listOf(
        "Starten Sie den Tag mit einem Glas Wasser.",
        "Gerade gestartet: ein Schluck reicht.",
        "Sie hydrieren sich schon. Weiter so.",
        "Ein Glas jetzt macht den Tag leichter.",
        "Das erste Glas zählt am meisten. Legen Sie los.",
        "Sie haben Zeit: bauen Sie Ihr Tempo langsam auf.",
        "Stehen Sie auf, strecken Sie sich und gönnen Sie ein Glas.",
        "Kurz gemeldet: jetzt ist Trinkzeit.",
        "Warten Sie nicht auf Durst: jetzt ist der Moment.",
        "Jeder Schluck zählt. Prost!",
        "Gönnen Sie Ihrem Körper einen guten Start. Prost!",
        "Starten Sie mit einem Glas und prägen den heutigen Rhythmus."
    )

    private val HALF_DE = listOf(
        "Ein Viertel geschafft. Weiter so.",
        "Guter Anfang: ein Glas mehr hält Sie im Takt.",
        "Sie haben Ihren Rhythmus gefunden. Bleiben Sie dran.",
        "Ein Schluck und Sie sind näher am Ziel.",
        "Ihr Körper dankt es Ihnen. Hören Sie jetzt nicht auf.",
        "Dieses Glas hilft Ihnen, wacher zu bleiben.",
        "Gut hydriert: behalten Sie diesen Schwung bei.",
        "Noch ein paar Gläser, dann sind Sie auf der sicheren Seite.",
        "Sie sind besser hydriert als beim Aufwachen.",
        "Keine Riesen-Schlucke: wenig und oft wirkt am besten.",
        "Halten Sie das gleichmäßige Tempo durch.",
        "Trinken Sie und bewegen Sie sich zwischendurch."
    )

    private val NEAR_DE = listOf(
        "Über die Hälfte: das Ziel ist in Sicht.",
        "Noch ein paar Gläser, und der Tag ist ein Erfolg.",
        "Guter Schwung: nicht nachlassen.",
        "Das heutige Ziel rückt immer näher.",
        "Trinken Sie weiter: Ihr Körper dankt es Ihnen.",
        "Halbe geschafft: das nächste Glas haben Sie sich verdient.",
        "Halten Sie dieses Tempo: es passt genau.",
        "Noch ein Glas, dann sprinten Sie Richtung Ziel.",
        "Heute haben Sie mehr getrunken als die meisten.",
        "Ein Schluck: die kleine Belohnung.",
        "Über die Hälfte hydriert und top in Form.",
        "Lassen Sie sich von jedem Glas ans Ziel tragen."
    )

    private val ALMOST_DE = listOf(
        "Nur noch wenige Gläser: jetzt nicht aufgeben.",
        "Fast geschafft: ein letzter Anstoß.",
        "Das Ziel ist in Sicht: noch ein Glas.",
        "Letzter Abschnitt: das heutige Ziel ist zum Greifen nah.",
        "So nah: halten Sie noch kurz durch.",
        "Noch ein Glas und Sie sind noch näher dran.",
        "Die Zielgerade: beenden Sie es kräftig.",
        "Heute waren Sie sehr konstant. Weiter so.",
        "Lassen Sie dieses Glas Sie bis zum Ziel tragen.",
        "Fast am Ziel: das noch schaffen, dann ist es vollbracht.",
        "Durchhalten: gleich ist das Ziel erreicht.",
        "Noch ein Glas, und der Tag ist komplett."
    )

    // 法语（fr-FR）：与 src-tauri/src/copy_pools/fr_fr.rs 同步，句尾补英文句号。
    private val START_FR = listOf(
        "Commencez la journée avec un verre d'eau.",
        "À peine commencé : buvez une gorgée.",
        "Vous vous hydratez déjà. Continuez ainsi.",
        "Un verre maintenant et la journée sera plus légère.",
        "Le premier verre compte le plus. Commencez ici.",
        "Vous avez de la marge : installez votre rythme pas à pas.",
        "Levez-vous, étirez-vous et servez-vous un verre d'eau.",
        "Petit rappel : c'est l'heure de s'hydrater.",
        "N'attendez pas d'avoir soif : le moment c'est maintenant.",
        "Chaque gorgée compte. Santé !",
        "Offrez un bon départ à votre corps. Santé !",
        "Commencez par un verre et donnez le ton de la journée."
    )

    private val HALF_FR = listOf(
        "Un quart du chemin. Continuez ainsi.",
        "Bien avancé : un verre de plus vous garde dans la course.",
        "Vous avez trouvé votre rythme, ne le coupez pas.",
        "Une gorgée et vous vous rapprochez de l'objectif.",
        "Votre corps vous dit merci. N'arrêtez pas maintenant.",
        "Ce verre vous aidera à vous sentir plus éveillé.",
        "Très bien hydraté : gardez cet élan.",
        "Encore quelques verres et vous serez tranquille.",
        "Vous êtes déjà plus hydraté qu'au réveil.",
        "Inutile de boire d'un trait : peu et souvent, c'est mieux.",
        "Gardez un rythme régulier.",
        "Pensez à boire, et à bouger aussi."
    )

    private val NEAR_FR = listOf(
        "Plus de la moitié : l'objectif se dessine.",
        "Encore quelques verres et la journée est réussie.",
        "Bel élan : ne relâchez pas.",
        "L'objectif du jour se rapproche à chaque verre.",
        "Continuez de boire : votre corps vous remerciera.",
        "Moitié dépassée : vous avez gagné ce verre.",
        "Tenez ce rythme : c'est tout juste bien.",
        "Un verre de plus et vous sprintez vers l'objectif.",
        "Aujourd'hui vous avez bu plus que la plupart.",
        "Une petite gorgée : votre récompense.",
        "À moitié hydraté et en pleine forme.",
        "Laissez chaque verre vous porter jusqu'au bout."
    )

    private val ALMOST_FR = listOf(
        "Plus que quelques verres : n'abandonnez pas maintenant.",
        "Presque arrivé : un dernier effort.",
        "L'objectif est en vue : encore un verre.",
        "Dernière ligne droite : l'objectif du jour à portée de main.",
        "Si près : tenez encore un peu.",
        "Un verre de plus et vous y serez presque.",
        "La dernière ligne droite : terminez en force.",
        "Très régulier aujourd'hui. Continuez ainsi.",
        "Laissez ce verre vous porter jusqu'au bout.",
        "Presque au niveau : finissez et c'est gagné.",
        "Tenez : dans un instant l'objectif est atteint.",
        "Un verre de plus et la journée est complète."
    )

    // 繁中（zh-TW）：与 src-tauri/src/copy_pools/zh_tw.rs 同步，句尾补全角句号。
    private val START_ZHTW = listOf(
        "新的一天從一杯水開始，來一杯吧。",
        "剛起步，先喝口水潤潤喉。",
        "身體剛開始補水，別停下。",
        "現在喝一杯，今天會很輕鬆。",
        "第一杯水最重要，先從這杯開始。",
        "還早，慢慢把節奏建立起來。",
        "起身走走，順便接杯水。",
        "提醒一下：該補水了。",
        "別等到口渴才喝，現在正好。",
        "一小口水也是進步，來吧。",
        "給身體開個好頭，乾杯。",
        "先來一杯，給今天開個好頭。"
    )

    private val HALF_ZHTW = listOf(
        "已經四分之一了，繼續保持。",
        "進度不錯，再來一杯穩穩推進。",
        "節奏起來了，別斷。",
        "喝一口，離目標更近一點。",
        "身體正在變好，別停下來。",
        "這一杯下去，狀態會更清醒。",
        "補水進行中，保持這個氣勢。",
        "再補幾杯，進度會更穩。",
        "現在的你比剛起床時更水潤了。",
        "不必大口，小口多次最有效。",
        "繼續按節奏來，穩穩的。",
        "記得喝水，也記得起身活動。"
    )

    private val NEAR_ZHTW = listOf(
        "已經過半，勝利在望。",
        "再補幾杯，今天就很穩了。",
        "氣勢很好，別鬆懈。",
        "今天的目標越來越近了。",
        "繼續喝，身體會感謝你。",
        "過半的進度，值得再喝一杯。",
        "保持住，這個節奏剛剛好。",
        "再來一杯，向目標衝刺。",
        "你已經比大多數人喝得多了。",
        "喝口水，給自己一個小小的獎勵。",
        "補水過半，越喝越順。",
        "剩下的交給每一杯水。"
    )

    private val ALMOST_ZHTW = listOf(
        "只差最後幾杯，別放棄。",
        "快到目標了，一鼓作氣。",
        "勝利就在眼前，再來一杯。",
        "最後衝刺，今天的目標馬上達成。",
        "已經很接近了，堅持一下。",
        "再喝一杯就離目標更近了。",
        "收尾階段，穩穩喝完。",
        "今天的你非常自律，繼續。",
        "最後這一段，交給這杯水。",
        "差距不大了，喝完就達標。",
        "保持住，馬上就能完成目標。",
        "再補一杯，今天就算圓滿。"
    )

    // 韩语（ko-KR）：与 src-tauri/src/localization/copy_pools/ko_kr.rs 同步，句尾补英文句号。
    private val START_KO = listOf(
        "하루를 물 한 잔으로 시작해요.",
        "이제 시작이에요. 한 모금 마셔요.",
        "수분 보충을 시작했어요. 이렇게 계속해요.",
        "지금 한 잔이면 오늘이 훨씬 가벼워져요.",
        "첫 잔이 가장 소중해요. 여기서 시작해요.",
        "아직 여유가 있어요. 조금씩 리듬을 만들어요.",
        "몸을 살짝 펴고 물 한 잔 따라요.",
        "알려드려요. 지금 수분 보충할 시간이에요.",
        "목마르기 전에 마시는 게 요령이에요.",
        "한 모금도 소중한 한 걸음이에요.",
        "건강한 하루를 위해 건배.",
        "물 한 잔으로 오늘의 리듬을 열어요."
    )

    private val HALF_KO = listOf(
        "4분의 1 달성. 이렇게 계속해요.",
        "좋은 흐름이에요. 한 잔 더 하면 더 탄탄해져요.",
        "나만의 리듬을 찾았어요. 그대로 이어가요.",
        "한 모금이면 목표에 한 걸음 더 가까워져요.",
        "몸이 고마워하고 있어요. 지금 멈추지 마세요.",
        "이 잔이면 머리가 더 맑아질 거예요.",
        "수분 보충이 아주 잘 되고 있어요. 이 기세를 유지해요.",
        "몇 잔만 더 마시면 안심할 수 있어요.",
        "기상 직후보다 이미 훨씬 촉촉해요.",
        "한 번에 다 마시지 않아요. 조금씩 자주가 더 좋아요.",
        "일정한 속도를 유지해요.",
        "물도 마시고 몸도 살짝 움직여요."
    )

    private val NEAR_KO = listOf(
        "절반을 넘었어요. 목표가 보이기 시작해요.",
        "몇 잔만 더 마시면 오늘도 성공이에요.",
        "좋은 페이스예요. 속도를 놓지 마세요.",
        "오늘 목표가 점점 가까워지고 있어요.",
        "계속 마셔요. 몸이 고마워할 거예요.",
        "절반을 지났어요. 한 잔 더 마실 자격이 생겼어요.",
        "이 속도가 딱 좋아요. 그대로 유지해요.",
        "한 잔만 더 마시면 목표를 향해 전력 질주예요.",
        "오늘은 이미 대부분의 사람보다 많이 마셨어요.",
        "한 모금, 작은 보상이에요.",
        "절반 넘게 채웠고 몸도 아주 좋아요.",
        "한 잔 한 잔이 끝까지 데려다줄 거예요."
    )

    private val ALMOST_KO = listOf(
        "몇 잔 안 남았어요. 지금 포기하지 마세요.",
        "거의 다 왔어요. 마지막 힘을 내요.",
        "목표가 눈앞이에요. 한 잔 더.",
        "마지막 구간이에요. 오늘 목표가 바로 손에 들어와요.",
        "아주 가까워요. 조금만 더 힘내요.",
        "한 잔만 더 마시면 훨씬 가까워져요.",
        "마지막 스퍼트로 멋지게 마무리해요.",
        "오늘 정말 꾸준했어요. 이렇게 계속해요.",
        "이 잔이 오늘을 완성하게 해줘요.",
        "거의 비슷해요. 이것만 끝내면 성공이에요.",
        "조금만 버텨요. 곧 목표를 이뤄요.",
        "한 잔 더 마시면 오늘이 완성돼요."
    )


    // ── 打工人语气（Workday voice）文案池 ──
    // 与 Rust src-tauri/src/localization/office_pools.rs 逐条一致，改文案时两端同步。
    // 九种语言都有各自的 office 池（按当地职场口吻写，不是直译）。

    private val START_OFFICE_ZH = listOf(
        "开工先来一杯，状态马上到位",
        "别光顾着回消息，喝口水",
        "带薪喝水时间到，先来一杯",
        "键盘先放一放，去接杯水",
        "一忙就忘了喝？现在补上",
        "给工位上的自己续点水",
        "喝水不耽误干活，来一杯",
        "这杯水，算在上班时间里",
        "脑子转得快，水也得跟上",
        "先喝一口，再继续搬砖",
        "杯子空着，人也没精神",
        "今天的水，从这一杯开始"
    )

    private val HALF_OFFICE_ZH = listOf(
        "进度还行，先去接杯水",
        "第一杯下肚，节奏稳住",
        "忙归忙，水别忘了喝",
        "起身走两步，顺便把水接满",
        "这杯水，就当给大脑放个短假",
        "喝口水，回来接着干",
        "别等下班才想起今天没喝水",
        "水喝够了，开会都更有底气",
        "文件可以晚点交，水不能晚点喝",
        "这一杯下去，工位都清爽了",
        "盯屏幕久了，喝口水歇歇眼",
        "小口喝，别等口干才想起来"
    )

    private val NEAR_OFFICE_ZH = listOf(
        "今天的水喝了一半，比周报进度快",
        "过半了，保持这个节奏",
        "开会前，先把水喝上",
        "再喝一杯，离收工更近一步",
        "水杯空了就续，别等想起来",
        "状态不错，喝口水再继续",
        "接下来的活，先让这杯水打底",
        "离目标不远了，别在工位上掉链子",
        "工作进度要追，喝水进度也要追",
        "起身接杯水，顺便活动下肩颈",
        "过半了，给自己倒杯水当奖励",
        "忙里偷闲，喝口水"
    )

    private val ALMOST_OFFICE_ZH = listOf(
        "就差最后几杯，下班前拿下",
        "今天的水快喝完了，收个尾",
        "临门一脚，再来一杯",
        "把最后一杯补上，今天准点收工",
        "别让目标卡在最后一杯上",
        "再喝一杯，今天的水就圆满了",
        "马上完工，喝完这杯再收尾",
        "收尾阶段，水也别落下",
        "今天表现不错，最后一杯交给你",
        "目标就在眼前，喝完再下班",
        "最后几口，今天的饮水任务完成",
        "坚持到今天收工，明天继续"
    )

    private val START_OFFICE_ZHTW = listOf(
        "開工先來一杯，狀態馬上到位",
        "別光顧著回訊息，喝口水",
        "帶薪喝水時間到，先來一杯",
        "鍵盤先放一放，去接杯水",
        "一忙就忘了喝？現在補上",
        "給座位上的自己續點水",
        "喝水不耽誤幹活，來一杯",
        "這杯水，算在上班時間裡",
        "腦子轉得快，水也得跟上",
        "先喝一口，再繼續搬磚",
        "杯子空著，人也沒精神",
        "今天的水，從這一杯開始"
    )

    private val HALF_OFFICE_ZHTW = listOf(
        "進度還行，先去接杯水",
        "第一杯下肚，節奏穩住",
        "忙歸忙，水別忘了喝",
        "起身走兩步，順便把水接滿",
        "這杯水，就當給大腦放個短假",
        "喝口水，回來接著幹",
        "別等下班才想起今天沒喝水",
        "水喝夠了，開會都更有底氣",
        "文件可以晚點交，水不能晚點喝",
        "這一杯下去，座位都清爽了",
        "盯螢幕久了，喝口水歇歇眼",
        "小口喝，別等口乾才想起來"
    )

    private val NEAR_OFFICE_ZHTW = listOf(
        "今天的水喝了一半，比週報進度快",
        "過半了，保持這個節奏",
        "開會前，先把水喝上",
        "再喝一杯，離收工更近一步",
        "水杯空了就續，別等想起來",
        "狀態不錯，喝口水再繼續",
        "接下來的活，先讓這杯水打底",
        "離目標不遠了，別在座位上掉鏈子",
        "工作進度要追，喝水進度也要追",
        "起身接杯水，順便活動下肩頸",
        "過半了，給自己倒杯水當獎勵",
        "忙裡偷閒，喝口水"
    )

    private val ALMOST_OFFICE_ZHTW = listOf(
        "就差最後幾杯，下班前拿下",
        "今天的水快喝完了，收個尾",
        "臨門一腳，再來一杯",
        "把最後一杯補上，今天準時收工",
        "別讓目標卡在最後一杯上",
        "再喝一杯，今天的水就圓滿了",
        "馬上完工，喝完這杯再收尾",
        "收尾階段，水也別落下",
        "今天表現不錯，最後一杯交給你",
        "目標就在眼前，喝完再下班",
        "最後幾口，今天的飲水任務完成",
        "堅持到今天收工，明天繼續"
    )

    private val START_OFFICE_EN = listOf(
        "Start the workday with a glass of water",
        "Inbox can wait — grab some water first",
        "Paid hydration break: take a sip",
        "Step away from the keyboard and refill",
        "First glass of the day — get it in",
        "Water first, then the to-do list",
        "A glass now saves you a headache later",
        "Before the next meeting: water",
        "Your brain runs on water — top it up",
        "Take five and sip something",
        "One glass in and you're on the board",
        "Cup's empty? That's your cue"
    )

    private val HALF_OFFICE_EN = listOf(
        "A quarter down — keep the streak going",
        "You're on track. Next glass, then next task",
        "Refill break — your inbox can wait two minutes",
        "Stretch, walk, refill: the classic desk reset",
        "Sip first, then tackle the next email",
        "Good pace. Don't let the cup run dry",
        "Another glass keeps your focus sharp",
        "A small sip beats a big slump",
        "You've got the rhythm — stay with it",
        "Water break: thirty seconds, worth it",
        "Keep it rolling — another glass",
        "Quick sip, then back to it"
    )

    private val NEAR_OFFICE_EN = listOf(
        "Over halfway — the finish line's in sight",
        "More water done than emails done. Nice",
        "Next glass, before the next meeting",
        "Strong pace — don't coast now",
        "Halfway there, and ahead of most desks",
        "A glass now keeps the late-day slump away",
        "Refill and roll",
        "Halfway there — that calls for a sip",
        "Keep it going — you're ahead of the curve",
        "Stand up, stretch, sip. All three",
        "The goal's close. Stay on it",
        "Your 6 p.m. self will say thanks"
    )

    private val ALMOST_OFFICE_EN = listOf(
        "Almost there — one last glass",
        "Wrap it up: just a few sips left",
        "Final stretch — finish your water",
        "Nearly done. Don't let the last glass slide",
        "One more and you're done for the day",
        "Close the loop — last glass of the day",
        "Last leg. Water now, clock out later",
        "Save the last sip for the win",
        "So close. One more glass and you're set",
        "Finish strong — almost at your goal",
        "A few sips to go. You've got this",
        "Today's water goal is almost in the bag"
    )

    // es
    private val START_OFFICE_ES = listOf(
        "Empieza la jornada con un vaso de agua",
        "Los correos pueden esperar: bebe un poco de agua",
        "Pausa de agua en horario laboral: dale un sorbo",
        "Suelta el teclado y ve a llenar el vaso",
        "Primer vaso de la mañana: ve al grano",
        "Primero agua, después la lista de tareas",
        "Un vaso ahora te ahorra un dolor de cabeza a media tarde",
        "Antes de la próxima reunión: agua",
        "El cerebro funciona con agua: rellénalo",
        "Date un respiro y bebe algo",
        "Un vaso y ya estás en marcha",
        "¿Vaso vacío? Eso es tu señal",
    )

    private val HALF_OFFICE_ES = listOf(
        "Un cuarto hecho: ve a por otro vaso",
        "Vas bien: un vaso más y sigues en racha",
        "Pausa para recargar: tu bandeja de entrada aguanta dos minutos",
        "Estira, camina y rellena: el clásico reset de escritorio",
        "Un sorbo y atacas el siguiente correo",
        "Buen ritmo: no dejes que el vaso se seque",
        "Otro vaso te mantiene despierto en la reunión",
        "Pequeños sorbos ganan a la pájara de las cinco",
        "Coge el ritmo y no lo sueltes",
        "Pausa de agua: treinta segundos y merece la pena",
        "Sigue así: otro vasito",
        "Un sorbo rápido y vuelta al lío",
    )

    private val NEAR_OFFICE_ES = listOf(
        "Más de la mitad: la meta se ve al final del pasillo",
        "Ya has bebido más que correos enviados. Bien",
        "Otro vaso antes de la siguiente reunión",
        "Buen ritmo: no aflojes ahora",
        "A mitad de camino y por delante de casi toda la oficina",
        "Un vaso ahora ahuyenta el bajón de la tarde",
        "Rellena y sigue",
        "Media meta: toca brindar con un sorbo",
        "Sigue así, vas por delante",
        "Levántate, estira y bebe: las tres cosas",
        "La meta está cerca: no la dejes escapar",
        "Tu yo de las 18:00 te lo agradecerá",
    )

    private val ALMOST_OFFICE_ES = listOf(
        "Casi: un último vaso",
        "Para cerrar: solo quedan unos sorbos",
        "Recta final: termina tu agua",
        "Ya casi está. No dejes el último vaso para luego",
        "Uno más y terminas la jornada",
        "Cierra el círculo: el último vaso del día",
        "Última vuelta: agua ahora y luego fichas",
        "Guárdate el último sorbo para el brindis",
        "Tan cerca: un vaso más y listo",
        "Remata con fuerza: casi llegas a la meta",
        "Unos sorbos y lo tienes. ¡Tú puedes!",
        "La meta de hoy está casi en el bolsillo",
    )

    // pt
    private val START_OFFICE_PT = listOf(
        "Comece o expediente com um copo de água",
        "O e-mail pode esperar: beba um pouco de água",
        "Pausa pro cafezinho também vale com água",
        "Sai do teclado e vai encher o copo",
        "Primeiro copo do dia tá garantido",
        "Água primeiro, lista de tarefas depois",
        "Um copo agora evita a dor de cabeça mais tarde",
        "Antes da próxima reunião: um gole de água",
        "O cérebro roda na base de água: dá um reforço",
        "Dá uma pausa e bebe uma água",
        "Um copo e o dia engatilha",
        "Copo vazio? Esse é o sinal",
    )

    private val HALF_OFFICE_PT = listOf(
        "Um quarto do caminho: bora pro próximo copo",
        "Tá indo bem: mais um copo e o ritmo continua",
        "Pausa rápida: sua caixa de entrada aguenta dois minutos",
        "Levanta, alonga e enche o copo: o clássico reset da mesa",
        "Um gole e parte pro próximo e-mail",
        "Bom ritmo: não deixa o copo secar",
        "Mais um copo e você não apaga na reunião",
        "Gole a gole você espanta o sono das cinco",
        "Pegou o ritmo? Então mantém",
        "Pausa de água: trinta segundos que valem a pena",
        "Segue o baile: mais um copinho",
        "Um gole rápido e volta pro batente",
    )

    private val NEAR_OFFICE_PT = listOf(
        "Mais da metade: a meta já aparece no horizonte",
        "Já bebeu mais água que e-mail respondido. Boa",
        "Mais um copo antes da próxima reunião",
        "Ritmo bom: não dá uma relaxada agora",
        "Metade do caminho e na frente de quase todo mundo no escritório",
        "Um copo agora espanta o baque da tarde",
        "Enche o copo e segue",
        "Metade batida: merece um brinde com água",
        "Vai firme: você tá na frente",
        "Levanta, alonga e bebe: os três juntos",
        "A meta tá perto: não deixa fugir",
        "Seu eu das 18h vai agradecer",
    )

    private val ALMOST_OFFICE_PT = listOf(
        "Quase lá: o último copo",
        "Pra fechar: faltam só uns goles",
        "Reta final: termina tua água",
        "Quase pronto. Não deixa o último copo pra depois",
        "Mais um e o expediente fecha",
        "Fecha o ciclo: último copo do dia",
        "Última volta: água agora, expediente encerrado depois",
        "Guarda o último gole pro brinde",
        "Tão perto: mais um copo e pronto",
        "Termina com força: falta pouco pra meta",
        "Uns goles e acabou. Você consegue",
        "A meta de hoje tá quase no papo",
    )

    // ja
    private val START_OFFICE_JA = listOf(
        "出社したらまず一杯、水を飲みましょう",
        "メールの返信は後回し。まず一口どうぞ",
        "就業中の水分補給、忘れずに",
        "キーボードから手を離して、給水タイム",
        "仕事始めの一杯、ここで決めましょう",
        "水を飲んでから、今日のタスクへ",
        "今の一杯が午後の頭痛を防ぎます",
        "次の会議の前に、ひと口水を",
        "脳の働きには水を。補充しましょう",
        "ちょっと一息ついて、一口どうぞ",
        "一杯飲めば、エンジン始動です",
        "コップが空いたら、給水の合図",
    )

    private val HALF_OFFICE_JA = listOf(
        "4分の1クリア。次の一杯をどうぞ",
        "いいペースです。もう一杯でリズム維持",
        "給水休憩：メールは2分待ってくれます",
        "立ち上がって、歩いて、給水。定番のリセット",
        "一口飲んでから、次のメールへ",
        "順調です。コップを空にしないで",
        "もう一杯で会議もシャキッと",
        "こまめな一口が、夕方の眠気を防ぎます",
        "リズムがつかめてきましたね。その調子",
        "水分補給：30秒で終わる、お得な休憩",
        "いい流れです。もう一杯",
        "さっと一口飲んで、仕事に戻りましょう",
    )

    private val NEAR_OFFICE_JA = listOf(
        "半分を超えました。ゴールが見えてきました",
        "返したメールより飲んだ水のほうが多い。いい調子",
        "次の会議の前に、もう一杯",
        "いいペースです。ここで緩めずに",
        "折り返し地点、周りより進んでいます",
        "今の一杯が午後のどんよりを防ぎます",
        "給水して、そのまま仕事を進めましょう",
        "折り返し記念。一杯で乾杯しましょう",
        "その調子。前線をキープです",
        "立つ、伸びる、飲む。三点セット",
        "ゴールは近い。このまま続けましょう",
        "18時の自分が感謝してくれます",
    )

    private val ALMOST_OFFICE_JA = listOf(
        "あと少し。最後の一杯を",
        "ラストスパート。残りはほんの数口です",
        "仕上げの時間。水を飲み切りましょう",
        "もうすぐです。最後の一杯を後回しにしないで",
        "あと一杯で今日の分は完了",
        "今日の締めくくり、最後の一杯",
        "最終コーナー。先に水、あとで退勤",
        "最後の一口は、達成の乾杯に",
        "目の前です。あと一杯で完了",
        "ラストスパート。目標まであと少し",
        "あと数口で達成です。その調子",
        "今日の水分目標、あと少しでクリアです",
    )

    // de
    private val START_OFFICE_DE = listOf(
        "Starten Sie den Arbeitstag mit einem Glas Wasser",
        "Die E-Mails können warten — trinken Sie erst etwas",
        "Wasserpause im Büro: gönnen Sie sich einen Schluck",
        "Weg von der Tastatur und Wasser holen",
        "Das erste Glas am Schreibtisch gehört Ihnen",
        "Erst Wasser, dann die To-do-Liste",
        "Ein Glas jetzt erspart Ihnen später Kopfschmerzen",
        "Vor dem nächsten Meeting: ein Glas Wasser",
        "Ihr Kopf läuft auf Wasser — füllen Sie nach",
        "Kurze Pause, ein Schluck Wasser",
        "Ein Glas, und Sie sind im Arbeitstag angekommen",
        "Glas leer? Das ist Ihr Stichwort",
    )

    private val HALF_OFFICE_DE = listOf(
        "Ein Viertel geschafft — holen Sie sich das nächste Glas",
        "Sie sind im Takt. Noch ein Glas und der Rhythmus bleibt",
        "Kurze Pause: Ihr Postfach hält zwei Minuten durch",
        "Aufstehen, strecken, Wasser holen: der Klassiker im Büro",
        "Erst ein Schluck, dann die nächste E-Mail",
        "Gutes Tempo. Lassen Sie das Glas nicht leer werden",
        "Noch ein Glas, und Sie bleiben im Meeting wach",
        "Kleine Schlucke schlagen das Mittagstief",
        "Sie haben Ihren Rhythmus — bleiben Sie dran",
        "Wasserpause: dreißig Sekunden, die sich lohnen",
        "Weiter so — noch ein Glas",
        "Ein schneller Schluck und zurück an die Arbeit",
    )

    private val NEAR_OFFICE_DE = listOf(
        "Über die Hälfte — das Ziel ist nah",
        "Mehr Wasser als E-Mails geschafft. Stark",
        "Noch ein Glas, bevor das nächste Meeting beginnt",
        "Starker Kurs — jetzt nicht nachlassen",
        "Halbzeit und den meisten im Büro voraus",
        "Ein Glas jetzt vertreibt das Nachmittagstief",
        "Nachfüllen und weitermachen",
        "Halbzeit — das verdient einen Schluck",
        "Weiter so, Sie liegen gut vorn",
        "Aufstehen, strecken, trinken. Alles drei",
        "Das Ziel ist nah. Bleiben Sie dran",
        "Ihr Feierabend-Ich wird es Ihnen danken",
    )

    private val ALMOST_OFFICE_DE = listOf(
        "Fast geschafft — noch ein letztes Glas",
        "Zum Abschluss: nur noch ein paar Schlucke",
        "Endspurt — trinken Sie Ihr Wasser aus",
        "Gleich geschafft. Schieben Sie das letzte Glas nicht auf",
        "Noch eins, dann sind Sie für heute durch",
        "Abschließen: das letzte Glas des Tages",
        "Letzte Runde: erst Wasser, dann Feierabend",
        "Sparen Sie sich den letzten Schluck für den Abschluss",
        "So nah dran — noch ein Glas, dann passt es",
        "Stark zu Ende bringen — fast am Ziel",
        "Nur noch ein paar Schlucke. Das schaffen Sie",
        "Ihr Wasserziel für heute haben Sie fast in der Tasche",
    )

    // fr
    private val START_OFFICE_FR = listOf(
        "Commencez la journée de travail avec un verre d'eau",
        "Les mails peuvent attendre : buvez d'abord une gorgée",
        "Pause eau au bureau : offrez-vous une gorgée",
        "Lâchez le clavier et allez remplir votre verre",
        "Premier verre au bureau : c'est parti",
        "L'eau d'abord, la to-do list ensuite",
        "Un verre maintenant, et pas de mal de tête cet après-midi",
        "Avant la prochaine réunion : un verre d'eau",
        "Le cerveau carbure à l'eau : faites le plein",
        "Petite pause et une gorgée d'eau",
        "Un verre et vous voilà lancé pour la journée",
        "Verre vide ? C'est le signal",
    )

    private val HALF_OFFICE_FR = listOf(
        "Un quart de fait : allez chercher le verre suivant",
        "Vous êtes dans le rythme : encore un verre et ça continue",
        "Pause rapide : votre boîte mail tient deux minutes",
        "Se lever, s'étirer, remplir son verre : le reset classique",
        "Une gorgée, puis le mail suivant",
        "Bon rythme : ne laissez pas le verre se vider",
        "Encore un verre et vous restez alerte en réunion",
        "De petites gorgées valent mieux qu'un coup de barre",
        "Vous avez trouvé le rythme, gardez-le",
        "Pause eau : trente secondes, ça les vaut",
        "Continuez comme ça : un autre verre",
        "Une gorgée vite fait et on s'y remet",
    )

    private val NEAR_OFFICE_FR = listOf(
        "Plus de la moitié : l'objectif n'est plus très loin",
        "Plus d'eau bue que de mails envoyés. Bravo",
        "Encore un verre avant la prochaine réunion",
        "Beau rythme : ne relâchez pas maintenant",
        "À mi-chemin et en avance sur la plupart des bureaux",
        "Un verre maintenant et pas de coup de barre à 16 h",
        "On remplit et on continue",
        "Mi-parcours : ça se fête avec une gorgée",
        "Continuez, vous êtes bien en avance",
        "Debout, étirez-vous, buvez : les trois",
        "L'objectif est proche. Tenez bon",
        "Votre moi de 18 h vous dira merci",
    )

    private val ALMOST_OFFICE_FR = listOf(
        "Presque : un dernier verre",
        "Pour finir : quelques gorgées et c'est bon",
        "Dernière ligne droite : finissez votre eau",
        "C'est presque fait. Ne remettez pas le dernier verre à plus tard",
        "Encore un et vous avez terminé la journée",
        "Bouclez la boucle : dernier verre de la journée",
        "Dernier tour : l'eau d'abord, le départ ensuite",
        "Gardez la dernière gorgée pour la victoire",
        "Tout près du but : un verre et c'est joué",
        "Finissez en beauté : vous y êtes presque",
        "Quelques gorgées et c'est gagné. Courage",
        "L'objectif du jour est presque dans la poche",
    )

    // ko
    private val START_OFFICE_KO = listOf(
        "출근했으면 물 한 잔부터 시작해요",
        "메일은 잠깐 기다려도 돼요. 물 먼저 마셔요",
        "근무 중 수분 보충, 챙겨 마셔요",
        "키보드에서 손 떼고 물 한 잔 받아와요",
        "업무 시작 전 물 한 잔, 딱 좋아요",
        "물 먼저, 할 일 목록은 그다음이에요",
        "지금 한 잔이 오후 두통을 막아줘요",
        "다음 회의 전에 물 한 모금 어때요",
        "머리도 물이 필요해요. 채워줘요",
        "잠깐 숨 돌리면서 물 한 모금 마셔요",
        "한 잔 마시면 업무 시동 완료예요",
        "컵이 비었으면 물 채울 시간이에요",
    )

    private val HALF_OFFICE_KO = listOf(
        "4분의 1 달성! 다음 잔 받으러 가요",
        "좋은 흐름이에요. 한 잔 더 마시고 리듬 유지해요",
        "잠깐 물 한 잔: 메일은 2분만 기다려줘요",
        "일어나서 걷고 물 채우기, 직장인 기본 리셋",
        "한 모금 마시고 다음 메일 확인해요",
        "페이스 좋아요. 컵 비우지 말고 채워 놔요",
        "한 잔 더 마시면 회의 시간에도 맑아요",
        "조금씩 자주 마시면 오후 졸음도 덜해요",
        "리듬 찾았어요. 이대로 가요",
        "수분 보충 30초면 충분해요",
        "잘하고 있어요. 한 잔 더",
        "한 모금 마시고 다시 업무 복귀해요",
    )

    private val NEAR_OFFICE_KO = listOf(
        "절반 넘었어요. 목표가 보이기 시작해요",
        "보낸 메일보다 마신 물이 더 많네요. 좋아요",
        "다음 회의 전에 한 잔 더 마셔요",
        "페이스 좋아요. 지금 속도 유지해요",
        "절반 지점, 대부분의 직장인보다 앞서 있어요",
        "지금 한 잔이 오후 나른함을 막아줘요",
        "물 채우고 그대로 이어가요",
        "절반 달성 기념으로 한 모금 건배해요",
        "이대로 쭉 가요, 앞서고 있어요",
        "일어나기, 스트레칭, 물 마시기 세 박자",
        "목표가 가까워요. 끝까지 가요",
        "퇴근할 때의 내가 고마워할 거예요",
    )

    private val ALMOST_OFFICE_KO = listOf(
        "거의 다 왔어요. 마지막 한 잔",
        "마무리만 남았어요. 몇 모금이면 돼요",
        "마지막 구간, 남은 물 다 마셔요",
        "거의 끝났어요. 마지막 잔을 미루지 마요",
        "한 잔 더 마시면 오늘 몫 끝이에요",
        "오늘의 마무리, 마지막 한 잔",
        "라스트 스퍼트: 물 먼저, 퇴근은 그다음",
        "마지막 한 모금은 성공의 건배로 남겨요",
        "눈앞이에요. 한 잔 더면 완료예요",
        "멋지게 마무리해요. 거의 다 왔어요",
        "몇 모금 남았어요. 조금만 더 힘내요",
        "오늘 물 목표, 이제 코앞이에요",
    )


    // ── 手机接管文案：用户不在电脑前（多半也不在水杯旁），语气要宽松 ──
    // 服务端推送（电脑锁屏 / 合盖 / 离座后手机接手）专用，九种语言各 4 条。
    // 与 Rust src-tauri/src/localization/takeover_pools.rs 逐条一致，改文案两端同步。
    private val TAKEOVER_ZH = listOf(
        "方便时喝一杯，不用赶",
        "回来再喝一杯水也不迟",
        "手边有水的话，记得喝一口",
        "忙完这阵，给身体补杯水",
    )

    private val TAKEOVER_ZHTW = listOf(
        "方便時喝一杯，不用趕",
        "回來再喝一杯水也不遲",
        "手邊有水就記得喝一口",
        "忙完這陣，給身體補杯水",
    )

    private val TAKEOVER_EN = listOf(
        "Whenever you get a chance, take a sip of water",
        "No rush — have a glass when you’re back",
        "If water is handy, take a quick sip",
        "After this task, grab a glass of water",
    )

    private val TAKEOVER_ES = listOf(
        "Cuando puedas, bebe un poco de agua",
        "Sin prisa: toma un vaso cuando vuelvas",
        "Si tienes agua a mano, da un sorbo",
        "Cuando termines, date un vaso de agua",
    )

    private val TAKEOVER_PT = listOf(
        "Quando puder, beba um pouco de água",
        "Sem pressa: tome um copo quando voltar",
        "Se tiver água por perto, dê um gole",
        "Quando terminar, beba um copo de água",
    )

    private val TAKEOVER_JA = listOf(
        "タイミングが良ければ、水を一口どうぞ",
        "戻ってから一杯でも大丈夫です",
        "お水が手元にあれば、ひと口どうぞ",
        "ひと段落したら、水を一杯飲みましょう",
    )

    private val TAKEOVER_DE = listOf(
        "Trink ein Glas Wasser, wenn es gerade passt",
        "Keine Eile — ein Glas Wasser, wenn du zurück bist",
        "Wenn Wasser in Reichweite ist, nimm einen Schluck",
        "Nach dieser Aufgabe erst mal ein Glas Wasser",
    )

    private val TAKEOVER_FR = listOf(
        "Un verre d’eau quand vous pouvez, sans vous presser",
        "Pas d’urgence : un verre d’eau à votre retour",
        "Si de l’eau est à portée, prenez une gorgée",
        "Une fois cette tâche finie, offrez-vous un verre d’eau",
    )

    private val TAKEOVER_KO = listOf(
        "편할 때 물 한 모금 마셔요",
        "돌아와서 한 잔 마셔도 늦지 않아요",
        "물이 가까이 있으면 한 모금 들이켜요",
        "이 일 끝나면 물 한 잔 챙겨 마셔요",
    )

    private val takeoverPools = mapOf(
        "zh-CN" to TAKEOVER_ZH,
        "zh-TW" to TAKEOVER_ZHTW,
        "en-US" to TAKEOVER_EN,
        "es-ES" to TAKEOVER_ES,
        "pt-BR" to TAKEOVER_PT,
        "ja-JP" to TAKEOVER_JA,
        "de-DE" to TAKEOVER_DE,
        "fr-FR" to TAKEOVER_FR,
        "ko-KR" to TAKEOVER_KO,
    )

    /** 手机接管文案：语言 → 4 条；未覆盖语言落英文兜底，连续两条不重复。 */
    fun pickTakeover(context: Context): String {
        val locale = AppLocale.current(context)
        val pool = takeoverPools[locale] ?: TAKEOVER_EN
        val prefs = context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
        val key = KEY_PREFIX + "takeover"
        val last = prefs.getInt(key, -1)
        var index = pool.indices.random()
        if (pool.size > 1 && index == last) {
            index = (index + 1) % pool.size
        }
        prefs.edit().putInt(key, index).apply()
        return pool[index]
    }

    /** 打工人语气：语言 → 四档；未覆盖的语言回退标准池。 */
    private val officePools = mapOf(
        "zh-CN" to listOf(START_OFFICE_ZH, HALF_OFFICE_ZH, NEAR_OFFICE_ZH, ALMOST_OFFICE_ZH),
        "zh-TW" to listOf(START_OFFICE_ZHTW, HALF_OFFICE_ZHTW, NEAR_OFFICE_ZHTW, ALMOST_OFFICE_ZHTW),
        "en-US" to listOf(START_OFFICE_EN, HALF_OFFICE_EN, NEAR_OFFICE_EN, ALMOST_OFFICE_EN),
        "es-ES" to listOf(START_OFFICE_ES, HALF_OFFICE_ES, NEAR_OFFICE_ES, ALMOST_OFFICE_ES),
        "pt-BR" to listOf(START_OFFICE_PT, HALF_OFFICE_PT, NEAR_OFFICE_PT, ALMOST_OFFICE_PT),
        "ja-JP" to listOf(START_OFFICE_JA, HALF_OFFICE_JA, NEAR_OFFICE_JA, ALMOST_OFFICE_JA),
        "de-DE" to listOf(START_OFFICE_DE, HALF_OFFICE_DE, NEAR_OFFICE_DE, ALMOST_OFFICE_DE),
        "fr-FR" to listOf(START_OFFICE_FR, HALF_OFFICE_FR, NEAR_OFFICE_FR, ALMOST_OFFICE_FR),
        "ko-KR" to listOf(START_OFFICE_KO, HALF_OFFICE_KO, NEAR_OFFICE_KO, ALMOST_OFFICE_KO),
    )

    /** 语言 → [START, HALF, NEAR, ALMOST] 四档；新增语言加一条，未覆盖语言落英文兜底。 */
    private val pools = mapOf(
        "zh-CN" to listOf(START, HALF, NEAR, ALMOST),
        "zh-TW" to listOf(START_ZHTW, HALF_ZHTW, NEAR_ZHTW, ALMOST_ZHTW),
        "en-US" to listOf(START_EN, HALF_EN, NEAR_EN, ALMOST_EN),
        "es-ES" to listOf(START_ES, HALF_ES, NEAR_ES, ALMOST_ES),
        "pt-BR" to listOf(START_PT, HALF_PT, NEAR_PT, ALMOST_PT),
        "ja-JP" to listOf(START_JA, HALF_JA, NEAR_JA, ALMOST_JA),
        "de-DE" to listOf(START_DE, HALF_DE, NEAR_DE, ALMOST_DE),
        "fr-FR" to listOf(START_FR, HALF_FR, NEAR_FR, ALMOST_FR),
        "ko-KR" to listOf(START_KO, HALF_KO, NEAR_KO, ALMOST_KO),
    )

    /** 按完成度取一条文案；ratio 是 0.0 ~ 1.0 的完成比例。 */
    fun pick(context: Context, ratio: Double): String {
        val bucketIndex = when {
            ratio >= 0.75 -> 3
            ratio >= 0.5 -> 2
            ratio >= 0.25 -> 1
            else -> 0
        }
        val locale = AppLocale.current(context)
        val office = AppLocale.reminderTone(context) == "office"
        // 打工人语气且该语言有 office 池时优先，否则回退该语言的标准池，再兜底英文。
        val pool = (if (office) officePools[locale]?.getOrNull(bucketIndex) else null)
            ?: pools[locale]?.getOrNull(bucketIndex)
            ?: pools.getValue(AppLocale.DEFAULT)[bucketIndex]
        val prefs = context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
        // office 与标准两套池的下标各自独立，避免上一套的游标把这一套的第一条吃掉。
        val key = KEY_PREFIX + (if (office) "office_" else "") + BUCKETS[bucketIndex]
        val last = prefs.getInt(key, -1)
        var index = pool.indices.random()
        if (pool.size > 1 && index == last) {
            // 撞上上一条就顺移一格，既换了文案又不用重摇。
            index = (index + 1) % pool.size
        }
        prefs.edit().putInt(key, index).apply()
        return pool[index]
    }
}
