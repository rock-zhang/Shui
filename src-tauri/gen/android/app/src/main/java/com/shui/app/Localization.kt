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
        val raw = File(context.dataDir, "config_store.json").readText()
        when (val value = JSONObject(raw).opt("language")) {
            is String -> value
            else -> null
        }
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

    fun reminderTitle(context: Context): String = tr(context, "reminder.title")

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
        val pool = pools[AppLocale.current(context)]?.getOrNull(bucketIndex)
            ?: pools.getValue(AppLocale.DEFAULT)[bucketIndex]
        val prefs = context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
        val key = KEY_PREFIX + BUCKETS[bucketIndex]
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
