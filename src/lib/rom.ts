/**
 * 国产 ROM 的系统名与私有开关叫法。
 *
 * 为什么需要这个：ColorOS 的「应用速冻」、小米的「省电策略 → 无限制」、华为的
 * 「应用启动管理」说的是同一件事，但用户在自己手机上找不到我们写的那一个。
 * 文案里点名具体的系统名和开关名，用户才能照着找到；认不出品牌时一律走中性
 * 表述（「系统」「电池设置里对 Shui 的后台限制」），绝不硬写某一个 ROM 的名字。
 *
 * 英文兜底 + 逐语言覆写：ROM 界面在海外设备上本身就是英文菜单，英文文案按
 * 各 ROM 英文界面的真实菜单名写（Auto-Start Management、Autostart / No
 * restrictions、Background usage limits / Sleeping apps 等），不是把中文逐字
 * 翻译——用户在英文系统里要能照着找到同一处开关。除英文外的 8 种语言都有完整
 * 覆写；英文直接使用 fallback，新增语言未覆写时也自动落英文。
 *
 * 数据来源只有 Build.MANUFACTURER / Build.BRAND —— 这已经足够区分系统家族，
 * 再细的版本号（ColorOS 13/14、MIUI/HyperOS）拿不到，也不必区分：开关的叫法
 * 在同一家族里变化很小，实在改了用户也能靠「后台运行 / 省电」找到。
 */
import type { Locale } from "./i18n";
import type { Diagnostics, NotificationHealth } from "./mobile";

export type RomKey =
  | "coloros"
  | "hyperos"
  | "originos"
  | "harmony"
  | "flyme"
  | "oneui"
  | "native"
  | "unknown";

export interface RomProfile {
  key: RomKey;
  /** 系统显示名；null 表示认不出，文案用「系统」兜底。 */
  name: string | null;
  /** 「自启动」这一项在本系统的叫法。 */
  autostartLabel: string;
  /** 自启动在设置里的完整路径，用于照着点的逐步引导。 */
  autostartPath: string[];
  /** 进到该页后要打开的具体开关。 */
  autostartHint: string;
  /** 部分系统有两条常见入口。 */
  autostartAlt?: string;
  /**
   * 「允许完全后台行为 / 后台运行」这一项的叫法。
   *
   * 和自启动是两个独立开关，入口也往往不在同一个页面：只开自启动、
   * 不给完全后台行为，锁屏后仍会被冻结。所以两项必须分开引导。
   */
  backgroundLabel: string;
  /** 完全后台行为在设置里的完整路径。 */
  backgroundPath: string[];
  backgroundHint: string;
  backgroundAlt?: string;
  /** 省电 / 冻结类设置在该系统的位置与叫法，可直接接在「关闭…」后面。 */
  batteryLabel: string;
  /** 是否有「默认全关且无公开 API」的厂商私有开关，需要引导用户手动开一次。 */
  domestic: boolean;
}

/** 与语言无关的字段（key/domestic）提到外层，每个 ROM 只写一遍。 */
interface RomCopy {
  name: string | null;
  autostartLabel: string;
  autostartPath: string[];
  autostartHint: string;
  autostartAlt?: string;
  backgroundLabel: string;
  backgroundPath: string[];
  backgroundHint: string;
  backgroundAlt?: string;
  batteryLabel: string;
}

interface RomDefinition {
  domestic: boolean;
  /** 英文兜底文案，覆盖所有未显式覆写的语言。 */
  fallback: RomCopy;
  /** 逐语言覆写；新增语言无需在此登记，自动落英文兜底。 */
  overrides: Partial<Record<Locale, RomCopy>>;
}

