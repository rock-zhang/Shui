/**
 * 西班牙语词典。key 必须与 zh-CN.ts 完全对齐，由 satisfies 在编译期保证。
 * 未覆盖行为（如 12/24 小时制）沿用各功能点的按语言分支：西语区惯用 24 小时制。
 */
import type { MessageKey } from "./zh-CN";

export const esES = {
  "common.system": "Según el sistema",
  "common.light": "Claro",
  "common.dark": "Oscuro",
  "common.cancel": "Cancelar",
  "common.refresh": "Actualizar",

  "common.manualDrink.label": "Registrar una bebida",
  "common.manualDrink.title": "Registra lo que acabas de beber",
  "common.manualDrink.description":
    "Se registra con la fecha local actual; puedes añadirlo en cualquier momento aunque uses las notificaciones del sistema.",
  "common.manualDrink.retry": "Reintentar",
  "common.manualDrink.saving": "Guardando...",
  "common.manualDrink.uncertain":
    "No se pudo confirmar el guardado. Toca reintentar; la misma bebida no se contará dos veces.",
  "common.manualDrink.editQuickAmounts": "Editar cantidades rápidas",
  "common.manualDrink.decrease": "Reducir",
  "common.manualDrink.increase": "Aumentar",
  "common.manualDrink.resetQuickAmounts": "Restablecer valores",
  "common.manualDrink.done": "Listo",
  "common.manualDrink.quickAmountsSaveFailed":
    "No se pudieron guardar las cantidades rápidas. Inténtalo de nuevo.",
  "common.manualDrink.typeLabel": "Tipo de bebida",
  "common.manualDrink.moreTypes": "Más",

  "drink.group.hydration": "Hidratación diaria",
  "drink.group.dairy": "Leches y bebidas vegetales",
  "drink.group.sweet": "Bebidas dulces y energéticas",
  "drink.group.other": "Alcohol y sopas",
  "drink.type.water": "Agua",
  "drink.type.sparkling": "Agua con gas",
  "drink.type.tea": "Té",
  "drink.type.coffee": "Café",
  "drink.type.milk": "Leche",
  "drink.type.yogurt": "Yogur",
  "drink.type.soy_milk": "Leche de soja",
  "drink.type.coconut": "Agua de coco",
  "drink.type.juice": "Zumo",
  "drink.type.soda": "Refresco",
  "drink.type.bubble_tea": "Té de burbujas",
  "drink.type.energy": "Bebida energética",
  "drink.type.beer": "Cerveza",
  "drink.type.wine": "Vino",
  "drink.type.soup": "Sopa",
  "drink.type.other": "Otro",

  "common.details.title": "Detalle de bebidas",
  "common.details.description":
    "Muestra el rango de fechas seleccionado. Deshacer solo corrige los registros de bebida, no el número de recordatorios. Los registros antiguos sin identificador son solo de lectura.",
  "common.details.empty": "Aún no hay registros de bebida",
  "common.details.undoSuccess": "Deshecho. Las estadísticas se han vuelto a cargar.",
  "common.details.undoFailed":
    "No se pudo confirmar la anulación. Inténtalo de nuevo; repetirla no descontará dos veces.",
  "common.details.untracked":
    "Cantidad antigua sin entradas: {amount} ml (no se puede deshacer por entrada)",
  "common.details.unknownTime": "Hora desconocida",
  "common.details.confirmUndo": "¿Anular este registro?",
  "common.details.undoing": "Anulando",
  "common.details.confirm": "Confirmar",
  "common.details.undo": "Deshacer",
  "common.details.legacy": "Antiguo · solo lectura",

  "language.title": "Idioma",
  "language.system": "Según el sistema",

  "settings.general.title": "General",
  "settings.general.autoStart.title": "Iniciar al encender",
  "settings.general.autoStart.description":
    "Inicia la cuenta atrás en segundo plano al iniciar sesión, sin abrir ventanas; abre las preferencias desde la bandeja",
  "settings.general.countdown.title": "Cuenta atrás",
  "settings.general.countdown.description":
    "Muestra la cuenta atrás en la barra de menú; disponible en macOS y Linux",
  "settings.general.fullScreen.title": "Recordatorio a pantalla completa",
  "settings.general.fullScreen.description":
    "Si se activa, los recordatorios se muestran a pantalla completa; si no, se usan las notificaciones del sistema",
  "settings.general.fullScreen.turnOffToast":
    "Los recordatorios usarán las notificaciones del sistema. Asegúrate de permitir que Shui envíe notificaciones",
  "settings.general.fullScreen.authorize": "Autorizar",
  "settings.general.fullScreen.scopeTitle": "Pantallas para los recordatorios a pantalla completa",
  "settings.general.fullScreen.scopeDescription":
    "Con varias pantallas, muestra el recordatorio en una sola para no bloquear el trabajo en las demás",
  "settings.general.fullScreen.scopeAll": "Todas las pantallas",
  "settings.general.fullScreen.scopePrimary": "Solo la pantalla principal",
  "settings.general.sound.title": "Sonido del recordatorio",
  "settings.general.sound.description":
    "Suena un tono de confirmación al registrar agua; si lo apagas, todo queda en silencio",
  "settings.general.desktopWidget.title": "Widget de escritorio",
  "settings.general.desktopWidget.description":
    "Muestra una ventana de hidratación arrastrable en el escritorio; se oculta cuando otra app va a pantalla completa o se bloquea la pantalla",
  "settings.general.desktopWidget.alwaysOnTop.title": "Widget siempre visible",
  "settings.general.desktopWidget.alwaysOnTop.description":
    "Mantén el widget por encima de las ventanas de otras apps; desactívalo para que puedan cubrirlo",
  "widget.title": "Hoy",
  "widget.goalReached": "Objetivo alcanzado",
  "widget.openApp": "Abrir la app",
  "settings.general.notification.deniedTitle":
    "Las notificaciones del sistema están desactivadas",
  "settings.general.notification.deniedDescription":
    "Has desactivado las notificaciones de Shui en el sistema. Cuando termine la cuenta atrás no recibirás ningún recordatorio. Vuelve a permitirlas en la configuración de notificaciones.",
  "settings.general.notification.unknownTitle":
    "Puede que las notificaciones no lleguen",
  "settings.general.notification.unknownDescription":
    "Ahora mismo se usan notificaciones del sistema. Si el sistema no permite que Shui envíe notificaciones, no recibirás ningún recordatorio al terminar la cuenta atrás. Activa el permiso abajo y espera al siguiente recordatorio para comprobarlo.",
  "settings.general.notification.openSettings": "Abrir ajustes de notificaciones",
  "settings.general.notification.sendTest": "Enviar notificación de prueba",
  "settings.general.notification.testSent":
    "Notificación de prueba enviada; si no la ves, comprueba que el sistema permite las notificaciones de Shui",
  "settings.general.notification.testFailed":
    "No se pudo enviar la notificación de prueba. Revisa los ajustes de notificaciones del sistema.",
  "settings.general.notification.openHintMac":
    "Abre Ajustes del sistema → Notificaciones → Shui y activa Permitir notificaciones.",
  "settings.general.notification.openHintWindows":
    "Abre Configuración → Sistema → Notificaciones, busca Shui y activa las notificaciones.",
  "settings.general.notification.openHintLinux":
    "Busca Shui en los ajustes de notificaciones del sistema y actívalas.",
  "settings.general.appearance.title": "Tema",
  "settings.general.appearance.description":
    "Elige claro, oscuro o según el sistema",
  "settings.general.appearance.placeholder": "Elegir tema",
  "settings.general.analytics.title": "Estadísticas anónimas de uso",
  "settings.general.analytics.description":
    "Solo uso de funciones y errores; sin registros de agua ni horas. Puedes desactivarlo cuando quieras",
  "settings.general.language.title": "Idioma de la interfaz",
  "settings.general.language.description":
    "Elige el idioma de la interfaz o sigue el sistema",
  "settings.general.error.load":
    "No se pudo cargar la configuración general. Vuelve a abrir los ajustes.",
  "settings.general.error.autoStart":
    "No se pudo actualizar el inicio automático. Inténtalo de nuevo.",

  "settings.nav.general": "General",
  "settings.nav.reminder": "Recordatorios",
  "settings.nav.history": "Historial",
  "settings.nav.shortcut": "Atajos",
  "settings.nav.data": "Copia e importación",
  "settings.nav.statistics": "Estadísticas",
  "settings.nav.about": "Acerca de",

  "settings.history.title": "Historial de bebidas",
  "settings.history.error":
    "No se pueden leer los registros ahora mismo. Actualiza e inténtalo de nuevo.",
  "settings.history.loading": "Cargando registros de bebida...",
  "settings.history.todayProgress": "Progreso de hoy",
  "settings.history.todayAmount": "{total} ml de {goal} ml",
  "settings.history.goalReached": "Objetivo alcanzado",
  "settings.history.noGoal":
    "Aún no hay objetivo de agua. Puedes definirlo en la página de recordatorios.",

  "settings.shortcut.title": "Atajos",
  "settings.shortcut.quit.label": "Salir",
  "settings.shortcut.quit.description":
    "Pulsa Esc en la pantalla de recordatorio para cerrarlo",

  "settings.about.title": "Acerca de",
  "settings.about.project.title": "Sobre el proyecto",
  "settings.about.project.description1":
    "Una pequeña herramienta que te ayuda a crear el hábito de una hidratación sana. Según el objetivo que definas, te recuerda beber en los momentos adecuados para mantenerte hidratado y a mejor.",
  "settings.about.project.description2":
    "Si tienes ideas o encuentras problemas, escríbenos por cualquiera de estos medios. ¡Tus comentarios nos ayudan a mejorar!",
  "settings.about.project.repo": "Repositorio de código abierto: rock-zhang/Shui",
  "settings.about.version": "Versión",
  "settings.about.checking": "Comprobando...",
  "settings.about.check": "Buscar actualizaciones",
  "settings.about.installing": "Actualizando {progress}%",
  "settings.about.updateNow": "Actualizar ahora",
  "settings.about.updateFound": "Nueva versión disponible: {version}",
  "settings.about.contact": "Contacto",
  "settings.about.wechat": "WeChat: {id}",
  "settings.about.mailSubject": "Comentarios sobre Shui",
  "settings.about.mailBody":
    "Describe el problema o la idea que tienes:\n\n\n---\nShui {version}\nPlataforma: Escritorio",
  "settings.about.mailCopied": "No se encontró app de correo; la dirección se ha copiado",

  "settings.about.privacy": "Política de privacidad",
  "settings.about.privacyAction": "Ver",

  "settings.data.title": "Copia e importación",
  "settings.data.description":
    "Guarda y restaura registros de bebida, con soporte de totales diarios antiguos y entradas detalladas.",
  "settings.data.backup.title": "Copia de seguridad de registros",
  "settings.data.backup.description":
    "La copia JSON guarda totales diarios, horas de las entradas, objetivos históricos e información de deshacer. No incluye estadísticas de recordatorios, ajustes ni tema.",
  "settings.data.cloud.title": "Copia en la nube y cuenta",
  "settings.data.cloud.description": "Crea una cuenta para restaurar el historial de bebidas, las estadísticas de recordatorios y los ajustes de recordatorio en un dispositivo nuevo.",
  "settings.data.cloud.anonymous": "Estás usando una identidad anónima. Crea una cuenta o inicia sesión para usar la copia en la nube. Los registros locales funcionan sin iniciar sesión.",
  "settings.data.cloud.continueWithGoogle": "Continuar con Google",
  "settings.data.cloud.orEmail": "o usar correo y contraseña",
  "settings.data.cloud.emailLinkSend": "Enviar enlace de acceso sin contraseña",
  "settings.data.cloud.emailLinkSent": "Enlace de acceso enviado. Revisa tu correo.",
  "settings.data.cloud.emailLinkEmail": "Correo que recibió el enlace",
  "settings.data.cloud.emailLinkConfirm": "Completar inicio de sesión",
  "settings.data.cloud.emailLinkPending": "Enlace recibido. Introduce el correo al que se envió.",
  "settings.data.cloud.emailLinkDone": "Sesión iniciada con correo.",
  "settings.data.cloud.error.google": "Error al iniciar sesión con Google. Inténtalo de nuevo.",
  "settings.data.cloud.error.emailLink": "El enlace de acceso no es válido o ha caducado. Envía uno nuevo.",
  "settings.data.cloud.email": "Correo electrónico",
  "settings.data.cloud.password": "Contraseña",
  "settings.data.cloud.register": "Crear cuenta",
  "settings.data.cloud.signIn": "Iniciar sesión",
  "settings.data.cloud.switchToSignIn": "¿Ya tienes cuenta? Inicia sesión",
  "settings.data.cloud.switchToRegister": "¿Aún no tienes cuenta? Crea una",
  "settings.data.cloud.working": "Procesando…",
  "settings.data.cloud.signedInAs": "Sesión iniciada como {email}",
  "settings.data.cloud.autoBackup": "Copia automática",
  "settings.data.cloud.autoBackupHint": "Sincronizar en la nube al registrar una bebida o cambiar los ajustes de recordatorio.",
  "settings.data.cloud.backupNow": "Copiar ahora",
  "settings.data.cloud.backedUp": "Copiado en la nube.",
  "settings.data.cloud.empty": "Aún no hay registros de bebidas, nada que copiar.",
  "settings.data.cloud.tooLarge": "Los datos son demasiado grandes. Usa una copia de archivo local.",
  "settings.data.cloud.lastBackup": "Última copia: {date}",
  "settings.data.cloud.never": "Aún no hay copia en la nube",
  "settings.data.cloud.summary": "{days} días / {entries} registros, {amount} ml en total en la nube",
  "settings.data.cloud.summaryExtra": "Incluye {reminderDays} días de estadísticas de recordatorios y {configKeys} ajustes",
  "settings.data.cloud.restore": "Restaurar desde la nube",
  "settings.data.cloud.restoreConfirm": "La restauración solo añade las fechas que faltan y nunca sobrescribe los registros existentes. ¿Continuar?",
  "settings.data.cloud.restoreDone": "Restauración completada: {days} días añadidos.",
  "settings.data.cloud.restoreNoChange": "Todos los datos de la nube ya existen en este dispositivo.",
  "settings.data.cloud.noCloud": "Aún no hay copia en la nube.",
  "settings.data.cloud.delete": "Eliminar copia en la nube",
  "settings.data.cloud.deleteConfirm": "Esta acción no se puede deshacer. ¿Eliminar la copia en la nube?",
  "settings.data.cloud.deleted": "Copia en la nube eliminada.",
  "settings.data.cloud.signOut": "Cerrar sesión",
  "settings.data.cloud.signOutConfirm": "Volverás a una identidad anónima. La copia en la nube permanece en el servidor. ¿Cerrar sesión?",
  "settings.data.cloud.needAccount": "Primero crea una cuenta o inicia sesión.",
  "settings.data.cloud.error.generic": "Algo salió mal. Inténtalo de nuevo.",
  "settings.data.cloud.error.emailInUse": "Este correo ya está en uso. Inicia sesión.",
  "settings.data.cloud.error.invalidCredentials": "Correo o contraseña incorrectos.",
  "settings.data.cloud.error.weakPassword": "La contraseña debe tener al menos 6 caracteres.",
  "settings.data.cloud.error.invalidEmail": "Dirección de correo no válida.",
  "settings.data.cloud.error.network": "Red no disponible. Inténtalo más tarde.",
  "settings.data.cloud.error.recentLogin": "Tu sesión ha caducado. Inicia sesión de nuevo.",
  "settings.data.backup.export": "Exportar copia JSON",
  "settings.data.backup.saved": "Copia de seguridad guardada.",
  "settings.data.backup.canceled": "Guardado de la copia cancelado.",
  "settings.data.import.title": "Importar copia",
  "settings.data.import.description":
    "Elige un archivo JSON exportado por esta función (máx. 16 MB). Hasta que confirmes, solo se comprueba y previsualiza. La importación añade solo las fechas que faltan; las fechas existentes se saltan por completo y nunca se fusionan ni sobrescriben. No se admite importar CSV.",
  "settings.data.import.choose": "Elegir archivo de copia",
  "settings.data.import.canceled": "Selección de archivo cancelada.",
  "settings.data.import.previewLabel": "Vista previa de la importación",
  "settings.data.import.range": "{from} a {to}",
  "settings.data.import.backupRecords": "Registros de la copia",
  "settings.data.import.backupRecordsValue": "{days} días / {entries} entradas",
  "settings.data.import.expectedNew": "Novedades a importar",
  "settings.data.import.expectedNewValue": "{days} días / {amount} ml",
  "settings.data.import.existingDates": "Fechas existentes",
  "settings.data.import.existingDatesValue": "{days} días se saltarán",
  "settings.data.import.confirmNote":
    "Al confirmar se vuelven a comprobar los registros locales; las fechas añadidas tras la vista previa también se saltan. Si un día ya existe, no se fusiona aunque falten entradas.",
  "settings.data.import.confirm": "Importar fechas que faltan",
  "settings.data.import.importing": "Importando...",
  "settings.data.import.allExist": "Todas las fechas ya existen. Nada que importar.",
  "settings.data.import.received":
    "Importación terminada: {days} días nuevos, {amount} ml en total; {skipped} fechas existentes omitidas.",
  "settings.data.import.alreadyReceived":
    "Esta importación ya se completó: {days} días nuevos, {amount} ml en total; {skipped} fechas existentes omitidas.",
  "settings.data.import.canceledNotice":
    "Importación cancelada. Los registros locales no han cambiado.",
  "settings.data.busy": "Procesando, espera un momento...",
  "settings.data.error": "La operación falló. Inténtalo de nuevo.",

  "mobile.tab.today": "Hoy",
  "mobile.tab.reminder": "Recordatorios",
  "mobile.tab.data": "Datos",
  "mobile.tab.me": "Yo",
  "mobile.nav.label": "Navegación principal",
  "mobile.brand": "Recordatorios de hidratación",
  "mobile.header.today.subtitle": "Pequeños sorbos, ritmo constante",
  "mobile.header.reminder.subtitle": "Un ritmo de hidratación a tu medida",
  "mobile.header.data.subtitle": "Constancia visible cada día",
  "mobile.header.me.subtitle": "Preferencias, copias y más",
  "mobile.ring.aria": "Hoy has bebido {total} ml; objetivo {goal} ml",
  "mobile.ring.reached": "Objetivo diario alcanzado",
  "mobile.ring.remaining": "Te faltan {amount} ml",

  "mobile.data.period.7": "Últimos 7 días",
  "mobile.data.period.30": "Últimos 30 días",
  "mobile.data.period.label": "Periodo",
  "mobile.data.today": "Hoy",
  "mobile.data.average": "Media diaria",
  "mobile.data.completed": "En objetivo",
  "mobile.data.streak": "Racha",
  "mobile.data.daysUnit": "días",
  "mobile.data.trend.title": "Tendencia de ingesta",
  "mobile.data.trend.description": "Total diario · objetivo {goal} ml",
  "mobile.data.trend.tooltip": "{date}: {total} ml",
  "mobile.data.trend.note":
    "Máximo del eje {max} ml · verde = días en objetivo · línea discontinua = objetivo actual · desliza para ver más",
  "mobile.data.habit.title": "Hábitos de bebida",
  "mobile.data.habit.description":
    "Franja horaria · según {count} registros válidos",
  "mobile.data.habit.emptyTitle": "Aún no hay datos suficientes",
  "mobile.data.habit.emptyDescription":
    "Registra unas bebidas y aquí aparecerá tu franja preferida",
  "mobile.data.habit.entry": "{amount} ml · {count} veces",
  "mobile.data.type.title": "Tipos de bebida",
  "mobile.data.type.description":
    "Proporción de cada tipo en el periodo elegido",
  "mobile.data.type.entry": "{amount} ml · {count} veces · {percentage}%",
  "mobile.data.type.emptyTitle": "Aún no hay bebidas registradas",
  "mobile.data.type.emptyDescription":
    "Registra cualquier bebida y aquí se resumirá por tipo",
  "mobile.data.interval.average": "Intervalo medio de bebida",
  "mobile.data.interval.note":
    "Solo registros consecutivos del mismo día, según {count} intervalos válidos",
  "mobile.data.reminder.title": "Resultados de recordatorios",
  "mobile.data.reminder.description":
    "Cuentan los recordatorios a pantalla completa y las acciones en notificaciones, archivados por fecha de inicio",
  "mobile.data.reminder.error":
    "Las estadísticas de recordatorios no están disponibles ahora",
  "mobile.data.reminder.skipped": "Omitido / cerrado",
  "mobile.data.reminder.timedOut": "Agotado",
  "mobile.data.reminder.empty":
    "Aún no hay recordatorios finalizados en este rango. Cuentan tanto los de pantalla completa como las acciones rápidas de las notificaciones.",
  "mobile.data.legacy":
    "Algunos registros importados no guardaron el objetivo diario; el cumplimiento se estima con el objetivo actual de {goal} ml.",
  "mobile.data.note":
    "El análisis horario solo incluye registros con hora; los intervalos no cruzan días y los registros a la misma hora no generan intervalo.",
  "mobile.data.error":
    "No se pueden leer los registros locales ahora mismo. Inténtalo de nuevo.",

  "mobile.today.next.loadingSettings": "Cargando ajustes de recordatorio...",
  "mobile.today.next.paused": "Recordatorios en pausa",
  "mobile.today.next.goalReached":
    "Objetivo diario alcanzado, recordatorios en pausa",
  "mobile.today.next.none": "No hay próximo recordatorio con los ajustes actuales",
  "mobile.today.next.loadingTime": "Cargando hora del recordatorio...",
  "mobile.today.next.imminent": "El próximo recordatorio está al caer",
  "mobile.today.next.today": "Próximo vaso sobre las {time}",
  "mobile.today.next.todayMinutes": "Próximo vaso sobre las {time} · en {minutes} min",
  "mobile.today.next.tomorrow":
    "Hoy no hay más recordatorios · el próximo mañana a las {time}",
  "mobile.today.next.weekday":
    "Hoy no hay más recordatorios · el próximo {weekday} a las {time}",
  "mobile.today.tip":
    "Apunta a 1500–1700 ml al día, en porciones pequeñas de no más de 200 ml.",
  "mobile.today.record.aria":
    "Registrar {amount} ml de agua. Mantén pulsado para personalizar.",
  "mobile.today.record.done": "Registrados +{amount} ml",
  "mobile.today.cup.editTitle": "Tamaño de vaso personalizado",
  "mobile.today.cup.save": "Guardar",
  "mobile.today.cup.updated": "Tamaño de vaso actualizado a {amount} ml",
  "mobile.today.cup.hintBubble": "Mantén pulsada una tarjeta para personalizar",
  "mobile.today.cup.hintBubbleDismiss": "Entendido",
  "mobile.today.cup.range": "10–1000 ml, en pasos de 10 ml",
  "mobile.today.hint.50": "Un sorbo",
  "mobile.today.hint.100": "Unos sorbos",
  "mobile.today.hint.200": "Un vaso",
  "mobile.today.hint.300": "Un vaso grande",
  "mobile.today.rhythm.title": "Cadencia de recordatorio",
  "mobile.today.rhythm.summary": "Cada {gap} min · {start}–{end}",
  "mobile.today.details.title": "Registro de hoy",
  "mobile.today.details.description":
    "Usa deshacer para corregir un registro erróneo; se aplica tras confirmar",
  "mobile.today.details.emptyTitle": "Aún no hay entradas hoy",
  "mobile.today.details.emptyDescription":
    "Tras tu primer vaso, aquí verás la hora y la cantidad",
  "mobile.today.details.undoAria": "Anular esta entrada",
  "mobile.today.details.viewAll": "Ver las {count}",
  "mobile.today.otherDrink.open": "Registrar otra bebida",
  "mobile.today.otherDrink.title": "Registrar una bebida",
  "mobile.today.otherDrink.description":
    "Elige el tipo de bebida y el tamaño del vaso. Cuenta por completo para el objetivo de hoy.",
  "mobile.today.otherDrink.amountLabel": "Elige el tamaño del vaso",
  "mobile.today.otherDrink.recorded": "Registrados {amount} ml · {type}",
  "mobile.today.goalToast": "🎉 Objetivo diario alcanzado",
  "mobile.today.goalLine": "Faltan {remaining} ml · unas {cups} tazas",
  "mobile.today.saveUnconfirmed":
    "Guardado sin confirmar. Vuelve a pulsar el mismo botón (no contará doble).",
  "mobile.today.undoSuccess": "Entrada anulada",
  "mobile.today.undoFailed":
    "Anulación sin confirmar. Inténtalo de nuevo (repetirla no descontará dos veces).",

  "mobile.reminder.loading": "Cargando ajustes de recordatorio",
  "mobile.reminder.goal.title": "Objetivo diario",
  "mobile.reminder.goal.description":
    "Al alcanzarlo se pausan los recordatorios; se recomienda 1500 ml o más",
  "mobile.reminder.goal.aria": "Objetivo diario {amount} ml",
  "mobile.reminder.gap.title": "Intervalo de recordatorio",
  "mobile.reminder.gap.description":
    "Un recordatorio por intervalo, en minutos",
  "mobile.reminder.gap.unit": "min",
  "mobile.reminder.gap.aria": "Recordar cada {minutes} minutos",
  "mobile.reminder.weekdays.title": "Repetir",
  "mobile.reminder.weekdays.description":
    "Sin días seleccionados significa todos los días",
  "mobile.reminder.time.title": "Horario activo",
  "mobile.reminder.time.description":
    "Una hora de fin 00:00 significa medianoche del día siguiente",
  "mobile.reminder.methods.title": "Cómo recordar",
  "mobile.reminder.methods.description":
    "Ambos canales pueden estar activos: las notificaciones del sistema cubren el segundo plano, y los recordatorios a pantalla completa aparecen con la app abierta",
  "mobile.reminder.notification.title": "Notificaciones del sistema",
  "mobile.reminder.notification.deniedRequestable":
    "El permiso de notificaciones está apagado; los recordatorios en bloqueo o segundo plano no llegarán",
  "mobile.reminder.notification.deniedBlocked":
    "El sistema ha denegado el permiso de notificaciones; actívalo en los ajustes del sistema",
  "mobile.reminder.notification.on":
    "Llegan incluso en bloqueo o segundo plano; registra un vaso desde la propia notificación",
  "mobile.reminder.notification.off":
    "Apagado. Sin recordatorios en bloqueo ni segundo plano",
  "mobile.reminder.notification.allow": "Permitir notificaciones",
  "mobile.reminder.notification.openSettings": "Abrir ajustes del sistema",
  "mobile.reminder.fullscreen.title": "Recordatorio a pantalla completa",
  "mobile.reminder.fullscreen.description":
    "Muestra una página de recordatorio con degradado arcoíris y cuenta atrás de 30 segundos mientras la app está abierta",
  "mobile.reminder.sound.title": "Sonido del recordatorio",
  "mobile.reminder.sound.description":
    "Suena una gota de agua cuando llega un recordatorio",
  "mobile.reminder.pause.title": "Pausar recordatorios",
  "mobile.reminder.pause.description":
    "Desactiva temporalmente todos los recordatorios; los registros de bebida se pueden añadir a mano igualmente",
  "mobile.reminder.quiet.title": "Horas de silencio",
  "mobile.reminder.quiet.description":
    "Sin recordatorios en esta ventana; útil para la siesta o la noche",
  "mobile.reminder.quiet.toggle": "Activar horas de silencio",
  "mobile.reminder.quiet.toggleDescription":
    "Útil para descansos, reuniones o la noche",
  "mobile.reminder.quiet.start": "Inicio de las horas de silencio",
  "mobile.reminder.quiet.end": "Fin de las horas de silencio",
  "mobile.reminder.preview": "Previsualizar recordatorio a pantalla completa",
  "mobile.reminder.testNotification": "Enviar notificación de prueba",
  "mobile.reminder.testSent": "Notificación de prueba enviada",
  "mobile.reminder.desktopPreview":
    "Vista previa de escritorio: las notificaciones las envía el canal nativo de Android",

  "mobile.me.data.title": "Copia e importación",
  "mobile.me.data.description":
    "La copia JSON guarda totales diarios, entradas detalladas y objetivos históricos; no incluye tema ni ajustes",
  "mobile.me.export.title": "Exportar copia",
  "mobile.me.export.description":
    "Genera un JSON y lo comparte por el sistema para guardarlo o enviártelo",
  "mobile.me.export.action": "Exportar",
  "mobile.me.import.title": "Importar copia",
  "mobile.me.import.description":
    "Añade solo las fechas que faltan; las existentes se saltan por completo y nunca se sobrescriben",
  "mobile.me.import.choose": "Elegir archivo",
  "mobile.me.import.importing": "Importando...",
  "mobile.me.import.confirm": "Confirmar importación",
  "mobile.me.import.count": "{days} días / {entries} entradas",
  "mobile.me.privacy.title": "Privacidad y estadísticas",
  "mobile.me.privacy.description":
    "Solo uso de funciones y errores; los datos de agua se reportan solo como volumen y tramos de progreso, y se puede desactivar",
  "mobile.me.analytics.title": "Estadísticas anónimas de uso",
  "mobile.me.analytics.on":
    "Activado: solo se envían uso anónimo de funciones y errores, y puedes desactivarlo cuando quieras",
  "mobile.me.analytics.off":
    "Desactivado: no se sube nada; al activarlo solo se envían uso anónimo de funciones y errores",
  "mobile.me.privacy.policyTitle": "Política de privacidad",
  "mobile.me.privacy.policyDescription":
    "Consulta qué se recopila, qué terceros intervienen y cómo eliminarlo",
  "mobile.me.privacy.policyAction": "Ver",
  "mobile.me.about.title": "Acerca de",
  "mobile.me.about.description":
    "Una pequeña herramienta que te ayuda a crear el hábito de una hidratación sana. Según tu objetivo, te recuerda beber a la hora adecuada y registra cada esfuerzo.",
  "mobile.me.about.version": "Versión actual",
  "mobile.me.about.updateTitle": "Buscar actualizaciones",
  "mobile.me.about.updateDescription":
    "Abre la tienda de apps para ver la última versión",
  "mobile.me.about.updateAvailable": "La versión {version} está lista para instalar",
  "mobile.me.about.upToDate": "Estás en la última versión",
  "mobile.me.about.updateNow": "Actualizar ahora",
  "mobile.me.about.checkNow": "Buscar actualizaciones",
  "mobile.me.about.store": "Abrir tienda",
  "mobile.me.contact.title": "Comentarios y contacto",
  "mobile.me.contact.description":
    "Si tienes problemas o sugerencias, ponte en contacto",
  "mobile.me.contact.wechat": "WeChat",
  "mobile.me.contact.email": "Correo",
  "mobile.me.contact.writeMail": "Escribir correo",
  "mobile.me.contact.mailSubject": "Comentarios sobre Shui",
  "mobile.me.contact.mailBody":
    "Describe el problema o la idea que tienes:\n\n\n---\nShui {version}\nPlataforma: Android",
  "mobile.me.copySuccess": "{label} copiado",
  "mobile.me.copyFailed": "No se pudo copiar. Mantén pulsado para copiarlo a mano.",
  "mobile.me.desktopPreview":
    "Vista previa de escritorio: los enlaces se abren en el entorno nativo",

  "mobile.config.saveFailed":
    "No se pudieron guardar los ajustes. Inténtalo de nuevo.",

  "mobile.guide.background.check": "Comprueba que «{label}» esté activado",
  "mobile.guide.background.footnote":
    "Las rutas pueden variar según la versión del sistema. Con ambos activos, vuelve a la app.",
  "mobile.guide.background.openSettings": "Abrir ajustes",
  "mobile.guide.background.openFailed":
    "No se pudo abrir la página de ajustes. Actívalo a mano con la ruta de arriba.",

  "mobile.onboarding.stepProgress": "Paso {index} de {total}",
  "mobile.onboarding.skip": "Saltar la guía",
  "mobile.onboarding.hint": "Toca aquí para cambiarlo",
  "mobile.onboarding.next": "Perfecto, siguiente",
  "mobile.onboarding.finish": "Terminar configuración",
  "mobile.onboarding.completedToast":
    "Configuración completa. Puedes cambiarlo cuando quieras en la pestaña de recordatorios.",
  "mobile.onboarding.step.goal.title": "Empieza con un objetivo diario",
  "mobile.onboarding.step.goal.body":
    "Toca una cantidad para fijar cuánto quieres beber al día; por defecto son 1000 ml.",
  "mobile.onboarding.step.gap.title": "Elige el intervalo de recordatorio",
  "mobile.onboarding.step.gap.body":
    "Toca un intervalo para confirmarlo; se recomiendan 20–30 minutos, más frecuente cansa.",
  "mobile.onboarding.step.weekdays.title": "Qué días recordarte",
  "mobile.onboarding.step.weekdays.body":
    "Toca los días que quieras recordatorios: puedes elegir varios. Lunes a viernes vienen activados por defecto; toca Siguiente al terminar.",
  "mobile.onboarding.step.timeStart.title": "Elige la hora de inicio",
  "mobile.onboarding.step.timeStart.body":
    "Toca la hora de inicio para elegir cuándo empiezan los recordatorios cada día; por defecto a las 09:00.",
  "mobile.onboarding.step.timeEnd.title": "Elige la hora de fin",
  "mobile.onboarding.step.timeEnd.body":
    "Luego elige la hora de fin; por defecto 18:00, para no molestarte tras el trabajo.",

  "mobile.nudge.aria": "El permiso de notificaciones está apagado",
  "mobile.nudge.title": "Los recordatorios no llegarán",
  "mobile.nudge.body.requestable":
    "El permiso de notificaciones está apagado. Sin él no recibirás recordatorios en la pantalla de bloqueo ni al salir de la app.",
  "mobile.nudge.body.blocked":
    "El sistema ha bloqueado el permiso de notificaciones. Permite que Shui envíe notificaciones en los ajustes del sistema.",
  "mobile.nudge.later": "Después",
  "mobile.nudge.allow": "Activar",

  "mobile.widgetGuide.aria": "Widget de la pantalla de inicio sin añadir",
  "mobile.widgetGuide.title": "Añade el widget a tu pantalla de inicio",
  "mobile.widgetGuide.body":
    "Ve tu progreso y registra un vaso sin abrir la app",
  "mobile.widgetGuide.steps": "Mantén pulsada la pantalla de inicio → Widgets → Shui",
  "mobile.widgetGuide.dismiss": "Entendido",

  "mobile.exactAlarm.aria": "Las alarmas exactas están apagadas",
  "mobile.exactAlarm.title": "Los recordatorios pueden llegar tarde",
  "mobile.exactAlarm.body":
    "El sistema no ha permitido «Alarmas y recordatorios», así que los recordatorios pueden retrasarse 15 minutos o más. Actívalo para mantener el intervalo elegido.",
  "mobile.exactAlarm.open": "Activar",
  "mobile.exactAlarm.granted":
    "Alarmas exactas activadas: las horas de recordatorio se han vuelto a calibrar",
  "mobile.exactAlarm.openFailed":
    "No se pudo abrir los ajustes del sistema. Permite Shui en App → Acceso especial → Alarmas y recordatorios.",


  "desktop.onboarding.stepProgress": "Paso {index} de {total}",
  "desktop.onboarding.skip": "Saltar la guía",
  "desktop.onboarding.next": "Siguiente",
  "desktop.onboarding.finish": "Terminar configuración",
  "desktop.onboarding.completedToast":
    "Configuración completa. Puedes cambiarlo cuando quieras en la página de recordatorios.",
  "desktop.onboarding.goal.title": "Empieza con un objetivo diario",
  "desktop.onboarding.goal.body":
    "Elige un objetivo diario a la derecha. Por defecto son 1500 ml, y puedes volver cuando quieras.",
  "desktop.onboarding.gap.title": "Elige el intervalo",
  "desktop.onboarding.gap.body":
    "Elige cada cuánto quieres recordatorios. Se recomiendan 20–30 minutos; más frecuencia tiende a interrumpir el trabajo.",
  "desktop.onboarding.weekdays.title": "Qué días recordarte",
  "desktop.onboarding.weekdays.body":
    "Activa los días de la semana que quieras recordatorios: puedes elegir varios. Todos los días vienen activados por defecto.",
  "desktop.onboarding.time.title": "Configura el horario activo",
  "desktop.onboarding.time.body":
    "Elige la hora de inicio y fin de los recordatorios. Por defecto de 09:00 a 18:00; fuera de ese rango, silencio.",

  "streak.pill": "Racha de {days} días en objetivo",
  "streak.milestone": "{days} días seguidos en objetivo. ¡Sigue así!",
  "streak.badge": "{days} días",
  "streak.panel.title": "Racha",
  "streak.panel.description":
    "Cumple el objetivo diario para que la racha crezca un día.",
  "streak.panel.unitDay": "días",
  "streak.panel.best": "Mejor racha: {days} días",
  "streak.panel.milestones": "Hitos",
  "streak.panel.milestoneDays": "{days} días",
  "streak.panel.reached": "Alcanzado",
  "streak.panel.locked": "Pendiente",
  "streak.panel.next": "Próximo hito: {days} días",
  "streak.panel.remaining": "Faltan {days} días",
  "streak.panel.allDone": "Todos los hitos desbloqueados",
  "streak.panel.todayDone": "Objetivo cumplido hoy: la racha continúa.",
  "streak.panel.todayPending":
    "Hoy aún no cumples el objetivo: cúmplelo para mantener la racha.",

  "settings.reminder.title": "Recordatorios",
  "settings.reminder.goal.title": "Objetivo diario",
  "settings.reminder.goal.description":
    "Los recordatorios continúan hasta cumplir el objetivo",
  "settings.reminder.goal.placeholder": "Elegir objetivo",
  "settings.reminder.goal.hint": "Se recomienda 1500 ml o más",
  "settings.reminder.goal.option": "{amount} ml",
  "settings.reminder.gap.title": "Intervalo de recordatorio",
  "settings.reminder.gap.placeholder": "Elegir intervalo",
  "settings.reminder.gap.option": "{minutes} min",
  "settings.reminder.weekdays.title": "Repetir",
  "settings.reminder.weekdays.description":
    "Recordar en los días seleccionados",
  "settings.reminder.time.title": "Horario activo",
  "settings.reminder.time.description":
    "Recordar solo dentro de este rango",
  "settings.reminder.time.start": "Hora de inicio",
  "settings.reminder.time.end": "Hora de fin",
  "settings.reminder.time.separator": "a",
  "settings.reminder.whitelist.title": "Lista de apps",
  "settings.reminder.whitelist.description":
    "Pausa los recordatorios mientras estas apps estén activas",
  "settings.reminder.whitelist.placeholder": "Elegir apps",
  "settings.reminder.whitelist.search": "Buscar apps...",
  "settings.reminder.whitelist.empty": "Sin resultados",

  "settings.statistics.title": "Estadísticas de hidratación",
  "settings.statistics.description":
    "Ver el progreso hace más fácil mantener una hidratación sana.",
  "settings.statistics.refresh": "Actualizar",
  "settings.statistics.period": "{days} días",
  "settings.statistics.export": "Exportar CSV",
  "settings.statistics.exporting": "Exportando",
  "settings.statistics.export.empty": "Aún no hay registros para exportar",
  "settings.statistics.export.success": "Registros exportados",
  "settings.statistics.export.failed": "La exportación falló. Inténtalo de nuevo.",
  "settings.statistics.loading": "Organizando tus registros...",
  "settings.statistics.error.load":
    "No se pueden leer los registros ahora mismo. Inténtalo de nuevo.",
  "settings.statistics.today": "Bebido hoy",
  "settings.statistics.average": "Media del periodo",
  "settings.statistics.completedDays": "Días en objetivo",
  "settings.statistics.streak": "Racha",
  "settings.statistics.streakBest": "Mejor racha: {days} días",
  "settings.statistics.daysUnit": "días",
  "settings.statistics.chart.title": "Tendencia de ingesta",
  "settings.statistics.chart.description": "Ingesta total diaria (ml)",
  "settings.statistics.chart.intake": "Ingesta",
  "settings.statistics.chart.goal": "Objetivo actual",
  "settings.statistics.chart.tooltip": "{date}: {total} ml / objetivo {goal} ml",
  "settings.statistics.bucket.overnight": "Madrugada",
  "settings.statistics.bucket.morning": "Mañana",
  "settings.statistics.bucket.afternoon": "Tarde",
  "settings.statistics.bucket.evening": "Noche",
  "settings.statistics.pattern.timing.title": "Ingesta por franja horaria",
  "settings.statistics.pattern.timing.description":
    "Hora local, según {count} registros válidos",
  "settings.statistics.pattern.timing.empty":
    "La distribución por franjas aparecerá a medida que se acumulen registros",
  "settings.statistics.pattern.timing.entry": "{amount} ml · {count} veces",
  "settings.statistics.pattern.interval.title": "Intervalos de ingesta",
  "settings.statistics.pattern.interval.description":
    "Solo registros consecutivos del mismo día",
  "settings.statistics.pattern.interval.empty":
    "Registra al menos dos bebidas en un día para analizar intervalos",
  "settings.statistics.pattern.interval.average": "Intervalo medio",
  "settings.statistics.pattern.interval.shortest": "Más corto",
  "settings.statistics.pattern.interval.median": "Mediana",
  "settings.statistics.pattern.interval.longest": "Más largo",
  "settings.statistics.pattern.interval.basis": "Según {count} intervalos válidos",
  "settings.statistics.interval.lessThanMinute": "Menos de 1 min",
  "settings.statistics.interval.minutes": "{minutes} min",
  "settings.statistics.interval.hoursMinutes": "{hours} h {minutes} min",
  "settings.statistics.interval.hours": "{hours} h",
  "settings.statistics.reminder.title": "Estadísticas de descansos",
  "settings.statistics.reminder.description":
    "Solo recordatorios a pantalla completa finalizados (incluidos los descansos desde la bandeja). Varias pantallas cuentan como uno, archivados por fecha de inicio.",
  "settings.statistics.reminder.error":
    "Las estadísticas de recordatorios no están disponibles ahora",
  "settings.statistics.reminder.completed": "Recordatorios finalizados",
  "settings.statistics.reminder.confirmed": "Agua confirmada",
  "settings.statistics.reminder.skipped": "Omitido / Esc",
  "settings.statistics.reminder.timedOut": "Cerrado solo",
  "settings.statistics.reminder.duration": "Tiempo total en pantalla",
  "settings.statistics.reminder.count": "{count} veces",
  "settings.statistics.reminder.durationValue": "{minutes} min {seconds} s",
  "settings.statistics.reminder.empty":
    "Aún no hay recordatorios finalizados en este rango. Los registros empiezan a acumularse con esta versión.",
  "settings.statistics.reminder.note":
    "El tiempo en pantalla no es el descanso real; cada recordatorio cuenta como máximo 30 segundos. No incluye notificaciones del sistema, y los recordatorios que salieron de forma anómala no cuentan.",
  "settings.statistics.note":
    "El análisis horario solo incluye registros con hora; los totales antiguos y las ingestas sin hora quedan excluidos. Los intervalos no cruzan días y los registros a la misma hora no generan intervalo.",
  "settings.statistics.legacy":
    "Los registros antiguos no guardaron el objetivo diario; el cumplimiento se estima con el objetivo actual de {goal} ml.",

  "common.close": "Cerrar",

// ---- csv export ----
  "settings.statistics.csv.date": "Fecha",
  "settings.statistics.csv.total": "Total diario (ml)",
  "settings.statistics.csv.goal": "Objetivo del día (ml)",
  "settings.statistics.csv.reached": "¿Objetivo cumplido?",
  "settings.statistics.csv.amount": "Cantidad bebida (ml)",
  "settings.statistics.csv.time": "Hora del registro (ISO)",
  "settings.statistics.csv.type": "Tipo de bebida",
  "settings.statistics.csv.yes": "Sí",
  "settings.statistics.csv.no": "No",

// ---- desktop / updater / tray localizations ----
  "mobile.fullscreen.sessionEnded": "Este recordatorio ha terminado",
  "desktop.reminder.tip1":
    "Apunta a 1500–1700 ml al día, unos 7–8 vasos, para mantenerte hidratado 💧",
  "desktop.reminder.tip2":
    "Bebe poco y a menudo, sin pasar de 200 ml por toma, para cuidar corazón y riñones ❤️",
  "desktop.reminder.tip3":
    "Fíjate en el color de la orina: amarillo claro es lo ideal; oscuro, bebe; incoloro puede ser demasiado 🌟",
  "desktop.reminder.tip4":
    "Empieza el día con 200–300 ml de agua templada para rehidratarte y activar el metabolismo 🌅",
  "desktop.reminder.tip5":
    "Bebe 100–150 ml una hora antes de las comidas para ayudar a la digestión 🍽️",
  "desktop.reminder.tip6":
    "Un poco de agua (unos 100 ml) una hora antes de dormir, pero no demasiado 😴",
  "desktop.reminder.tip7":
    "Repon 200–300 ml en los 15 minutos tras hacer ejercicio para equilibrar los electrolitos 💪",
  "desktop.reminder.tip8":
    "¿Trabajando sentado? Bebe 100–150 ml cada hora para mantenerte concentrado 💻",
  "desktop.reminder.tip9":
    "El agua a 35–40 °C es lo ideal; demasiado caliente puede perjudicar 🌡️",
  "desktop.reminder.tip10":
    "El agua natural o mineral es la mejor opción: segura y sana ✨",
  "desktop.reminder.tip11":
    "No sustituyas el agua por otras bebidas: zumos y té de burbujas tienen mucha azúcar, y café y té deshidratan 🥤",
  "desktop.reminder.tip12":
    "Beber mucho en las comidas puede molestar la digestión; espera media hora tras comer ⏰",
  "desktop.reminder.tip13":
    "No esperes a tener sed: ya será deshidratación leve 💦",
  "desktop.reminder.tip14":
    "La retención de líquidos no viene de beber mucho, sino a menudo de beber poco 💭",
  "desktop.reminder.tip15":
    "Con calor, bebe agua con un poco de sal para reponer sodio y potasio 🌞",
  "desktop.reminder.tip16":
    "En avión bebe más: el aire es muy seco, 100–150 ml por hora ✈️",
  "desktop.reminder.autoClose": "Se cierra automáticamente en {seconds}s",
  "desktop.reminder.drank": "Bebido hoy: {amount} ml",
  "desktop.reminder.goal": "Objetivo: {amount} ml",
  "desktop.reminder.saveFailed":
    "No se pudo guardar. Inténtalo de nuevo o añádelo en la página de registros.",
  "desktop.reminder.goalToast.title": "🎉 ¡Genial! Objetivo de agua del día cumplido",
  "desktop.reminder.goalToast.body": "¡Sigue así y mantén el hábito sano!",
  "updater.upToDate": "Estás en la última versión",
  "updater.checkFailed": "Falló la búsqueda de actualizaciones",
  "updater.noUpdate": "No hay actualizaciones disponibles",
  "updater.installFailed": "Falló la instalación de la actualización",
  "updater.needInstallPermission":
    "Permite instalar apps desconocidas antes de actualizar",
  "updater.error.network": "Sin conexión a internet. Compruébala e inténtalo de nuevo.",
  "updater.error.notFound":
    "No se encontró el manifiesto de actualización. Prueba más tarde o descárgala a mano.",
  "updater.error.signature":
    "El paquete de actualización falló la verificación y no se instaló.",
  "updater.error.unknown": "El servicio de actualización no está disponible. Prueba más tarde.",
  "updater.badgeNew": "Hay una nueva versión",
  "tray.preferences": "Preferencias",
  "tray.restNow": "Descansar ahora",
  "tray.recordDrink": "Registrar bebida",
  "tray.timerControl": "Control del temporizador",
  "tray.pause": "Pausar temporizador",
  "tray.restart": "Reiniciar temporizador",
  "tray.quit": "Salir",
  "tray.sync.connecting": "Sincronización · Conectando…",
  "tray.sync.waiting": "Sincronización · Esperando otro dispositivo",
  "tray.sync.connected": "Sincronización · Conectado a {device}",
  "tray.sync.offline": "Sincronización · Sin conexión",
  "tray.sync.error": "Sincronización · Error",
  "tray.sync.remindSelf": "Los recordatorios vienen de este ordenador",
  "tray.sync.remindSelfNext": "Los recordatorios vienen de este ordenador · próximo {time}",
  "tray.sync.remindDevice": "Los recordatorios vienen de {device}",
  "tray.sync.remindDeviceNext": "Los recordatorios vienen de {device} · próximo {time}",
  "tray.sync.fallback": "{device} está sin conexión · este ordenador recuerda por ahora",

// ---- notification localizations ----
  "mobile.notif.enabled": "Notificaciones activadas",
  "mobile.notif.noMorePrompt":
    "El sistema ya no muestra la ventana de permiso. Permite las notificaciones en los ajustes.",
  "mobile.notif.openSettingsFailed":
    "No se pudo abrir esta página de ajustes. Complétalo a mano en los ajustes del sistema.",
  "mobile.notif.desktopPreview":
    "Vista previa de escritorio: los permisos de notificación los gestiona el sistema",
  "mobile.health.title": "Chequeo de notificaciones",
  "mobile.health.loading": "Leyendo la configuración de notificaciones del sistema...",
  "mobile.health.androidOnly": "Disponible solo en la app de Android",
  "mobile.health.noChannel":
    "No hay canales de notificación de Android en este entorno. Abre la app en tu móvil para ver los resultados.",
  "mobile.health.allPassed":
    "Todos los elementos detectables han pasado (los dos imprescindibles de abajo los debes comprobar tú)",
  "mobile.health.todo":
    "Hay {count} elementos por tratar; si no, el sistema puede silenciar los recordatorios",
  "mobile.health.on": "Sí",
  "mobile.health.off": "No",
  "mobile.health.yes": "Sí",
  "mobile.health.no": "No",
  "mobile.health.minutes": "min",
  "mobile.health.allow": "Permitir",
  "mobile.health.goEnable": "Activar",
  "mobile.health.goSettings": "Ajustes",
  "mobile.health.goChannelSettings": "Canal",
  "mobile.health.style.channelRow":
    "Ajustes del canal: ajusta banner / tono / vibración en el canal de recordatorios",
  "mobile.health.join": "Añadir",
  "mobile.health.joined": "Añadido",
  "mobile.health.notJoined": "Sin añadir",
  "mobile.health.mustEnable": "IMPRESCINDIBLE",
  "mobile.health.rom.pathHint": "Ruta manual en {brand}: ",
  "mobile.health.rom.genericBrand": "tu sistema",
  "mobile.health.rom.fallback":
    "Si el salto no llega a esta página, activa la opción a mano con la ruta de arriba",
  "mobile.health.unknownDevice": "Dispositivo desconocido",
  "mobile.health.allowExact": "Permite que Shui use Alarmas y recordatorios",
  "mobile.health.exactEnabled": "Alarmas exactas activadas",
  "mobile.health.repaired":
    "Corregido. Envía una notificación de prueba para ver el banner.",
  "mobile.health.repairFailed":
    "La reparación falló. Ajústalo a mano en los ajustes de notificaciones del sistema.",
  "mobile.health.addedWhitelist": "Añadido a la lista blanca de optimización de batería",
  "mobile.health.alreadyWhitelisted":
    "Ya está en la lista blanca: puedes comprobarlo o quitarlo en la lista",
  "mobile.health.whitelistFailed":
    "No se pudo abrir los ajustes de optimización de batería. Añádelo a mano en los ajustes del sistema.",
  "mobile.health.whitelistOptional":
    "No es imprescindible; solo añade un poco de fiabilidad",
  "mobile.health.copyReport": "Copiar diagnóstico",
  "mobile.health.reportCopied": "Diagnóstico copiado",
  "mobile.health.copyFailed": "No se pudo copiar; haz una captura",
  "mobile.health.repair": "Reparar notificaciones",
  "mobile.health.repairNote": "Restaura tono, banner y vibración predeterminados",
  "mobile.health.openGuide": "Abrir la guía de 3 pasos",
  "mobile.health.reviewGuide": "Repasar la guía de 3 pasos",
  "mobile.health.step.order": "Orden de reparación",
  "mobile.health.step.pending": "{count} pendientes",
  "mobile.health.step.confirm": "Por confirmar",
  "mobile.health.check.permission": "Permiso de notificaciones",
  "mobile.health.check.permissionHint":
    "Shui no puede enviar notificaciones, así que todos los recordatorios se descartan en silencio",
  "mobile.health.check.exact": "Alarmas exactas",
  "mobile.health.check.exactHint":
    "Apagado: los recordatorios pueden retrasarse 10 minutos o más",
  "mobile.health.check.style": "Estilo de notificación",
  "mobile.health.style.hintOk": "Banner, tono y vibración están activados",
  "mobile.health.style.banner": "Banner",
  "mobile.health.style.ringtone": "Tono",
  "mobile.health.style.vibration": "Vibración",
  "mobile.health.style.lockscreenRow":
    "Pantalla de bloqueo: confírmalo en los ajustes de notificaciones",
  "mobile.health.overdue.title": "La alarma no sonó: ",
  "mobile.health.overdue.body":
    "La alarma programada a las {time} lleva {seconds}s de retraso sin dispararse; normalmente el segundo plano está apagado o el proceso fue congelado. Empieza por «Inicio automático» y «Comportamiento completo en segundo plano» más abajo.",
  "mobile.health.details.title": "Detalles de ejecución",
  "mobile.health.details.next": "Próximo {time}",
  "mobile.health.details.recentMissed": "Último recordatorio perdido",
  "mobile.health.details.notDelivered": "{time} no entregado",
  "mobile.health.details.alarmHandle": "Gestor de alarma",
  "mobile.health.details.clearedBySystem": "Eliminado por el sistema",
  "mobile.health.details.deviceState": "Estado del dispositivo",
  "mobile.health.details.belowFour": " (por debajo de 4 no hay banner)",
  "mobile.health.report.title": "Diagnóstico de Shui",
  "mobile.health.report.time": "Hora",
  "mobile.health.report.gap": "Intervalo",
  "mobile.health.report.scheduled": "Alarma programada",
  "mobile.health.report.lastReminder": "Último recordatorio",
  "mobile.health.report.exact": "Alarma exacta",
  "mobile.health.report.permission": "Permiso de notificaciones",
  "mobile.health.report.importance": "Importancia del canal",
  "mobile.health.report.headsUp": "Banner",
  "mobile.health.report.sound": "Sonido",
  "mobile.health.report.vibration": "Vibración",
  "mobile.health.report.whitelist": "Lista blanca de batería",
  "mobile.health.report.dozing": "Sueño profundo (Doze)",
  "mobile.health.report.active": "Activo",
  "mobile.health.report.screenOn": "Pantalla encendida",
  "mobile.health.report.screenOff": "Pantalla apagada",
  "mobile.health.report.missed": "Perdido",
  "mobile.health.report.none": "Ninguno",
  "mobile.health.report.device": "Dispositivo",
  "mobile.health.report.goal": "Notificación de objetivo",
  "mobile.health.report.goalNotified": "Enviada hoy",
  "mobile.health.report.goalNotSent": "No enviada hoy",
  "mobile.health.report.goalResult": "Último intento",
  "mobile.health.goalTest": "Enviar notificación de objetivo de prueba",
  "mobile.health.goalTestHint":
    "Si no llegó la notificación de objetivo de hoy, envía una por el mismo canal",
  "mobile.health.goalTestSent": "Notificación de objetivo de prueba enviada",
  "mobile.health.goalTestFailed":
    "El sistema bloqueó la notificación; revisa el permiso y el canal",
  "mobile.health.report.on": "Sí",
  "mobile.health.report.off": "No",
  "mobile.health.report.channel": "Canal",
  "mobile.health.report.readAt": "Última lectura",
  "mobile.guide.step.permission": "Permitir notificaciones",
  "mobile.guide.step.switches": "Activar los interruptores",
  "mobile.guide.step.background": "Segundo plano",
  "mobile.guide.stepAria": "Paso {current} de {total}",
  "mobile.guide.title": "Haz que los recordatorios salgan de verdad",
  "mobile.guide.stepsBadge": "{count} pasos",
  "mobile.guide.subtitle":
    "Se configura una vez y dura para siempre · alrededor de 1 minuto",
  "mobile.guide.later": "Configurar después",
  "mobile.guide.doneToast":
    "Configuración completa: cuando llegue un recordatorio habrá banner, sonido y vibración",
  "mobile.guide.allow": "Permitir notificaciones",
  "mobile.guide.goEnable": "Abrir ajustes",
  "mobile.guide.next": "Siguiente",
  "mobile.guide.prev": "Atrás",
  "mobile.guide.openedNext": "Listo, siguiente",
  "mobile.guide.goNotificationSettings": "Ir a ajustes de notificaciones",
  "mobile.guide.finish": "Terminar configuración",
  "mobile.guide.diagram.permissionAria":
    "Ilustración del diálogo de permisos: toca Permitir a la derecha cuando aparezca",
  "mobile.guide.diagram.allowTitle": "¿Permitir notificaciones?",
  "mobile.guide.diagram.allowBody": "«Shui» quiere enviarte notificaciones",
  "mobile.guide.diagram.deny": "No permitir",
  "mobile.guide.diagram.allow": "Permitir",
  "mobile.guide.diagram.switchesAria":
    "Ilustración de ajustes de notificaciones: banner, pantalla de bloqueo, tono y vibración activados en este ejemplo",
  "mobile.guide.diagram.manageTitle": "Gestión de notificaciones",
  "mobile.guide.diagram.banner": "Banner",
  "mobile.guide.diagram.lockscreen": "Pantalla de bloqueo",
  "mobile.guide.diagram.ringtone": "Tono",
  "mobile.guide.diagram.vibration": "Vibración",
  "mobile.guide.step0.title": "Permitir notificaciones",
  "mobile.guide.step0.bodyStart":
    "El sistema debe permitir que Shui envíe notificaciones; si no, todos los recordatorios se descartan:",
  "mobile.guide.step0.bodyEmphasis":
    "aunque el interruptor de la app diga «activado», no sirve",
  "mobile.guide.step0.bodyEnd": ".",
  "mobile.guide.step0.caption": "Ilustración · toca Permitir cuando aparezca el diálogo",
  "mobile.guide.step1.title": "Activa los 4 interruptores",
  "mobile.guide.step1.bodyStart":
    "En muchos sistemas (OPPO / Xiaomi / vivo / Huawei, etc.) vienen apagados por defecto. Sin ellos, el recordatorio se queda callado en la barra:",
  "mobile.guide.step1.bodyEmphasis": "sin banner, sin sonido, sin vibración",
  "mobile.guide.step1.bodyEnd": ".",
  "mobile.guide.step1.caption":
    "Ilustración · activa banner, pantalla de bloqueo, tono y vibración uno a uno",
  "mobile.guide.step1.silentHint":
    "Aprovecha para comprobar que «Notificaciones silenciosas / Tratar como poco importante» está apagado.",
  "mobile.guide.step2.title": "Que el segundo plano avise a tiempo",
  "mobile.guide.step2.bodyStart":
    "Activa ambos: solo el inicio automático sigue congelándose con la pantalla bloqueada.",
  "mobile.guide.step2.bodyEmphasis":
    "con ambos apagados, casi no llegarán recordatorios",
  "mobile.guide.step2.bodyEnd": ".",
  "mobile.guide.step2.exactTitle": "Alarmas exactas",
  "mobile.guide.step2.exactHint":
    "Permite «Alarmas y recordatorios» para acertar la hora; si no, puede llegar 10 minutos tarde o más",
  "mobile.guide.step2.battery":
    "Pon además la batería en «Sin restricciones» y desactiva {label}",
  "mobile.guide.step2.lockHint":
    "Luego mantén pulsado Shui en aplicaciones recientes y elige «Bloquear» (la mayoría de sistemas lo permite) para evitar la limpieza con un toque.",

  "mobile.fullscreen.timeToDrink": "Toca beber",
  "mobile.fullscreen.closeIn": "Se cierra en {seconds}s",
  "mobile.fullscreen.heading": "¿Ya bebiste?",
  "mobile.fullscreen.drank": "{amount} ml hoy",
  "mobile.fullscreen.goal": "Objetivo {amount} ml",
  "mobile.fullscreen.skip": "Omitir",
  "mobile.fullscreen.saveFailed":
    "No se pudo guardar. Inténtalo de nuevo o regístralo en la pestaña de hoy.",
  "mobile.fullscreen.notificationHint":
    "Con la app cerrada, este recordatorio llega igualmente como notificación del sistema; puedes registrar un vaso desde ella.",
  "mobile.fullscreen.tip1":
    "Apunta a 1500–1700 ml al día, unos 7–8 vasos, para mantenerte hidratado 💧",
  "mobile.fullscreen.tip2":
    "Pequeños sorbos a menudo, sin pasar de 200 ml por toma; más amable con tus riñones ❤️",
  "mobile.fullscreen.tip3":
    "Fíjate en el color de la orina: amarillo claro es lo ideal; oscuro, bebe 🌟",
  "mobile.fullscreen.tip4":
    "¿Trabajando sentado? Bebe 100–150 ml cada hora para mantenerte concentrado 💻",
  "mobile.fullscreen.tip5":
    "No esperes a tener sed: ya será deshidratación leve 💦",
  "mobile.fullscreen.tip6":
    "El agua a 35–40 °C es lo ideal; demasiado caliente puede perjudicar 🌡️",
  "mobile.fullscreen.tip7":
    "El agua natural o mineral es la mejor opción: segura y sana ✨",

  "mobile.missed.title": "El recordatorio de las {time} no llegó",
  "mobile.missed.cleared": "El sistema eliminó la alarma programada",
  "mobile.missed.notShown": "La alarma estaba programada, pero no apareció la notificación",
  "mobile.missed.checkTwo": "Comprueba que estos dos ajustes estén activados",
  "mobile.missed.tipSwipe":
    "Además: sal con Atrás o Inicio; no cierres la app desde aplicaciones recientes.",
  "mobile.missed.tipExact": "Además: asegúrate de permitir las alarmas exactas.",
  "mobile.missed.viewSteps": "Ver los pasos de configuración",
  "mobile.missed.gotIt": "Entendido",

  /**
   * 星期缩写。西语两字母形式（Do Lu Ma Mi Ju Vi Sá），与英文同理避免单字母歧义：
   * 「M」同时是 Lunes/Martes（西语周一 Miércoles 会与 Martes 冲突），只能靠格子位置猜。
   */
  "feedback.title": "Comentarios",
  "feedback.back": "Atrás",
  "feedback.hero.title": "Cuéntanos qué piensas",
  "feedback.hero.subtitle": "Tus comentarios se abren en tu propia app de correo. Nada se envía automáticamente: tú decides si lo envías.",
  "feedback.category.label": "Categoría",
  "feedback.category.general": "General",
  "feedback.category.bug": "Informar de un error",
  "feedback.category.feature": "Sugerencia de función",
  "feedback.category.translation": "Problema de traducción",
  "feedback.category.content": "Problema de contenido",
  "feedback.category.other": "Otro",
  "feedback.content.label": "Tu comentario",
  "feedback.content.hint": "Cuantos más detalles des, más fácil será ayudarte",
  "feedback.content.placeholder": "p. ej. La hora configurada en la pantalla de recordatorio no se guarda…",
  "feedback.reply.label": "Correo de respuesta (opcional)",
  "feedback.reply.hint": "Solo se incluye si lo rellenas",
  "feedback.reply.placeholder": "you@example.com",
  "feedback.reply.invalid": "Escribe un correo electrónico válido",
  "feedback.privacy": "El correo solo incluye lo que escribas, la categoría, tu idioma, la versión de la app y datos del entorno del sistema: sin identificadores de dispositivo, ubicación ni datos de cuenta.",
  "feedback.submit": "Continuar en la app de correo",
  "feedback.submitting": "Abriendo la app de correo…",
  "feedback.copyEmail": "Copiar dirección de correo",
  "feedback.emailCopied": "Dirección de correo copiada",
  "feedback.copyFailed": "No se pudo copiar: inténtalo de nuevo",
  "feedback.mailOpened": "Borrador listo: pulsa Enviar en tu app de correo",
  "feedback.mailUnavailable": "No se encontró ninguna app de correo",
  "feedback.mailFallbackHint": "Copia la dirección y envíala desde cualquier app de correo.",

  "weekday.short.0": "Do",
  "weekday.short.1": "Lu",
  "weekday.short.2": "Ma",
  "weekday.short.3": "Mi",
  "weekday.short.4": "Ju",
  "weekday.short.5": "Vi",
  "weekday.short.6": "Sá",
  "weekday.long.0": "Domingo",
  "weekday.long.1": "Lunes",
  "weekday.long.2": "Martes",
  "weekday.long.3": "Miércoles",
  "weekday.long.4": "Jueves",
  "weekday.long.5": "Viernes",
  "weekday.long.6": "Sábado",
  "sync.title": "Sincronización entre dispositivos",
  "sync.takeover": "Recordar en este móvil (2 horas)",
  "sync.description": "Registra un vaso en el escritorio y vealo en el móvil. Sin cuenta.",
  "sync.descriptionUnavailable": "Sincronización no configurada. Los registros locales funcionan.",
  "sync.create": "Crear sincronización",
  "sync.join": "Unirse",
  "sync.codePlaceholder": "Introduzca el código de 8 caracteres",
  "sync.codeLabel": "Código de emparejamiento",
  "sync.refreshCode": "Actualizar código",
  "sync.unbind": "Desvincular",
  "sync.waitingHint": "Esperando al otro dispositivo…",
  "sync.primaryHint": "Sincronizado · este dispositivo envía recordatorios",
  "sync.secondaryHint": "Sincronizado · otro dispositivo envía recordatorios",
  "sync.state.waiting": "Esperando",
  "sync.state.offline": "Sin conexión",
  "sync.state.error": "Error",
  "sync.state.synced": "Sincronizado",
  "sync.error.invalidCode": "Código incorrecto. Inténtelo de nuevo.",
  "sync.error.roomNotFound": "Este código de emparejamiento ha caducado. Pide al otro dispositivo que lo regenere y vuelve a intentarlo.",
  "sync.error.roomFull": "Ya hay un dispositivo de este tipo vinculado",
  "sync.error.notConfigured": "La sincronización aún no está configurada",
  "sync.error.generic": "Sincronización no disponible. Los registros locales funcionan.",
  "sync.error.removedByPeer": "Este dispositivo se ha quitado de la sincronización. Introduce el código de nuevo para reconectarlo.",
  "sync.error.rulesOutdated": "Sincronización no disponible: las reglas en la nube están desactualizadas",
  "sync.error.authUnavailable": "Sincronización no disponible: el inicio de sesión anónimo está desactivado",
  "crossDevice.todayTotal": "Total de hoy",
  "crossDevice.dedupeHint": "¿Ambos dispositivos registraron agua hoy? Pro lo unifica en un solo progreso.",
  "crossDevice.dedupeHintCta": "Ver la deduplicación",
  "crossDevice.connected": "Conectado",
  "crossDevice.freeNote": "La versión gratuita sincroniza el consumo de hoy; fusionar historial, ajustes y toma de recordatorios son Pro.",
  "crossDevice.installMobile": "Instalar en el teléfono",
  "crossDevice.installDesktop": "Instalar en el ordenador",
  "crossDevice.confirmUnbind": "Confirmar desvinculación",
  "crossDevice.desktop": "Ordenador",
  "crossDevice.mobile": "Teléfono",
  "crossDevice.thisDevice": "Este dispositivo",
  "crossDevice.remove": "Quitar",
  "crossDevice.confirmRemove": "Confirmar",
  "settings.nav.sync": "Sincronización",
  "settings.nav.pro": "Actualizar a Pro",
  "pro.title": "Shui Pro",
  "pro.tagline": "Sincronización completa entre dispositivos: fusión del historial, ajustes y toma de recordatorios",
  "pro.rulesTitle": "Reglas de sincronización",
  "pro.feature.sync.title": "Fusión de historial y estadísticas",
  "pro.feature.sync.desc": "El historial y las estadísticas se fusionan automáticamente; también se sincronizan intervalo, objetivo, horario, cantidades rápidas y sonido.",
  "pro.feature.devices.title": "1 ordenador + 1 teléfono",
  "pro.feature.devices.desc": "Un ordenador y un teléfono pueden sincronizarse a la vez. Para cambiar de dispositivo, elimina primero el antiguo: los datos nunca se sobrescriben.",
  "pro.feature.reminder.title": "Los recordatorios te siguen",
  "pro.feature.reminder.desc": "El ordenador te avisa en el escritorio y el teléfono toma el relevo al salir, sin avisos duplicados.",
  "pro.availability": "Pro está disponible en Android a través de Google Play. La versión de escritorio es una descarga gratuita y funciona junto con Pro en Android.",
  "pro.cta": "Ver Shui Pro en Google Play",
  "pro.desktopCta": "Descargar Pro para escritorio",
  "pro.desktopNote": "La versión de escritorio requiere Pro en Android.",
  "pro.pitch": "Convierte dos dispositivos en un historial de consumo completo.",
  "pro.point1": "El historial y las estadísticas se fusionan solos, sin perder nada al cambiar de dispositivo",
  "pro.point2": "Al dejar el ordenador, el teléfono asume los recordatorios sin duplicarlos",
  "pro.noAccount": "Sin cuenta",
  "pro.freeNote": "La versión gratuita ya sincroniza el progreso de hoy; Pro añade la fusión completa y la toma de recordatorios.",
  "settings.section.appearance": "Apariencia",
  "settings.section.behavior": "Comportamiento",
  "settings.section.privacy": "Privacidad",
  "settings.section.plan": "Plan de recordatorios",
  "settings.section.channel": "Canal de recordatorios",
  "mobile.today.next.byPhone": "Recordatorio en el móvil · sobre las {time}",
  "mobile.today.next.byPhoneNoTime": "Recordatorio en el móvil",
  "mobile.today.next.byDesktop": "Recordatorio en el ordenador · sobre las {time}",
  "mobile.today.next.byDesktopNoTime": "Recordatorio en el ordenador",
  "goal.celebrate.title": "Objetivo diario cumplido",
  "goal.celebrate.subtitle": "Hoy has bebido {total} ml",
  "goal.celebrate.streak": "Racha de {days} días",
  "goal.celebrate.next": "Mañana será el día {days}",
  "goal.celebrate.dismiss": "Toca en cualquier sitio para cerrar",
  "streak.milestone.title": "Racha de {days} días",
  "streak.milestone.desc": "Has desbloqueado un hito",
  "streak.milestone.view": "Ver",
  "streak.panel.bestTop": "Mejor racha: {days} días y subiendo",
  "streak.panel.makeupUsed": "{count} tarjeta(s) de recuperación usadas este mes",
  "streak.makeup.title": "Tu racha de {days} días casi se rompe",
  "streak.makeup.titleZero": "Ayer no llegaste — recupéralo",
  "streak.makeup.desc": "{date}: {total} de {goal} ml",
  "streak.makeup.descEmpty": "{date}: sin registro, objetivo {goal} ml",
  "streak.makeup.result": "La racha pasará a {days} días",
  "streak.makeup.quota": "Quedan {count} tarjeta(s) este mes",
  "streak.makeup.action": "Recuperar",
  "streak.makeup.toast": "Recuperado — racha de {days} días",
  "streak.makeup.failed": "No se pudo recuperar. Inténtalo más tarde",
  "streak.makeup.failedWindow": "Solo se pueden recuperar los últimos 3 días",
  "streak.makeup.failedNoCards": "No quedan tarjetas este mes",
  "streak.makeup.failedCompleted": "Ese día ya cumplió el objetivo",
  "sync.joinLink": "¿Ya tienes un código? Únete aquí",
  "sync.cancel": "Cancelar",
  "sync.lastSynced": "Última sincronización {time}",
  "sync.rateLimit": "Demasiados códigos erróneos. Reintenta en {seconds} s",
  "sync.error.timeout": "Se agotó el tiempo de conexión. Revisa tu red",
  "sync.unbindTitle": "¿Desvincular este dispositivo?",
  "sync.unbindDesc": "Este dispositivo volverá a enviar sus propios recordatorios. Tus registros locales se mantienen.",
  "sync.unbindKeep": "Conservar datos en la nube",
  "sync.unbindKeepHint": "Si se marca, los registros y el código se quedan para el otro dispositivo, así puedes volver a vincularlo con el mismo código. Por defecto se elimina el código.",
  "sync.unbindSoloHint": "Aún no hay otro dispositivo, así que desvincular también borra los datos en la nube.",
  "sync.devicesTitle": "Dispositivos conectados",
  "sync.deviceSelf": "este dispositivo",
  "sync.devicePrimary": "envía recordatorios",
  "sync.deviceActive": "En línea",
  "sync.deviceLocked": "Pantalla bloqueada",
  "sync.devicePaused": "Recordatorios en pausa",
  "sync.deviceOffline": "Sin conexión",
  "sync.deviceDesktop": "Ordenador",
  "sync.deviceMobile": "Teléfono",
  "sync.deviceRemove": "Quitar",
  "sync.deviceRemoved": "Dispositivo eliminado",
  "sync.removeDeviceTitle": "¿Quitar este dispositivo?",
  "sync.removeDeviceDesc": "Al quitarlo, {device} dejará de sincronizarse de inmediato. Tendrás que introducir el código de nuevo para reconectarlo. Tus registros locales se mantienen.",
  "sync.merge.title": "Combinar registros",
  "sync.merge.body": "La nube tiene {remoteEntries} registros en {remoteDays} días y este dispositivo {localEntries} en {localDays} días. Se combinan sin duplicados.",
  "sync.merge.hint": "Los registros eliminados también se sincronizan, así ambos lados quedan iguales.",
  "sync.merge.configTitle": "Estos ajustes pasarán a los del otro dispositivo",
  "sync.merge.configSame": "Los ajustes de recordatorio coinciden con el otro dispositivo",
  "sync.merge.configMore": "{count} más",
  "sync.merge.configApplied": "Ajustes de recordatorio sincronizados desde el otro dispositivo",
  "sync.config.gap": "Intervalo de recordatorio",
  "sync.config.gold": "Objetivo diario",
  "sync.config.weekdays": "Días de recordatorio",
  "sync.config.timeRange": "Horario de recordatorio",
  "sync.config.quickAmounts": "Cantidades rápidas",
  "sync.config.sound": "Sonido",
  "sync.config.minutes": "{value} min",
  "sync.config.on": "Activado",
  "sync.config.off": "Desactivado",
  "sync.merge.confirm": "Empezar a combinar",
  "sync.merge.cancel": "Cancelar y salir",
  "sync.state.syncing": "Sincronizando",
  "sync.batchHint": "Los registros se sincronizan automáticamente en {seconds} segundos",
  "sync.merge.abortedOnLeave": "Saliste de la vista previa de fusión sin cambios",
  "mobile.config.remoteApplied": "Los ajustes de recordatorio se actualizaron desde el otro dispositivo",
    "pro.locked.title": "Desbloquear con Pro",
    "pro.locked.description": "El mapa de calor anual y la exportación de datos forman parte de la compra única Pro.",
    "pro.upgrade": "Conocer Pro",
    "settings.general.trayRing.title": "Anillo de progreso en la barra de menús",
    "settings.general.trayRing.description": "Muestra el progreso de hoy como un pequeño anillo en la barra de menús (Pro)",
    "settings.statistics.heatmap.title": "Mapa de calor anual de hidratación",
    "settings.statistics.heatmap.description": "Cada cuadro es un día; cuanto más oscuro, más cerca del objetivo",
} satisfies Record<MessageKey, string>;