const PROFILES: Record<RomKey, RomDefinition> = {
  coloros: {
    domestic: true,
    fallback: {
      name: "ColorOS",
      autostartLabel: "Auto-start",
      autostartPath: ["Settings", "Apps", "Auto-Start Management"],
      autostartHint: "Find Shui in the list and turn the switch on",
      autostartAlt: "Or: Security → Privacy → Auto-Start Management",
      backgroundLabel: "Allow background activity",
      backgroundPath: ["Settings", "Apps", "App management", "Shui", "Battery usage"],
      backgroundHint: "Select \"Allow background activity\"",
      batteryLabel: "App freeze in Battery usage",
    },
    overrides: {
      "zh-CN": {
        name: "ColorOS",
        autostartLabel: "允许自启动",
        autostartPath: ["设置", "应用", "自启动管理"],
        autostartHint: "在列表里找到 Shui，打开开关",
        autostartAlt: "或：手机管家 → 权限隐私 → 自启动管理",
        backgroundLabel: "允许完全后台行为",
        backgroundPath: ["设置", "应用", "应用管理", "Shui", "耗电管理"],
        backgroundHint: "选「允许完全后台行为」",
        batteryLabel: "耗电管理里的「应用速冻」",
      },
      "ja-JP": {
        name: "ColorOS",
        autostartLabel: "自動起動",
        autostartPath: ["設定", "アプリ", "自動起動の管理"],
        autostartHint: "一覧から Shui を見つけてスイッチをオンにします",
        autostartAlt: "または：セキュリティ → プライバシー → 自動起動の管理",
        backgroundLabel: "バックグラウンド動作を許可",
        backgroundPath: ["設定", "アプリ", "アプリ管理", "Shui", "バッテリー使用量"],
        backgroundHint: "「バックグラウンド動作を許可」を選択",
        batteryLabel: "バッテリー使用量の「アプリ凍結」",
      },
      "ko-KR": {
        name: "ColorOS",
        autostartLabel: "자동 시작 허용",
        autostartPath: ["설정", "앱", "자동 시작 관리"],
        autostartHint: "목록에서 Shui를 찾아 스위치를 켜세요",
        autostartAlt: "또는: 보안 → 개인정보 보호 → 자동 시작 관리",
        backgroundLabel: "백그라운드 활동 허용",
        backgroundPath: ["설정", "앱", "앱 관리", "Shui", "배터리 사용량"],
        backgroundHint: "「백그라운드 활동 허용」을 선택하세요",
        batteryLabel: "배터리 사용량의 「앱 동결」",
      },
      "zh-TW": {
        name: "ColorOS",
        autostartLabel: "允許自動啟動",
        autostartPath: ["設定", "應用程式", "自啟動管理"],
        autostartHint: "在清單中找到 Shui，開啟開關",
        autostartAlt: "或：手機管家 → 權限隱私 → 自啟動管理",
        backgroundLabel: "允許完全背景行為",
        backgroundPath: ["設定", "應用程式", "應用程式管理", "Shui", "耗電管理"],
        backgroundHint: "選「允許完全背景行為」",
        batteryLabel: "耗電管理裡的「應用程式速凍」",
      },
      "de-DE": {
        name: "ColorOS",
        autostartLabel: "Autostart",
        autostartPath: ["Einstellungen", "Apps", "Autostart verwalten"],
        autostartHint: "Shui in der Liste suchen und den Schalter aktivieren",
        autostartAlt: "Oder: Sicherheit → Datenschutz → Autostart verwalten",
        backgroundLabel: "Hintergrundaktivität zulassen",
        backgroundPath: ["Einstellungen", "Apps", "App-Verwaltung", "Shui", "Akkuverbrauch"],
        backgroundHint: "„Hintergrundaktivität zulassen“ auswählen",
        batteryLabel: "„Apps einfrieren“ im Akkuverbrauch",
      },
      "fr-FR": {
        name: "ColorOS",
        autostartLabel: "Démarrage automatique",
        autostartPath: ["Paramètres", "Applications", "Gestion du démarrage auto"],
        autostartHint: "Trouvez Shui dans la liste et activez le commutateur",
        autostartAlt: "Ou : Sécurité → Confidentialité → Gestion du démarrage auto",
        backgroundLabel: "Autoriser l'activité en arrière-plan",
        backgroundPath: ["Paramètres", "Applications", "Gestion des applis", "Shui", "Consommation de la batterie"],
        backgroundHint: "Sélectionnez « Autoriser l'activité en arrière-plan »",
        batteryLabel: "« Gel des applis » dans la consommation de la batterie",
      },
      "es-ES": {
        name: "ColorOS",
        autostartLabel: "Inicio automático",
        autostartPath: ["Ajustes", "Aplicaciones", "Gestión de inicio automático"],
        autostartHint: "Busca Shui en la lista y activa el interruptor",
        autostartAlt: "O: Seguridad → Privacidad → Gestión de inicio automático",
        backgroundLabel: "Permitir actividad en segundo plano",
        backgroundPath: ["Ajustes", "Aplicaciones", "Gestión de apps", "Shui", "Consumo de batería"],
        backgroundHint: "Selecciona «Permitir actividad en segundo plano»",
        batteryLabel: "«Congelar apps» en el consumo de batería",
      },
      "pt-BR": {
        name: "ColorOS",
        autostartLabel: "Início automático",
        autostartPath: ["Configurações", "Apps", "Gerenciamento de início automático"],
        autostartHint: "Encontre o Shui na lista e ative a chave",
        autostartAlt: "Ou: Segurança → Privacidade → Gerenciamento de início automático",
        backgroundLabel: "Permitir atividade em segundo plano",
        backgroundPath: ["Configurações", "Apps", "Gerenciamento de apps", "Shui", "Uso da bateria"],
        backgroundHint: "Selecione «Permitir atividade em segundo plano»",
        batteryLabel: "«Congelar apps» no uso da bateria",
      },
    },
  },
  hyperos: {
    domestic: true,
    fallback: {
      name: "Xiaomi (MIUI / HyperOS)",
      autostartLabel: "Autostart",
      autostartPath: ["Settings", "Apps", "Manage apps", "Shui"],
      autostartHint: "Turn on \"Autostart\"",
      autostartAlt: "Or: Security → App management → Permissions → Autostart",
      backgroundLabel: "Battery saver: No restrictions",
      backgroundPath: ["Settings", "Apps", "Manage apps", "Shui", "Battery saver"],
      backgroundHint: "Select \"No restrictions\"",
      batteryLabel: "\"No restrictions\" and \"Background activity\" in Battery saver",
    },
    overrides: {
      "zh-CN": {
        // 小米 / 红米同属一套体系，但老机型还叫 MIUI，写「小米系统」不会说错。
        name: "小米系统",
        autostartLabel: "自启动",
        autostartPath: ["设置", "应用设置", "应用管理", "Shui"],
        autostartHint: "打开「自启动」",
        autostartAlt: "或：手机管家 → 应用管理 → 权限 → 自启动",
        backgroundLabel: "省电策略：无限制",
        backgroundPath: ["设置", "应用设置", "应用管理", "Shui", "省电策略"],
        backgroundHint: "选「无限制」",
        batteryLabel: "省电策略里的「无限制」和「后台活动」",
      },
      "ja-JP": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "自動起動",
        autostartPath: ["設定", "アプリ", "アプリを管理", "Shui"],
        autostartHint: "「自動起動」をオンにします",
        autostartAlt: "または：セキュリティ → アプリ管理 → 権限 → 自動起動",
        backgroundLabel: "省電力：制限なし",
        backgroundPath: ["設定", "アプリ", "アプリを管理", "Shui", "省電力"],
        backgroundHint: "「制限なし」を選択",
        batteryLabel: "省電力の「制限なし」と「バックグラウンド動作」",
      },
      "ko-KR": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "자동 시작",
        autostartPath: ["설정", "앱", "앱 관리", "Shui"],
        autostartHint: "「자동 시작」을 켜세요",
        autostartAlt: "또는: 보안 → 앱 관리 → 권한 → 자동 시작",
        backgroundLabel: "배터리 절약: 제한 없음",
        backgroundPath: ["설정", "앱", "앱 관리", "Shui", "배터리 절약"],
        backgroundHint: "「제한 없음」을 선택하세요",
        batteryLabel: "배터리 절약의 「제한 없음」과 「백그라운드 활동」",
      },
      "zh-TW": {
        name: "小米系統",
        autostartLabel: "自啟動",
        autostartPath: ["設定", "應用程式設定", "應用程式管理", "Shui"],
        autostartHint: "開啟「自啟動」",
        autostartAlt: "或：手機管家 → 應用程式管理 → 權限 → 自啟動",
        backgroundLabel: "省電策略：無限制",
        backgroundPath: ["設定", "應用程式設定", "應用程式管理", "Shui", "省電策略"],
        backgroundHint: "選「無限制」",
        batteryLabel: "省電策略裡的「無限制」和「背景活動」",
      },
      "de-DE": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "Autostart",
        autostartPath: ["Einstellungen", "Apps", "Apps verwalten", "Shui"],
        autostartHint: "„Autostart“ aktivieren",
        autostartAlt: "Oder: Sicherheit → App-Verwaltung → Berechtigungen → Autostart",
        backgroundLabel: "Akku-Sparmodus: Keine Beschränkungen",
        backgroundPath: ["Einstellungen", "Apps", "Apps verwalten", "Shui", "Akku-Sparmodus"],
        backgroundHint: "„Keine Beschränkungen“ auswählen",
        batteryLabel: "„Keine Beschränkungen“ und „Hintergrundaktivität“ im Akku-Sparmodus",
      },
      "fr-FR": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "Démarrage automatique",
        autostartPath: ["Paramètres", "Applications", "Gérer les applis", "Shui"],
        autostartHint: "Activez « Démarrage automatique »",
        autostartAlt: "Ou : Sécurité → Gestion des applis → Autorisations → Démarrage auto",
        backgroundLabel: "Économiseur de batterie : Aucune restriction",
        backgroundPath: ["Paramètres", "Applications", "Gérer les applis", "Shui", "Économiseur de batterie"],
        backgroundHint: "Sélectionnez « Aucune restriction »",
        batteryLabel: "« Aucune restriction » et « Activité en arrière-plan » dans l'économiseur de batterie",
      },
      "es-ES": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "Inicio automático",
        autostartPath: ["Ajustes", "Aplicaciones", "Administrar aplicaciones", "Shui"],
        autostartHint: "Activa «Inicio automático»",
        autostartAlt: "O: Seguridad → Administrar aplicaciones → Permisos → Inicio automático",
        backgroundLabel: "Ahorro de batería: Sin restricciones",
        backgroundPath: ["Ajustes", "Aplicaciones", "Administrar aplicaciones", "Shui", "Ahorro de batería"],
        backgroundHint: "Selecciona «Sin restricciones»",
        batteryLabel: "«Sin restricciones» y «Actividad en segundo plano» en el ahorro de batería",
      },
      "pt-BR": {
        name: "Xiaomi (MIUI / HyperOS)",
        autostartLabel: "Início automático",
        autostartPath: ["Configurações", "Apps", "Gerenciar apps", "Shui"],
        autostartHint: "Ative «Início automático»",
        autostartAlt: "Ou: Segurança → Gerenciar apps → Permissões → Início automático",
        backgroundLabel: "Economia de bateria: Sem restrições",
        backgroundPath: ["Configurações", "Apps", "Gerenciar apps", "Shui", "Economia de bateria"],
        backgroundHint: "Selecione «Sem restrições»",
        batteryLabel: "«Sem restrições» e «Atividade em segundo plano» na economia de bateria",
      },
    },
  },
  originos: {
    domestic: true,
    fallback: {
      name: "OriginOS",
      autostartLabel: "Autostart",
      autostartPath: ["Settings", "Apps & permissions", "Permission management", "Autostart"],
      autostartHint: "Turn Shui's switch on",
      autostartAlt: "Or: iManager → App management → Permission management → Autostart",
      backgroundLabel: "Background power consumption",
      backgroundPath: ["Settings", "Apps & permissions", "App management", "Shui", "Battery"],
      backgroundHint: "Select \"Allow background power consumption\"",
      batteryLabel: "Background power consumption restrictions",
    },
    overrides: {
      "zh-CN": {
        name: "OriginOS",
        autostartLabel: "自启动",
        autostartPath: ["设置", "应用与权限", "权限管理", "自启动"],
        autostartHint: "打开 Shui 的开关",
        autostartAlt: "或：i 管家 → 应用管理 → 权限管理 → 自启动",
        backgroundLabel: "后台高耗电",
        backgroundPath: ["设置", "应用与权限", "应用管理", "Shui", "耗电"],
        backgroundHint: "选「允许后台高耗电」",
        batteryLabel: "后台耗电管理里的限制项",
      },
      "ja-JP": {
        name: "OriginOS",
        autostartLabel: "自動起動",
        autostartPath: ["設定", "アプリと権限", "権限管理", "自動起動"],
        autostartHint: "Shui のスイッチをオンにします",
        autostartAlt: "または：iManager → アプリ管理 → 権限管理 → 自動起動",
        backgroundLabel: "バックグラウンド高消費電力",
        backgroundPath: ["設定", "アプリと権限", "アプリ管理", "Shui", "バッテリー"],
        backgroundHint: "「バックグラウンド高消費電力を許可」を選択",
        batteryLabel: "バックグラウンド消費電力の制限項目",
      },
      "ko-KR": {
        name: "OriginOS",
        autostartLabel: "자동 시작",
        autostartPath: ["설정", "앱 및 권한", "권한 관리", "자동 시작"],
        autostartHint: "Shui 스위치를 켜세요",
        autostartAlt: "또는: iManager → 앱 관리 → 권한 관리 → 자동 시작",
        backgroundLabel: "백그라운드 고전력",
        backgroundPath: ["설정", "앱 및 권한", "앱 관리", "Shui", "배터리"],
        backgroundHint: "「백그라운드 고전력 허용」을 선택하세요",
        batteryLabel: "백그라운드 소비 전력 관리의 제한 항목",
      },
      "zh-TW": {
        name: "OriginOS",
        autostartLabel: "自啟動",
        autostartPath: ["設定", "應用程式與權限", "權限管理", "自啟動"],
        autostartHint: "開啟 Shui 的開關",
        autostartAlt: "或：i 管家 → 應用程式管理 → 權限管理 → 自啟動",
        backgroundLabel: "背景高耗電",
        backgroundPath: ["設定", "應用程式與權限", "應用程式管理", "Shui", "耗電"],
        backgroundHint: "選「允許背景高耗電」",
        batteryLabel: "背景耗電管理裡的限制項",
      },
      "de-DE": {
        name: "OriginOS",
        autostartLabel: "Autostart",
        autostartPath: ["Einstellungen", "Apps & Berechtigungen", "Berechtigungsverwaltung", "Autostart"],
        autostartHint: "Shuis Schalter aktivieren",
        autostartAlt: "Oder: iManager → App-Verwaltung → Berechtigungsverwaltung → Autostart",
        backgroundLabel: "Hoher Hintergrundstromverbrauch",
        backgroundPath: ["Einstellungen", "Apps & Berechtigungen", "App-Verwaltung", "Shui", "Akku"],
        backgroundHint: "„Hohen Hintergrundstromverbrauch zulassen“ auswählen",
        batteryLabel: "Einschränkungen in der Hintergrundstromverwaltung",
      },
      "fr-FR": {
        name: "OriginOS",
        autostartLabel: "Démarrage auto",
        autostartPath: ["Paramètres", "Applis et autorisations", "Gestion des autorisations", "Démarrage auto"],
        autostartHint: "Activez le commutateur de Shui",
        autostartAlt: "Ou : iManager → Gestion des applis → Gestion des autorisations → Démarrage auto",
        backgroundLabel: "Forte consommation en arrière-plan",
        backgroundPath: ["Paramètres", "Applis et autorisations", "Gestion des applis", "Shui", "Batterie"],
        backgroundHint: "Sélectionnez « Autoriser la forte consommation en arrière-plan »",
        batteryLabel: "Restrictions de consommation en arrière-plan",
      },
      "es-ES": {
        name: "OriginOS",
        autostartLabel: "Inicio automático",
        autostartPath: ["Ajustes", "Apps y permisos", "Gestión de permisos", "Inicio automático"],
        autostartHint: "Activa el interruptor de Shui",
        autostartAlt: "O: iManager → Gestión de apps → Gestión de permisos → Inicio automático",
        backgroundLabel: "Alto consumo en segundo plano",
        backgroundPath: ["Ajustes", "Apps y permisos", "Gestión de apps", "Shui", "Batería"],
        backgroundHint: "Selecciona «Permitir alto consumo en segundo plano»",
        batteryLabel: "Restricciones de consumo en segundo plano",
      },
      "pt-BR": {
        name: "OriginOS",
        autostartLabel: "Início automático",
        autostartPath: ["Configurações", "Apps e permissões", "Gerenciamento de permissões", "Início automático"],
        autostartHint: "Ative a chave do Shui",
        autostartAlt: "Ou: iManager → Gerenciamento de apps → Gerenciamento de permissões → Início automático",
        backgroundLabel: "Alto consumo em segundo plano",
        backgroundPath: ["Configurações", "Apps e permissões", "Gerenciamento de apps", "Shui", "Bateria"],
        backgroundHint: "Selecione «Permitir alto consumo em segundo plano»",
        batteryLabel: "Restrições de consumo em segundo plano",
      },
    },
  },
  harmony: {
    domestic: true,
    fallback: {
      name: "HarmonyOS",
      autostartLabel: "Auto-launch",
      autostartPath: ["Settings", "Apps & services", "App launch", "Shui"],
      autostartHint: "Turn off \"Manage automatically\", then turn on \"Auto-launch\"",
      backgroundLabel: "Run in background",
      backgroundPath: ["Settings", "Apps & services", "App launch", "Shui"],
      backgroundHint: "Same page as auto-launch — turn on \"Run in background\"",
      batteryLabel: "\"Run in background\" in App launch",
    },
    overrides: {
      "zh-CN": {
        name: "HarmonyOS",
        autostartLabel: "自启动",
        autostartPath: ["设置", "应用和服务", "应用启动管理", "Shui"],
        autostartHint: "关掉「自动管理」，打开「允许自启动」",
        backgroundLabel: "允许后台活动",
        backgroundPath: ["设置", "应用和服务", "应用启动管理", "Shui"],
        backgroundHint: "和自启动同一页，打开「允许后台活动」",
        batteryLabel: "应用启动管理里的「允许后台活动」",
      },
      "ja-JP": {
        name: "HarmonyOS",
        autostartLabel: "自動起動",
        autostartPath: ["設定", "アプリとサービス", "アプリ起動管理", "Shui"],
        autostartHint: "「自動管理」をオフにしてから「自動起動」をオンにします",
        backgroundLabel: "バックグラウンド動作を許可",
        backgroundPath: ["設定", "アプリとサービス", "アプリ起動管理", "Shui"],
        backgroundHint: "自動起動と同じ画面で「バックグラウンド動作を許可」をオンにします",
        batteryLabel: "アプリ起動管理の「バックグラウンド動作許可」",
      },
      "ko-KR": {
        name: "HarmonyOS",
        autostartLabel: "자동 실행",
        autostartPath: ["설정", "앱 및 서비스", "앱 시작 관리", "Shui"],
        autostartHint: "「자동 관리」를 끄고 「자동 실행」을 켜세요",
        backgroundLabel: "백그라운드 활동 허용",
        backgroundPath: ["설정", "앱 및 서비스", "앱 시작 관리", "Shui"],
        backgroundHint: "자동 실행과 같은 화면에서 「백그라운드 활동 허용」을 켜세요",
        batteryLabel: "앱 시작 관리의 「백그라운드 활동 허용」",
      },
      "zh-TW": {
        name: "HarmonyOS",
        autostartLabel: "自啟動",
        autostartPath: ["設定", "應用程式與服務", "應用程式啟動管理", "Shui"],
        autostartHint: "關掉「自動管理」，開啟「允許自啟動」",
        backgroundLabel: "允許背景活動",
        backgroundPath: ["設定", "應用程式與服務", "應用程式啟動管理", "Shui"],
        backgroundHint: "和自啟動同一頁，開啟「允許背景活動」",
        batteryLabel: "應用程式啟動管理裡的「允許背景活動」",
      },
      "de-DE": {
        name: "HarmonyOS",
        autostartLabel: "Autostart",
        autostartPath: ["Einstellungen", "Apps & Dienste", "App-Start", "Shui"],
        autostartHint: "„Automatisch verwalten“ deaktivieren, dann „Autostart“ aktivieren",
        backgroundLabel: "Im Hintergrund ausführen",
        backgroundPath: ["Einstellungen", "Apps & Dienste", "App-Start", "Shui"],
        backgroundHint: "Gleiche Seite wie Autostart – „Im Hintergrund ausführen“ aktivieren",
        batteryLabel: "„Im Hintergrund ausführen“ im App-Start",
      },
      "fr-FR": {
        name: "HarmonyOS",
        autostartLabel: "Lancement auto",
        autostartPath: ["Paramètres", "Applis et services", "Lancement d'applications", "Shui"],
        autostartHint: "Désactivez « Gestion automatique », puis activez « Lancement auto »",
        backgroundLabel: "Exécution en arrière-plan",
        backgroundPath: ["Paramètres", "Applis et services", "Lancement d'applications", "Shui"],
        backgroundHint: "Même page que le lancement auto — activez « Exécution en arrière-plan »",
        batteryLabel: "« Exécution en arrière-plan » dans le lancement d'applications",
      },
      "es-ES": {
        name: "HarmonyOS",
        autostartLabel: "Inicio automático",
        autostartPath: ["Ajustes", "Apps y servicios", "Inicio de apps", "Shui"],
        autostartHint: "Desactiva «Gestión automática» y activa «Inicio automático»",
        backgroundLabel: "Ejecutar en segundo plano",
        backgroundPath: ["Ajustes", "Apps y servicios", "Inicio de apps", "Shui"],
        backgroundHint: "Misma página que el inicio automático: activa «Ejecutar en segundo plano»",
        batteryLabel: "«Ejecutar en segundo plano» en el inicio de apps",
      },
      "pt-BR": {
        name: "HarmonyOS",
        autostartLabel: "Início automático",
        autostartPath: ["Configurações", "Apps e serviços", "Inicialização de apps", "Shui"],
        autostartHint: "Desative «Gerenciar automaticamente» e ative «Início automático»",
        backgroundLabel: "Executar em segundo plano",
        backgroundPath: ["Configurações", "Apps e serviços", "Inicialização de apps", "Shui"],
        backgroundHint: "Mesma página do início automático — ative «Executar em segundo plano»",
        batteryLabel: "«Executar em segundo plano» na inicialização de apps",
      },
    },
  },
  flyme: {
    domestic: true,
    fallback: {
      name: "Flyme",
      autostartLabel: "Autostart",
      autostartPath: ["Security", "Permission management", "Auto-start management", "Shui"],
      autostartHint: "Turn the switch on",
      backgroundLabel: "Background running",
      backgroundPath: ["Settings", "App management", "Shui", "Battery usage"],
      backgroundHint: "Allow background running",
      batteryLabel: "Standby power consumption restrictions",
    },
    overrides: {
      "zh-CN": {
        name: "Flyme",
        autostartLabel: "自启动",
        autostartPath: ["手机管家", "权限管理", "自启动管理", "Shui"],
        autostartHint: "打开开关",
        backgroundLabel: "后台运行",
        backgroundPath: ["设置", "应用管理", "Shui", "耗电管理"],
        backgroundHint: "允许后台运行",
        batteryLabel: "待机耗电管理里的限制项",
      },
      "ja-JP": {
        name: "Flyme",
        autostartLabel: "自動起動",
        autostartPath: ["セキュリティ", "権限管理", "自動起動管理", "Shui"],
        autostartHint: "スイッチをオンにします",
        backgroundLabel: "バックグラウンド実行",
        backgroundPath: ["設定", "アプリ管理", "Shui", "バッテリー使用量"],
        backgroundHint: "バックグラウンド実行を許可",
        batteryLabel: "待機時の消費電力制限",
      },
      "ko-KR": {
        name: "Flyme",
        autostartLabel: "자동 시작",
        autostartPath: ["보안", "권한 관리", "자동 시작 관리", "Shui"],
        autostartHint: "스위치를 켜세요",
        backgroundLabel: "백그라운드 실행",
        backgroundPath: ["설정", "앱 관리", "Shui", "배터리 사용량"],
        backgroundHint: "백그라운드 실행 허용",
        batteryLabel: "대기 소비 전력 관리의 제한 항목",
      },
      "zh-TW": {
        name: "Flyme",
        autostartLabel: "自啟動",
        autostartPath: ["手機管家", "權限管理", "自啟動管理", "Shui"],
        autostartHint: "開啟開關",
        backgroundLabel: "背景運行",
        backgroundPath: ["設定", "應用程式管理", "Shui", "耗電管理"],
        backgroundHint: "允許背景運行",
        batteryLabel: "待機耗電管理裡的限制項",
      },
      "de-DE": {
        name: "Flyme",
        autostartLabel: "Autostart",
        autostartPath: ["Sicherheit", "Berechtigungsverwaltung", "Autostart-Verwaltung", "Shui"],
        autostartHint: "Schalter aktivieren",
        backgroundLabel: "Hintergrundausführung",
        backgroundPath: ["Einstellungen", "App-Verwaltung", "Shui", "Akkuverbrauch"],
        backgroundHint: "Hintergrundausführung zulassen",
        batteryLabel: "Einschränkungen im Standby-Akkuverbrauch",
      },
      "fr-FR": {
        name: "Flyme",
        autostartLabel: "Démarrage auto",
        autostartPath: ["Sécurité", "Gestion des autorisations", "Gestion du démarrage auto", "Shui"],
        autostartHint: "Activez le commutateur",
        backgroundLabel: "Exécution en arrière-plan",
        backgroundPath: ["Paramètres", "Gestion des applis", "Shui", "Consommation de la batterie"],
        backgroundHint: "Autorisez l'exécution en arrière-plan",
        batteryLabel: "Restrictions de consommation en veille",
      },
      "es-ES": {
        name: "Flyme",
        autostartLabel: "Inicio automático",
        autostartPath: ["Seguridad", "Gestión de permisos", "Gestión de inicio automático", "Shui"],
        autostartHint: "Activa el interruptor",
        backgroundLabel: "Ejecución en segundo plano",
        backgroundPath: ["Ajustes", "Gestión de apps", "Shui", "Consumo de batería"],
        backgroundHint: "Permite la ejecución en segundo plano",
        batteryLabel: "Restricciones de consumo en reposo",
      },
      "pt-BR": {
        name: "Flyme",
        autostartLabel: "Início automático",
        autostartPath: ["Segurança", "Gerenciamento de permissões", "Gerenciamento de início automático", "Shui"],
        autostartHint: "Ative a chave",
        backgroundLabel: "Execução em segundo plano",
        backgroundPath: ["Configurações", "Gerenciamento de apps", "Shui", "Uso da bateria"],
        backgroundHint: "Permita a execução em segundo plano",
        batteryLabel: "Restrições de consumo em espera",
      },
    },
  },
  oneui: {
    domestic: true,
    fallback: {
      name: "One UI",
      autostartLabel: "Auto run",
      autostartPath: ["Settings", "Battery", "Background usage limits", "Sleeping apps"],
      autostartHint: "Remove Shui from Sleeping apps and allow auto run",
      backgroundLabel: "Allow background activity",
      backgroundPath: ["Settings", "Apps", "Shui", "Battery"],
      backgroundHint: "Turn on \"Allow background activity\"",
      batteryLabel: "\"Background usage limits\" in Battery settings",
    },
    overrides: {
      "zh-CN": {
        name: "One UI",
        autostartLabel: "自动运行",
        autostartPath: ["设置", "电池", "后台使用限制", "休眠应用"],
        autostartHint: "把 Shui 移出休眠应用，允许自动运行",
        backgroundLabel: "允许后台活动",
        backgroundPath: ["设置", "应用", "Shui", "电池"],
        backgroundHint: "打开「允许后台活动」",
        batteryLabel: "电池设置里的「后台使用限制」",
      },
      "ja-JP": {
        name: "One UI",
        autostartLabel: "自動実行",
        autostartPath: ["設定", "バッテリー", "バックグラウンド使用制限", "スリープ中のアプリ"],
        autostartHint: "Shui をスリープ中のアプリから外し、自動実行を許可します",
        backgroundLabel: "バックグラウンドでのアクティビティを許可",
        backgroundPath: ["設定", "アプリ", "Shui", "バッテリー"],
        backgroundHint: "「バックグラウンドでのアクティビティを許可」をオンにします",
        batteryLabel: "バッテリー設定の「バックグラウンド使用制限」",
      },
      "ko-KR": {
        name: "One UI",
        autostartLabel: "자동 실행",
        autostartPath: ["설정", "배터리", "백그라운드 사용 제한", "절전 앱"],
        autostartHint: "Shui를 절전 앱에서 빼고 자동 실행을 허용하세요",
        backgroundLabel: "백그라운드 활동 허용",
        backgroundPath: ["설정", "앱", "Shui", "배터리"],
        backgroundHint: "「백그라운드 활동 허용」을 켜세요",
        batteryLabel: "배터리 설정의 「백그라운드 사용 제한」",
      },
      "zh-TW": {
        name: "One UI",
        autostartLabel: "自動執行",
        autostartPath: ["設定", "電池", "背景使用限制", "休眠應用程式"],
        autostartHint: "把 Shui 移出休眠應用程式，允許自動執行",
        backgroundLabel: "允許背景活動",
        backgroundPath: ["設定", "應用程式", "Shui", "電池"],
        backgroundHint: "開啟「允許背景活動」",
        batteryLabel: "電池設定裡的「背景使用限制」",
      },
      "de-DE": {
        name: "One UI",
        autostartLabel: "Automatisch ausführen",
        autostartPath: ["Einstellungen", "Akku", "Nutzungslimits im Hintergrund", "Schlafende Apps"],
        autostartHint: "Shui aus „Schlafende Apps“ entfernen und Autostart zulassen",
        backgroundLabel: "Aktivität im Hintergrund zulassen",
        backgroundPath: ["Einstellungen", "Apps", "Shui", "Akku"],
        backgroundHint: "„Aktivität im Hintergrund zulassen“ aktivieren",
        batteryLabel: "„Nutzungslimits im Hintergrund“ in den Akku-Einstellungen",
      },
      "fr-FR": {
        name: "One UI",
        autostartLabel: "Exécution auto",
        autostartPath: ["Paramètres", "Batterie", "Limites d'utilisation en arrière-plan", "Applis en veille"],
        autostartHint: "Retirez Shui des applis en veille et autorisez l'exécution auto",
        backgroundLabel: "Autoriser l'activité en arrière-plan",
        backgroundPath: ["Paramètres", "Applications", "Shui", "Batterie"],
        backgroundHint: "Activez « Autoriser l'activité en arrière-plan »",
        batteryLabel: "« Limites d'utilisation en arrière-plan » dans les réglages de batterie",
      },
      "es-ES": {
        name: "One UI",
        autostartLabel: "Ejecución automática",
        autostartPath: ["Ajustes", "Batería", "Límites de uso en segundo plano", "Aplicaciones inactivas"],
        autostartHint: "Saca Shui de las aplicaciones inactivas y permite la ejecución automática",
        backgroundLabel: "Permitir actividad en segundo plano",
        backgroundPath: ["Ajustes", "Aplicaciones", "Shui", "Batería"],
        backgroundHint: "Activa «Permitir actividad en segundo plano»",
        batteryLabel: "«Límites de uso en segundo plano» en los ajustes de batería",
      },
      "pt-BR": {
        name: "One UI",
        autostartLabel: "Execução automática",
        autostartPath: ["Configurações", "Bateria", "Limites de uso em segundo plano", "Apps em suspensão"],
        autostartHint: "Remova o Shui das apps em suspensão e permita a execução automática",
        backgroundLabel: "Permitir atividade em segundo plano",
        backgroundPath: ["Configurações", "Apps", "Shui", "Bateria"],
        backgroundHint: "Ative «Permitir atividade em segundo plano»",
        batteryLabel: "«Limites de uso em segundo plano» nas configurações de bateria",
      },
    },
  },
  native: {
    domestic: false,
    fallback: {
      // 原生 Android 没有独立的自启动 / 后台开关，只有 Doze 电池优化这一道。
      // 这里的三组字段只是接口占位：体检卡与引导在 native 档下都不渲染它们，
      // 统一换成一句「本机不需要设置」。填英文真值，避免误用时露出中文。
      name: "Android",
      autostartLabel: "Auto-start",
      autostartPath: ["Settings", "Apps", "Shui"],
      autostartHint: "This system has no separate auto-start switch",
      backgroundLabel: "Background limits",
      backgroundPath: ["Settings", "Apps", "Shui", "Battery"],
      backgroundHint: "Only battery optimization limits background activity",
      batteryLabel: "Battery optimization",
    },
    overrides: {
      "zh-CN": {
        name: null,
        autostartLabel: "自启动",
        autostartPath: ["设置", "应用", "Shui"],
        autostartHint: "本机系统没有独立的自启动开关",
        backgroundLabel: "后台限制",
        backgroundPath: ["设置", "应用", "Shui", "电池"],
        backgroundHint: "只有电池优化会限制后台",
        batteryLabel: "电池优化",
      },
    },
  },
  unknown: {
    domestic: false,
    fallback: {
      name: null,
      autostartLabel: "Allow auto-start",
      autostartPath: ["Settings", "App management", "Shui"],
      autostartHint: "Find \"Autostart\" and turn it on",
      backgroundLabel: "Allow background running",
      backgroundPath: ["Settings", "App management", "Shui", "Battery usage"],
      backgroundHint: "Allow Shui to run in the background",
      batteryLabel: "Background restrictions for Shui in Battery settings",
    },
    overrides: {
      "zh-CN": {
        // 认不出就不点名：硬写品牌比不写更容易误导。
        name: null,
        autostartLabel: "允许自启动",
        autostartPath: ["设置", "应用管理", "Shui"],
        autostartHint: "找到「自启动」并打开",
        backgroundLabel: "允许后台运行",
        backgroundPath: ["设置", "应用管理", "Shui", "耗电管理"],
        backgroundHint: "允许 Shui 后台运行",
        batteryLabel: "电池设置里对 Shui 的后台限制",
      },
      "ja-JP": {
        name: null,
        autostartLabel: "自動起動を許可",
        autostartPath: ["設定", "アプリ管理", "Shui"],
        autostartHint: "「自動起動」を見つけてオンにします",
        backgroundLabel: "バックグラウンド実行を許可",
        backgroundPath: ["設定", "アプリ管理", "Shui", "バッテリー使用量"],
        backgroundHint: "Shui のバックグラウンド実行を許可します",
        batteryLabel: "バッテリー設定の Shui のバックグラウンド制限",
      },
      "ko-KR": {
        name: null,
        autostartLabel: "자동 시작 허용",
        autostartPath: ["설정", "앱 관리", "Shui"],
        autostartHint: "「자동 시작」을 찾아 켜세요",
        backgroundLabel: "백그라운드 실행 허용",
        backgroundPath: ["설정", "앱 관리", "Shui", "배터리 사용량"],
        backgroundHint: "Shui의 백그라운드 실행을 허용하세요",
        batteryLabel: "배터리 설정의 Shui 백그라운드 제한",
      },
      "zh-TW": {
        name: null,
        autostartLabel: "允許自啟動",
        autostartPath: ["設定", "應用程式管理", "Shui"],
        autostartHint: "找到「自啟動」並開啟",
        backgroundLabel: "允許背景運行",
        backgroundPath: ["設定", "應用程式管理", "Shui", "耗電管理"],
        backgroundHint: "允許 Shui 背景運行",
        batteryLabel: "電池設定裡對 Shui 的背景限制",
      },
      "de-DE": {
        name: null,
        autostartLabel: "Autostart zulassen",
        autostartPath: ["Einstellungen", "App-Verwaltung", "Shui"],
        autostartHint: "„Autostart“ suchen und aktivieren",
        backgroundLabel: "Hintergrundausführung zulassen",
        backgroundPath: ["Einstellungen", "App-Verwaltung", "Shui", "Akkuverbrauch"],
        backgroundHint: "Shui die Ausführung im Hintergrund erlauben",
        batteryLabel: "Hintergrundeinschränkungen für Shui in den Akku-Einstellungen",
      },
      "fr-FR": {
        name: null,
        autostartLabel: "Autoriser le démarrage auto",
        autostartPath: ["Paramètres", "Gestion des applis", "Shui"],
        autostartHint: "Trouvez « Démarrage auto » et activez-le",
        backgroundLabel: "Autoriser l'exécution en arrière-plan",
        backgroundPath: ["Paramètres", "Gestion des applis", "Shui", "Consommation de la batterie"],
        backgroundHint: "Autorisez Shui à s'exécuter en arrière-plan",
        batteryLabel: "Restrictions d'arrière-plan pour Shui dans les réglages de batterie",
      },
      "es-ES": {
        name: null,
        autostartLabel: "Permitir inicio automático",
        autostartPath: ["Ajustes", "Gestión de apps", "Shui"],
        autostartHint: "Busca «Inicio automático» y actívalo",
        backgroundLabel: "Permitir ejecución en segundo plano",
        backgroundPath: ["Ajustes", "Gestión de apps", "Shui", "Consumo de batería"],
        backgroundHint: "Permite que Shui se ejecute en segundo plano",
        batteryLabel: "Restricciones en segundo plano para Shui en los ajustes de batería",
      },
      "pt-BR": {
        name: null,
        autostartLabel: "Permitir início automático",
        autostartPath: ["Configurações", "Gerenciamento de apps", "Shui"],
        autostartHint: "Encontre «Início automático» e ative",
        backgroundLabel: "Permitir execução em segundo plano",
        backgroundPath: ["Configurações", "Gerenciamento de apps", "Shui", "Uso da bateria"],
        backgroundHint: "Permita que o Shui seja executado em segundo plano",
        batteryLabel: "Restrições em segundo plano do Shui nas configurações de bateria",
      },
    },
  },
};

function buildProfile(key: RomKey, locale: Locale, domestic: boolean): RomProfile {
  const { fallback, overrides } = PROFILES[key];
  return { key, domestic, ...(overrides[locale] ?? fallback) };
}

/** 按厂商信息识别系统家族；认不出返回中性档案。 */
export function romProfile(
  manufacturer?: string | null,
  brand?: string | null,
  locale: Locale = "zh-CN"
): RomProfile {
  const text = `${manufacturer ?? ""} ${brand ?? ""}`.trim().toLowerCase();
  if (!text) return buildProfile("unknown", locale, false);

  if (/(oppo|realme|oneplus|coloros)/.test(text)) return buildProfile("coloros", locale, true);
  if (/(xiaomi|redmi|poco|miui|hyperos)/.test(text)) return buildProfile("hyperos", locale, true);
  if (/(vivo|iqoo)/.test(text)) return buildProfile("originos", locale, true);
  if (/(huawei|honor)/.test(text)) return buildProfile("harmony", locale, true);
  if (/meizu/.test(text)) return buildProfile("flyme", locale, true);
  if (/samsung/.test(text)) return buildProfile("oneui", locale, true);

  // 原生 Android 阵营：Google Pixel、Motorola、Nothing、Sony、Nokia/HMD、Fairphone。
  // 这些 ROM 不叠自己的应用级开关，应用装完就能收 BOOT_COMPLETED，唯一的节能
  // 机制是 Doze + App Standby。所以体检卡与引导在 native 档下只保留电池优化一道，
  // 不再引导用户去系统里找一个不存在的「自启动」菜单。
  if (/(google|motorola|nothing|sony|hmd|nokia|fairphone)/.test(text)) {
    return buildProfile("native", locale, false);
  }

  // 华硕 / 联想这类少见的国产 ROM：认不出具体系统，但「应用级开关默认全关」
  // 的共性成立，仍按国内系统处理，避免引导对它们整段消失。
  if (/(asus|lenovo|zuk)/.test(text)) return buildProfile("unknown", locale, true);
  return buildProfile("unknown", locale, false);
}

/** 已识别的档案切换语言时用：保留 key 与 domestic，只换文案。 */
export function localizeRomProfile(profile: RomProfile, locale: Locale): RomProfile {
  return buildProfile(profile.key, locale, profile.domestic);
}

export function romFromHealth(
  health: NotificationHealth | null,
  locale: Locale = "zh-CN"
): RomProfile {
  return romProfile(health?.manufacturer, health?.brand, locale);
}

export function romFromDiagnostics(
  diag: Diagnostics | null,
  locale: Locale = "zh-CN"
): RomProfile {
  return romProfile(diag?.manufacturer, diag?.brand, locale);
}
