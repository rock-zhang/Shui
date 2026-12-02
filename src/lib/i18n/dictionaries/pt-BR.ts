/**
 * 巴西葡语词典。key 必须与 zh-CN.ts 完全对齐，由 satisfies 在编译期保证。
 * 文案用巴葡惯用式（você、suco 等），语气简洁口语、正面激励，与中英西一致。
 * 未覆盖行为（如 12/24 小时制）沿用各功能点的按语言分支：巴葡区惯用 24 小时制。
 */
import type { MessageKey } from "./zh-CN";

export const ptBR = {
  "common.system": "Seguir o sistema",
  "common.light": "Claro",
  "common.dark": "Escuro",
  "common.cancel": "Cancelar",
  "common.refresh": "Atualizar",

  "common.manualDrink.label": "Registrar uma bebida",
  "common.manualDrink.title": "Registre o que você acabou de beber",
  "common.manualDrink.description":
    "Se registra na data local atual; dá para adicionar a qualquer momento, mesmo usando notificações do sistema.",
  "common.manualDrink.retry": "Tentar de novo",
  "common.manualDrink.saving": "Salvando...",
  "common.manualDrink.uncertain":
    "Não foi possível confirmar o salvamento. Toque para tentar de novo; a mesma bebida não conta duas vezes.",
  "common.manualDrink.editQuickAmounts": "Editar valores rápidos",
  "common.manualDrink.decrease": "Menos",
  "common.manualDrink.increase": "Mais",
  "common.manualDrink.resetQuickAmounts": "Restaurar padrão",
  "common.manualDrink.done": "Pronto",
  "common.manualDrink.quickAmountsSaveFailed":
    "Não foi possível salvar os valores rápidos. Tente de novo.",
  "common.manualDrink.typeLabel": "Tipo de bebida",
  "common.manualDrink.moreTypes": "Mais",

  "drink.group.hydration": "Hidratação do dia a dia",
  "drink.group.dairy": "Leites e bebidas vegetais",
  "drink.group.sweet": "Bebidas doces e energéticas",
  "drink.group.other": "Álcool e sopas",
  "drink.type.water": "Água",
  "drink.type.sparkling": "Água com gás",
  "drink.type.tea": "Chá",
  "drink.type.coffee": "Café",
  "drink.type.milk": "Leite",
  "drink.type.yogurt": "Iogurte",
  "drink.type.soy_milk": "Leite de soja",
  "drink.type.coconut": "Água de coco",
  "drink.type.juice": "Suco",
  "drink.type.soda": "Refrigerante",
  "drink.type.bubble_tea": "Bubble tea",
  "drink.type.energy": "Bebida energética",
  "drink.type.beer": "Cerveja",
  "drink.type.wine": "Vinho",
  "drink.type.soup": "Sopa",
  "drink.type.other": "Outro",

  "common.details.title": "Detalhes das bebidas",
  "common.details.description":
    "Mostra o intervalo de datas escolhido; o desfazer corrige só registros de bebida, não contagens de lembretes. Registros antigos sem identificador são só para visualização.",
  "common.details.empty": "Nenhum registro de bebida ainda",
  "common.details.undoSuccess": "Desfeito. As estatísticas foram recarregadas.",
  "common.details.undoFailed":
    "Não foi possível confirmar o desfazer. Tente de novo; repetir não desconta duas vezes.",
  "common.details.untracked":
    "Volume antigo sem detalhes: {amount} ml (não pode ser desfeito por item)",
  "common.details.unknownTime": "Horário desconhecido",
  "common.details.confirmUndo": "Desfazer este registro?",
  "common.details.undoing": "Desfazendo",
  "common.details.confirm": "Confirmar",
  "common.details.undo": "Desfazer",
  "common.details.legacy": "Registro antigo · só visualização",

  "language.title": "Idioma",
  "language.system": "Seguir o sistema",

  "settings.general.title": "Geral",
  "settings.general.autoStart.title": "Iniciar com o sistema",
  "settings.general.autoStart.description":
    "Começa a contagem em segundo plano ao iniciar, sem abrir janela; abra as preferências pela bandeja",
  "settings.general.countdown.title": "Contagem regressiva",
  "settings.general.countdown.description":
    "Mostra a contagem na barra de menus; suportado no macOS e no Linux",
  "settings.general.fullScreen.title": "Lembrete em tela cheia",
  "settings.general.fullScreen.description":
    "Mostra os lembretes em tela cheia; desativado, usa notificações do sistema",
  "settings.general.fullScreen.turnOffToast":
    "Os lembretes passarão a usar notificações do sistema. Garanta que o Shui tenha permissão para enviá-las",
  "settings.general.fullScreen.authorize": "Abrir configurações",
  "settings.general.fullScreen.scopeTitle": "Telas para os lembretes em tela cheia",
  "settings.general.fullScreen.scopeDescription":
    "Com vários monitores, exiba o lembrete em apenas uma tela para não bloquear o trabalho nas outras",
  "settings.general.fullScreen.scopeAll": "Todas as telas",
  "settings.general.fullScreen.scopePrimary": "Apenas a tela principal",
  "settings.general.sound.title": "Som do lembrete",
  "settings.general.sound.description":
    "Toca um som de confirmação ao registrar água; desativado, fica em silêncio total",
  "settings.general.trayRing.title": "Anel de progresso na barra de menus",
  "settings.general.trayRing.description": "Mostra o progresso de hoje como um pequeno anel na barra de menus",
  "settings.general.desktopWidget.title": "Widget da área de trabalho",
  "settings.general.desktopWidget.description":
    "Mostra uma janela de hidratação arrastável na área de trabalho; oculta automaticamente quando outro app entra em tela cheia ou a tela é bloqueada",
  "settings.general.desktopWidget.alwaysOnTop.title": "Widget sempre visível",
  "settings.general.desktopWidget.alwaysOnTop.description":
    "Mantém o widget acima das janelas de outros apps; desative para permitir que outros apps o cubram",
  "widget.title": "Hoje",
  "widget.goalReached": "Meta atingida",
  "widget.openApp": "Abrir o app",
  "settings.general.notification.deniedTitle":
    "Notificações do sistema desativadas",
  "settings.general.notification.deniedDescription":
    "As notificações do Shui estão desativadas nas configurações do sistema. Ao fim da contagem você não receberá lembretes. Reative as notificações nas configurações do sistema.",
  "settings.general.notification.unknownTitle":
    "As notificações do sistema podem não funcionar",
  "settings.general.notification.unknownDescription":
    "No momento, os lembretes usam notificações do sistema. Se o Shui não tiver permissão para enviá-las, você não receberá lembretes ao fim da contagem. Libere a permissão abaixo e aguarde o próximo lembrete.",
  "settings.general.notification.openSettings":
    "Abrir configurações de notificação",
  "settings.general.notification.sendTest": "Enviar notificação de teste",
  "settings.general.notification.testSent":
    "Notificação de teste enviada. Se não apareceu, verifique se o Shui pode enviar notificações",
  "settings.general.notification.testFailed":
    "Falha ao enviar a notificação de teste. Confira as configurações de notificação do sistema",
  "settings.general.notification.openHintMac":
    "Abra Ajustes do Sistema → Notificações → Shui e ative Permitir Notificações",
  "settings.general.notification.openHintWindows":
    "Abra Configurações → Sistema → Notificações, encontre o Shui e ative as notificações",
  "settings.general.notification.openHintLinux":
    "Encontre o Shui nas configurações de notificação do sistema e ative as notificações",
  "settings.general.appearance.title": "Tema",
  "settings.general.appearance.description":
    "Escolha claro, escuro ou seguir o sistema",
  "settings.general.appearance.placeholder": "Escolher tema",
  "settings.general.analytics.title": "Estatísticas anônimas de uso",
  "settings.general.analytics.description":
    "Só uso de recursos e falhas; nada de registros de água ou horários. Desative quando quiser",
  "settings.general.language.title": "Idioma da interface",
  "settings.general.language.description":
    "Escolha o idioma da interface ou siga o sistema",
  "settings.general.error.load":
    "Falha ao carregar as configurações gerais. Abra as configurações de novo",
  "settings.general.error.autoStart":
    "Falha ao atualizar a inicialização automática. Tente de novo",

  "settings.nav.general": "Geral",
  "settings.nav.reminder": "Lembretes",
  "settings.nav.history": "Histórico",
  "settings.nav.shortcut": "Atalhos",
  "settings.nav.data": "Dados e backup",
  "settings.nav.statistics": "Estatísticas",
  "settings.nav.about": "Sobre",

  "settings.history.title": "Histórico de consumo",
  "settings.history.error":
    "Não foi possível ler os registros agora. Atualize e tente de novo.",
  "settings.history.loading": "Carregando registros...",
  "settings.history.todayProgress": "Progresso de hoje",
  "settings.history.todayAmount": "{total} ml de {goal} ml",
  "settings.history.goalReached": "Meta batida",
  "settings.history.noGoal":
    "Nenhuma meta de água definida. Defina uma na página Lembretes.",

  "settings.shortcut.title": "Atalhos",
  "settings.shortcut.quit.label": "Sair",
  "settings.shortcut.quit.description":
    "Pressione Esc na tela do lembrete para fechá-lo",

  "settings.about.title": "Sobre",
  "settings.about.project.title": "Sobre o projeto",
  "settings.about.project.description1":
    "Um pequeno app que ajuda você a criar o hábito de se hidratar bem. Com base na meta que você definir, ele lembra de beber nos horários certos, mantendo sua hidratação e sua saúde em dia.",
  "settings.about.project.description2":
    "Se tiver ideias ou encontrar problemas, fale com a gente por um dos canais abaixo. Seu feedback nos ajuda a melhorar!",
  "settings.about.project.repo": "Repositório de código aberto: rock-zhang/Shui",
  "settings.about.version": "Versão",
  "settings.about.checking": "Verificando...",
  "settings.about.check": "Verificar atualizações",
  "settings.about.installing": "Atualizando {progress}%",
  "settings.about.updateNow": "Atualizar agora",
  "settings.about.updateFound": "Nova versão disponível: {version}",
  "settings.about.contact": "Fale com a gente",
  "settings.about.wechat": "WeChat: {id}",
  "settings.about.mailSubject": "Feedback sobre o Shui",
  "settings.about.mailBody":
    "Descreva o problema ou a ideia:\n\n\n---\nShui {version}\nPlataforma: Desktop",
  "settings.about.mailCopied":
    "Nenhum app de e-mail encontrado — o endereço foi copiado",

  "settings.about.privacy": "Política de privacidade",
  "settings.about.privacyAction": "Ver",

  "settings.data.title": "Dados e backup",
  "settings.data.description":
    "Dois blocos por onde os dados ficam: em cima o que segue sua conta, embaixo o que você leva como arquivo.",
  "settings.data.account.syncGroup": "Sincronização entre dispositivos (Pro)",
  "settings.data.account.backupGroup": "Backup na nuvem (grátis)",
  "settings.data.account.todayGroup": "Sincronização de hoje (grátis)",
  "settings.data.account.title": "Conta e sincronização",
  "settings.data.account.description":
    "Exige login ou pareamento. Os dados ficam na sua conta ou entre aparelhos, e um aparelho novo os recupera ao entrar.",
  "settings.data.local.title": "Backup local",
  "settings.data.local.description":
    "Sem login. O arquivo exportado é seu: guarde ou importe em outro aparelho; só registros de bebida, sem tema nem configurações.",
  "settings.data.backup.title": "Fazer backup dos registros",
  "settings.data.backup.description":
    "O backup JSON guarda totais diários, horários das bebidas, metas históricas e informações de desfazer. Não inclui estatísticas de lembretes, configurações nem tema.",
  "settings.data.backup.export": "Exportar backup JSON",
  "settings.data.backup.saved": "Backup dos registros salvo.",
  "settings.data.backup.canceled": "Salvamento do backup cancelado.",
  "settings.data.import.title": "Importar backup",
  "settings.data.import.description":
    "Escolha um arquivo JSON exportado por esta função (até 16 MB). Antes de confirmar, só checamos e mostramos a prévia. A importação adiciona só datas que faltam; datas existentes são puladas por inteiro, sem mesclar nem sobrescrever. CSV não é suportado.",
  "settings.data.import.choose": "Escolher arquivo de backup",
  "settings.data.import.canceled": "Seleção de arquivo cancelada.",
  "settings.data.import.passphrase.title": "Este backup é criptografado",
  "settings.data.import.passphrase.description":
    "Digite a senha que você definiu no backup automático. Os registros só são lidos depois de descriptografados. A senha não é enviada e não pode ser recuperada se você esquecê-la.",
  "settings.data.import.passphrase.confirm": "Descriptografar e visualizar",
  "settings.data.import.encryptedDesktop":
    "Este é um backup criptografado do Android (.shui). Restaure no Shui para Android — o app de desktop só lê backups JSON.",
  "settings.data.import.previewLabel": "Prévia da importação",
  "settings.data.import.range": "{from} a {to}",
  "settings.data.import.backupRecords": "Registros do backup",
  "settings.data.import.backupRecordsValue": "{days} dias / {entries} registros",
  "settings.data.import.expectedNew": "Novo a importar",
  "settings.data.import.expectedNewValue": "{days} dias / {amount} ml",
  "settings.data.import.existingDates": "Datas existentes",
  "settings.data.import.existingDatesValue": "{days} dias serão pulados",
  "settings.data.import.confirmNote":
    "Na confirmação, os registros locais são checados de novo; datas adicionadas depois da prévia também são puladas. Se um dia já existe por inteiro, ele não é mesclado mesmo com registros faltando.",
  "settings.data.import.confirm": "Importar datas que faltam",
  "settings.data.import.importing": "Importando...",
  "settings.data.import.allExist":
    "Todas as datas já existem. Nada a importar.",
  "settings.data.import.received":
    "Importação concluída: {days} dias novos, {amount} ml no total; {skipped} datas existentes puladas.",
  "settings.data.import.alreadyReceived":
    "Esta importação já foi concluída: {days} dias novos, {amount} ml no total; {skipped} datas existentes puladas.",
  "settings.data.import.canceledNotice":
    "Importação cancelada. Os registros locais não mudaram.",
  "settings.data.busy": "Processando, aguarde...",
  "settings.data.error": "A operação falhou. Tente de novo",

  "mobile.tab.today": "Hoje",
  "mobile.tab.reminder": "Lembretes",
  "mobile.tab.data": "Dados",
  "mobile.tab.me": "Perfil",
  "mobile.nav.label": "Navegação principal",
  "mobile.brand": "Lembretes de hidratação",
  "mobile.header.today.subtitle": "Pouco a pouco, no seu ritmo",
  "mobile.header.reminder.subtitle":
    "Crie um ritmo de hidratação que combine com você",
  "mobile.header.data.subtitle": "Acompanhe sua constância dia a dia",
  "mobile.header.me.subtitle": "Preferências, backup e sobre",
  "mobile.ring.aria": "Você bebeu {total} ml hoje; meta de {goal} ml",
  "mobile.ring.reached": "Meta do dia alcançada",
  "mobile.ring.remaining": "Faltam {amount} ml",

  "mobile.data.pro.title": "Mapa anual",
  "mobile.data.pro.desc": "Um quadradinho por dia, para ver de relance as fases boas.",
  "mobile.data.pro.locked": "Desbloqueie o mapa anual e a exportação de dados",
  "mobile.data.export.title": "Exportar dados",
  "mobile.data.export.desc": "Salve um arquivo para importar em outra versão ou dispositivo.",
  "mobile.data.period.7": "Últimos 7 dias",
  "mobile.data.period.30": "Últimos 30 dias",
  "mobile.data.period.label": "Período",
  "mobile.data.today": "Hoje",
  "mobile.data.average": "Média diária",
  "mobile.data.completed": "Na meta",
  "mobile.data.streak": "Sequência",
  "mobile.data.daysUnit": "dias",
  "mobile.data.trend.title": "Tendência de consumo",
  "mobile.data.trend.description": "Total diário · meta {goal} ml",
  "mobile.data.trend.tooltip": "{date}: {total} ml",
  "mobile.data.trend.note":
    "Eixo máximo {max} ml · verde = dias na meta · linha tracejada = meta atual · deslize para ver mais",
  "mobile.data.habit.title": "Hábitos de hidratação",
  "mobile.data.habit.description":
    "Distribuição por horário · com base em {count} registros válidos",
  "mobile.data.habit.emptyTitle": "Ainda sem dados suficientes",
  "mobile.data.habit.emptyDescription":
    "Registre algumas bebidas e seus horários preferidos aparecem aqui",
  "mobile.data.habit.entry": "{amount} ml · {count} vezes",
  "mobile.data.type.title": "Composição das bebidas",
  "mobile.data.type.description":
    "Proporção de cada tipo no período escolhido",
  "mobile.data.type.entry": "{amount} ml · {count} vezes · {percentage}%",
  "mobile.data.type.emptyTitle": "Nenhuma bebida registrada ainda",
  "mobile.data.type.emptyDescription":
    "Registre qualquer bebida e o resumo por tipo aparece aqui",
  "mobile.data.interval.average": "Intervalo médio entre bebidas",
  "mobile.data.interval.note":
    "Apenas registros consecutivos no mesmo dia, com base em {count} intervalos válidos",
  "mobile.data.reminder.title": "Resultados dos lembretes",
  "mobile.data.reminder.description":
    "Lembretes em tela cheia e ações de notificação contam, arquivados pela data de início",
  "mobile.data.reminder.error":
    "As estatísticas de lembretes estão indisponíveis agora",
  "mobile.data.reminder.skipped": "Ignorados / fechados",
  "mobile.data.reminder.timedOut": "Tempo esgotado",
  "mobile.data.reminder.empty":
    "Nenhum lembrete concluído neste período. Lembretes em tela cheia e ações rápidas de notificação contam.",
  "mobile.data.legacy":
    "Alguns registros importados não guardaram a meta do dia; o atingimento é estimado pela meta atual de {goal} ml.",
  "mobile.data.note":
    "A análise por horário inclui só registros com horário; intervalos não cruzam dias, e registros no mesmo horário não geram intervalo.",
  "mobile.data.error":
    "Não foi possível ler os registros locais agora. Tente de novo.",

  "mobile.today.next.loadingSettings": "Carregando configurações de lembrete...",
  "mobile.today.next.pausedUntil": "Pausado até {time}",
  "mobile.today.next.resume": "Retomar",
  "mobile.today.next.paused": "Os lembretes estão pausados",
  "mobile.today.next.goalReached":
    "Meta do dia atingida; lembretes pausados",
  "mobile.today.next.none":
    "Sem próximo lembrete com as configurações atuais",
  "mobile.today.next.loadingTime": "Carregando horário do lembrete...",
  "mobile.today.next.imminent": "O próximo copo pode chegar a qualquer momento",
  "mobile.today.next.today": "Próximo copo por volta de {time}",
  "mobile.today.next.todayMinutes":
    "Próximo copo por volta de {time} · faltam {minutes} min",
  "mobile.today.next.tomorrow":
    "Sem mais lembretes hoje · próximo amanhã às {time}",
  "mobile.today.next.weekday":
    "Sem mais lembretes hoje · próximo lembrete {weekday} às {time}",
  "mobile.today.tip":
    "Vise 1500–1700 ml por dia, em porções pequenas de até 200 ml.",
  "mobile.today.record.aria":
    "Registra {amount} ml de água. Toque e segure para personalizar.",
  "mobile.today.record.done": "Registrado +{amount} ml",
  "mobile.today.cup.editTitle": "Tamanho personalizado do copo",
  "mobile.today.cup.save": "Salvar",
  "mobile.today.cup.updated": "Copo atualizado para {amount} ml",
  "mobile.today.cup.hintBubble": "Toque e segure um cartão para personalizar",
  "mobile.today.cup.hintBubbleDismiss": "Entendi",
  "mobile.today.cup.range": "10–1000 ml, ajuste de 10 em 10 ml",
  "mobile.today.hint.50": "Um gole",
  "mobile.today.hint.100": "Alguns goles",
  "mobile.today.hint.200": "Um copo",
  "mobile.today.hint.300": "Um copo grande",
  "mobile.today.rhythm.title": "Ritmo dos lembretes",
  "mobile.today.rhythm.summary": "A cada {gap} min · {start}–{end}",
  "mobile.today.details.title": "Registro de hoje",
  "mobile.today.details.description":
    "Use desfazer para corrigir um registro errado; confirma antes de aplicar",
  "mobile.today.details.emptyTitle": "Nenhum registro hoje ainda",
  "mobile.today.details.emptyDescription":
    "Depois do primeiro copo, o horário e a quantidade aparecem aqui",
  "mobile.today.details.undoAria": "Desfazer este registro",
  "mobile.today.details.viewAll": "Ver todos os {count}",
  "mobile.today.otherDrink.open": "Registrar outra bebida",
  "mobile.today.otherDrink.title": "Registrar bebida",
  "mobile.today.otherDrink.description":
    "Escolha o tipo de bebida e o copo; entra por inteiro no progresso de hoje",
  "mobile.today.otherDrink.amountLabel": "Escolha o tamanho do copo",
  "mobile.today.otherDrink.recorded": "Registrado {amount} ml · {type}",
  "mobile.today.goalToast": "🎉 Meta do dia alcançada",
  "mobile.today.goalLine": "Faltam {remaining} ml · cerca de {cups} copos",
  "mobile.today.saveUnconfirmed":
    "Salvamento não confirmado. Toque no mesmo botão de novo (não conta duas vezes).",
  "mobile.today.undoSuccess": "Registro desfeito",
  "mobile.today.undoFailed":
    "Desfazer não confirmado. Tente de novo (repetir não desconta duas vezes).",

  "mobile.reminder.loading": "Carregando configurações de lembrete",
  "mobile.reminder.goal.title": "Meta diária",
  "mobile.reminder.goal.description":
    "Ao atingir a meta, os lembretes param; recomendado 1500 ml ou mais",
  "mobile.reminder.goal.aria": "Meta diária de {amount} ml",
  "mobile.reminder.gap.title": "Intervalo dos lembretes",
  "mobile.reminder.gap.description":
    "Lembra a cada intervalo, em minutos",
  "mobile.reminder.gap.unit": "min",
  "mobile.reminder.gap.aria": "Lembra a cada {minutes} minutos",
  "mobile.reminder.weekdays.title": "Repetir",
  "mobile.reminder.weekdays.description":
    "Nenhum dia selecionado = todos os dias",
  "mobile.reminder.time.title": "Período ativo",
  "mobile.reminder.time.description":
    "Fim 00:00 significa meia-noite do dia seguinte",
  "mobile.reminder.methods.title": "Como lembrar",
  "mobile.reminder.methods.description":
    "Os dois canais podem ficar ativos: as notificações do sistema cobrem o segundo plano; a tela cheia aparece com o app aberto",
  "mobile.reminder.notification.title": "Notificações do sistema",
  "mobile.reminder.notification.deniedRequestable":
    "Permissão de notificação desativada; lembretes na tela de bloqueio e em segundo plano não chegam",
  "mobile.reminder.notification.deniedBlocked":
    "A permissão de notificação foi negada pelo sistema; ative nas configurações do sistema",
  "mobile.reminder.notification.on":
    "Chega mesmo com a tela bloqueada ou em segundo plano; registre um copo direto pela notificação",
  "mobile.reminder.notification.off":
    "Desativado; sem lembretes na tela de bloqueio ou em segundo plano",
  "mobile.reminder.notification.allow": "Permitir notificações",
  "mobile.reminder.notification.openSettings":
    "Abrir configurações do sistema",
  "mobile.reminder.fullscreen.title": "Lembrete em tela cheia",
  "mobile.reminder.fullscreen.description":
    "Mostra uma página de lembrete em arco-íris com contagem de 30 segundos enquanto o app está aberto",
  "mobile.reminder.sound.title": "Som do lembrete",
  "mobile.reminder.sound.description":
    "Toca um som de gota d'água quando o lembrete chega",
  "mobile.reminder.pause.title": "Pausar lembretes",
  "mobile.reminder.pause.hour1": "1 hora",
  "mobile.reminder.pause.hour2": "2 horas",
  "mobile.reminder.pause.today": "Hoje",
  "mobile.reminder.pause.forever": "Até eu reativar",
  "mobile.reminder.pause.until": "Retoma às {time}",
  "mobile.reminder.pause.description":
    "Desliga todos os lembretes por um tempo; os registros continuam disponíveis manualmente",
  "mobile.reminder.quiet.title": "Horário de silêncio",
  "mobile.reminder.quiet.description":
    "Sem lembretes nesse período; bom para almoço ou noite",
  "mobile.reminder.quiet.toggle": "Ativar horário de silêncio",
  "mobile.reminder.quiet.toggleDescription":
    "Útil para almoço, reuniões ou à noite",
  "mobile.reminder.quiet.start": "Início do modo silêncio",
  "mobile.reminder.quiet.end": "Fim do modo silêncio",
  "mobile.reminder.preview": "Prévia do lembrete em tela cheia",
  "mobile.reminder.testNotification": "Enviar notificação de teste",
  "mobile.reminder.testSent": "Notificação de teste enviada",
  "mobile.reminder.desktopPreview":
    "Prévia no desktop: as notificações são enviadas pelo canal nativo do Android",

  "autoBackup.title": "Backup automático criptografado",
  "autoBackup.description": "Quando ativado, seu registro de água é criptografado e salvo todos os dias na pasta escolhida, e pode ser restaurado em um novo aparelho.",
  "autoBackup.enable": "Ativar backup automático",
  "autoBackup.disable": "Desativar backup automático",
  "autoBackup.disableConfirm": "Ao desativar, a senha de recuperação salva neste aparelho será removida. Os arquivos já existentes continuam na pasta, mas nenhum novo backup será criado. Desativar?",
  "autoBackup.folder": "Pasta de backup",
  "autoBackup.changeFolder": "Alterar",
  "autoBackup.lastBackup": "Último backup",
  "autoBackup.never": "Ainda não há backup",
  "autoBackup.backupNow": "Fazer backup agora",
  "autoBackup.restore": "Restaurar do backup",
  "autoBackup.passphrase.title": "Definir senha de recuperação",
  "autoBackup.passphrase.description": "A senha criptografa seus backups. Use pelo menos 8 caracteres; você a informará também ao restaurar.",
  "autoBackup.passphrase.placeholder": "Digite a senha de recuperação",
  "autoBackup.passphrase.confirmPlaceholder": "Digite novamente",
  "autoBackup.passphrase.mismatch": "As senhas não coincidem.",
  "autoBackup.passphrase.tooShort": "Use pelo menos 8 caracteres.",
  "autoBackup.passphrase.warning": "A senha nunca é enviada e o Shui não consegue recuperá-la. Memorize-a ou guarde-a em um gerenciador de senhas.",
  "autoBackup.passphrase.confirm": "Escolher pasta e ativar",
  "autoBackup.restore.title": "Escolher arquivo de backup",
  "autoBackup.restore.description": "Digite a senha usada neste backup e revise os registros antes de restaurar.",
  "autoBackup.restore.empty": "Esta pasta ainda não tem backups.",
  "autoBackup.restore.passphrasePlaceholder": "Digite a senha do backup",
  "autoBackup.restore.preview": "Descriptografar e visualizar",
  "autoBackup.restore.wrongPassphrase": "Senha incorreta ou arquivo de backup danificado.",
  "autoBackup.enabled": "Ativado",
  "autoBackup.folderUnavailable": "A pasta de backup não está disponível. Escolha novamente.",
  "mobile.me.data.title": "Backup local",
  "mobile.me.data.description":
    "Sem login. O backup guarda totais diários, registros detalhados e metas históricas; não inclui tema nem configurações",
  "mobile.me.export.title": "Exportar backup",
  "mobile.me.export.description":
    "Gera o JSON e compartilha pelo sistema para salvar ou enviar a você mesmo",
  "mobile.me.export.action": "Exportar",
  "mobile.me.import.title": "Importar backup",
  "mobile.me.import.description":
    "Adiciona só as datas que faltam; datas existentes são puladas e nunca sobrescritas",
  "mobile.me.import.choose": "Escolher arquivo",
  "mobile.me.import.importing": "Importando...",
  "mobile.me.import.confirm": "Confirmar importação",
  "mobile.me.import.count": "{days} dias / {entries} registros",
  "mobile.me.privacy.title": "Privacidade e estatísticas",
  "mobile.me.privacy.description":
    "Apenas uso de recursos e falhas; os dados de bebida são enviados só como volume e faixa de progresso, e você pode desativar",
  "mobile.me.analytics.title": "Estatísticas anônimas de uso",
  "mobile.me.analytics.on":
    "Ativado: envia só uso anônimo de recursos e falhas; desative quando quiser",
  "mobile.me.analytics.off":
    "Desativado: nada é enviado; ao ativar, envia só uso anônimo de recursos e falhas",
  "mobile.me.privacy.policyTitle": "Política de privacidade",
  "mobile.me.privacy.policyDescription":
    "Veja o que é coletado, quais terceiros participam e como excluir",
  "mobile.me.privacy.policyAction": "Ver",
  "mobile.me.about.title": "Sobre",
  "mobile.settings.back": "Voltar",
  "account.notSignedIn": "Não conectado",
  "mobile.me.entry.account": "Conta e sincronização",
  "mobile.me.entry.backup": "Backup local",
  "mobile.me.entry.appearance": "Aparência e idioma",
  "mobile.me.entry.privacy": "Privacidade e estatísticas",
  "mobile.me.entry.about": "Sobre e atualizações",
  "mobile.me.entry.feedback": "Feedback",
  "mobile.me.state.on": "Ativado",
  "mobile.me.state.off": "Desativado",
  "mobile.me.about.description":
    "Um pequeno app que ajuda você a criar o hábito de se hidratar bem. Com base na sua meta, lembra de beber nos horários certos e registra cada conquista.",
  "mobile.me.about.version": "Versão atual",
  "mobile.me.about.updateTitle": "Verificar atualizações",
  "mobile.me.about.updateDescription":
    "Abra a loja de apps para ver a versão mais recente",
  "mobile.me.about.updateAvailable": "Versão {version} disponível para instalar",
  "mobile.me.about.upToDate": "Você já está na versão mais recente",
  "mobile.me.about.updateNow": "Atualizar agora",
  "mobile.me.about.checkNow": "Verificar atualizações",
  "mobile.me.about.store": "Abrir loja",
  "mobile.me.contact.title": "Feedback e contato",
  "mobile.me.contact.description":
    "Encontrou problemas ou tem sugestões? Fale com a gente",
  "mobile.me.contact.wechat": "WeChat",
  "mobile.me.contact.email": "E-mail",
  "mobile.me.contact.writeMail": "Escrever e-mail",
  "mobile.me.contact.mailSubject": "Feedback sobre o Shui",
  "mobile.me.contact.mailBody":
    "Descreva o problema ou a ideia:\n\n\n---\nShui {version}\nPlataforma: Android",
  "mobile.me.copySuccess": "{label} copiado",
  "mobile.me.copyFailed": "Falha ao copiar. Mantenha pressionado para copiar manualmente.",
  "mobile.me.desktopPreview":
    "Prévia no desktop: os links abrem no ambiente nativo",

  "mobile.config.saveFailed":
    "Não foi possível salvar as configurações. Tente de novo.",

  "mobile.guide.background.check": "Verifique se \"{label}\" está ativado",
  "mobile.guide.background.footnote":
    "Os caminhos podem variar conforme a versão do sistema. Com os dois ativados, volte para o app.",
  "mobile.guide.background.openSettings": "Abrir configurações",
  "mobile.guide.background.openFailed":
    "Não foi possível abrir a página de configurações. Ative manualmente pelo caminho acima.",

  "mobile.onboarding.stepProgress": "Etapa {index} de {total}",
  "mobile.onboarding.skip": "Pular introdução",
  "mobile.onboarding.hint": "Toque aqui para mudar",
  "mobile.onboarding.next": "Certo, próximo",
  "mobile.onboarding.finish": "Concluir configuração",
  "mobile.onboarding.completedToast":
    "Configuração concluída. Você pode mudar quando quiser na aba Lembretes.",
  "mobile.onboarding.step.goal.title": "Primeiro, a meta diária",
  "mobile.onboarding.step.goal.body":
    "Toque em um valor para definir quanto beber por dia; o padrão é 1000 ml.",
  "mobile.onboarding.step.gap.title": "Depois, o intervalo dos lembretes",
  "mobile.onboarding.step.gap.body":
    "Toque em um intervalo para confirmar; 20–30 minutos é o ideal, mais frequente enjoa.",
  "mobile.onboarding.step.weekdays.title": "Em quais dias lembrar",
  "mobile.onboarding.step.weekdays.body":
    "Toque nos dias que quer lembretes — pode escolher vários. Segunda a sexta vem ativo por padrão; toque em \"Próximo\" ao terminar.",
  "mobile.onboarding.step.timeStart.title": "Escolha o horário de início",
  "mobile.onboarding.step.timeStart.body":
    "Toque no horário de início para escolher quando os lembretes começam; o padrão é 09:00.",
  "mobile.onboarding.step.timeEnd.title": "Escolha o horário de fim",
  "mobile.onboarding.step.timeEnd.body":
    "Depois escolha o horário de fim; o padrão é 18:00, para não incomodar depois do expediente.",

  "mobile.nudge.aria": "Permissão de notificação desativada",
  "mobile.nudge.title": "Seus lembretes não estão chegando",
  "mobile.nudge.body.requestable":
    "A permissão de notificação está desativada. Sem ela, os lembretes não chegam na tela de bloqueio nem fora do app",
  "mobile.nudge.body.blocked":
    "A permissão de notificação foi bloqueada pelo sistema. Permita que o Shui envie notificações nas configurações",
  "mobile.nudge.later": "Depois",
  "mobile.nudge.allow": "Ativar",

  "mobile.widgetGuide.aria": "Widget da tela inicial não adicionado",
  "mobile.widgetGuide.title": "Adicione o widget à tela inicial",
  "mobile.widgetGuide.body":
    "Veja o progresso e registre um copo sem abrir o app",
  "mobile.widgetGuide.steps": "Toque e segure a tela inicial → Widgets → Shui",
  "mobile.widgetGuide.dismiss": "Entendi",

  "mobile.exactAlarm.aria": "Alarmes precisos desativados",
  "mobile.exactAlarm.title": "Os lembretes podem se atrasar",
  "mobile.exactAlarm.body":
    "O sistema não liberou “Alarmes e lembretes”, e os lembretes podem atrasar 15 minutos ou mais. Ative para manter o intervalo configurado.",
  "mobile.exactAlarm.open": "Ativar",
  "mobile.exactAlarm.granted":
    "Alarmes precisos ativados — horários dos lembretes recalibrados",
  "mobile.exactAlarm.openFailed":
    "Não foi possível abrir as configurações. Libere o Shui em Apps → Acesso especial → Alarmes e lembretes.",




  "desktop.onboarding.stepProgress": "Etapa {index} de {total}",
  "desktop.onboarding.skip": "Pular introdução",
  "desktop.onboarding.next": "Próximo",
  "desktop.onboarding.finish": "Concluir configuração",
  "desktop.onboarding.completedToast":
    "Configuração concluída. Você pode mudar quando quiser na página Lembretes.",
  "desktop.onboarding.goal.title": "Primeiro, a meta diária",
  "desktop.onboarding.goal.body":
    "Escolha uma meta diária à direita. O padrão é 1500 ml, e você pode ajustar quando quiser.",
  "desktop.onboarding.gap.title": "Depois, o intervalo dos lembretes",
  "desktop.onboarding.gap.body":
    "Escolha de quanto em quanto tempo lembrar. 20–30 minutos é o ideal; muito frequente interrompe o trabalho.",
  "desktop.onboarding.weekdays.title": "Em quais dias lembrar",
  "desktop.onboarding.weekdays.body":
    "Ative os dias da semana com lembretes — pode escolher vários. Por padrão, todos os dias ficam ativos.",
  "desktop.onboarding.time.title": "Defina o período de lembretes",
  "desktop.onboarding.time.body":
    "Escolha o horário de início e de fim. O padrão é 09:00 às 18:00; fora desse período, fica em silêncio.",

  "streak.pill": "Sequência de {days} dias na meta",
  "streak.milestone":
    "{days} dias seguidos na meta. Continue assim!",
  "streak.badge": "{days} dias",
  "streak.panel.title": "Sequência",
  "streak.panel.description":
    "Bata a meta do dia para somar mais um dia na sequência.",
  "streak.panel.unitDay": "dias",
  "streak.panel.best": "Recorde: {days} dias",
  "streak.panel.milestones": "Marcos",
  "streak.panel.milestoneDays": "{days} dias",
  "streak.panel.reached": "Alcançado",
  "streak.panel.locked": "Ainda não",
  "streak.panel.next": "Próximo marco: {days} dias",
  "streak.panel.remaining": "Faltam {days} dias",
  "streak.panel.allDone": "Todos os marcos desbloqueados",
  "streak.panel.todayDone": "Meta batida hoje — sequência em dia.",
  "streak.panel.todayPending":
    "Meta de hoje ainda não bateu — beba o que falta para continuar a sequência.",

  "settings.reminder.title": "Lembretes",
  "settings.reminder.goal.title": "Meta diária",
  "settings.reminder.goal.description":
    "Os lembretes continuam até a meta ser atingida",
  "settings.reminder.goal.placeholder": "Escolher meta",
  "settings.reminder.goal.hint": "Recomendado 1500 ml ou mais",
  "settings.reminder.goal.option": "{amount} ml",
  "settings.reminder.gap.title": "Intervalo dos lembretes",
  "settings.reminder.gap.placeholder": "Escolher intervalo",
  "settings.reminder.gap.option": "{minutes} min",
  "settings.reminder.weekdays.title": "Repetir",
  "settings.reminder.weekdays.description":
    "Lembra nos dias da semana selecionados",
  "settings.reminder.time.title": "Período ativo",
  "settings.reminder.time.description":
    "Lembra só dentro deste intervalo",
  "settings.reminder.time.start": "Início",
  "settings.reminder.time.end": "Fim",
  "settings.reminder.time.separator": "até",
  "settings.reminder.whitelist.title": "Apps permitidos",
  "settings.reminder.whitelist.description":
    "Como lembrar enquanto esses apps estão em primeiro plano",
  "settings.reminder.whitelist.placeholder": "Escolher apps",
  "settings.reminder.whitelist.search": "Buscar apps...",
  "settings.reminder.whitelist.empty": "Nenhum app encontrado",
  "settings.reminder.whitelist.behavior.label":
    "Lembrete ao fim da contagem",
  "settings.reminder.whitelist.behavior.notify": "Somente notificação",
  "settings.reminder.whitelist.behavior.pause": "Pausar por completo",
  "settings.reminder.whitelist.behavior.notifyHint":
    "A contagem continua normalmente; no fim, uma notificação do sistema substitui a tela cheia",
  "settings.reminder.whitelist.behavior.pauseHint":
    "A contagem para enquanto esses apps estiverem em primeiro plano e reinicia ao trocar",
  "settings.reminder.whitelist.behavior.disabledHint":
    "O lembrete em tela cheia está desativado, então já usamos notificações do sistema",
  "settings.reminder.whitelist.permissionWarning":
    "As notificações não estão permitidas. Os lembretes com esses apps em primeiro plano não serão entregues.",

  "settings.statistics.title": "Estatísticas de hidratação",
  "settings.statistics.description":
    "Ver o progresso ajuda a manter o hábito de beber água.",
  "settings.statistics.refresh": "Atualizar",
  "settings.statistics.period": "{days} dias",
  "settings.statistics.export": "Exportar CSV",
  "settings.statistics.exporting": "Exportando",
  "settings.statistics.export.empty": "Ainda não há registros para exportar",
  "settings.statistics.export.success": "Registros de bebida exportados",
  "settings.statistics.export.failed": "Falha na exportação. Tente de novo.",
  "settings.statistics.loading": "Organizando seus registros...",
  "settings.statistics.error.load":
    "Não foi possível ler os registros agora. Tente de novo.",
  "settings.statistics.today": "Hoje",
  "settings.statistics.average": "Média diária",
  "settings.statistics.completedDays": "Dias na meta",
  "settings.statistics.streak": "Sequência",
  "settings.statistics.streakBest": "Maior sequência: {days} dias",
  "settings.statistics.daysUnit": "dias",
  "settings.statistics.chart.title": "Tendência de consumo",
  "settings.statistics.chart.description": "Total diário (ml)",
  "settings.statistics.chart.intake": "Consumo",
  "settings.statistics.chart.goal": "Meta atual",
  "settings.statistics.chart.tooltip": "{date}: {total} ml / meta {goal} ml",
  "settings.statistics.heatmap.title": "Mapa de calor anual de hidratação",
  "settings.statistics.heatmap.description": "Cada quadrado é um dia; quanto mais escuro, mais perto da meta",
  "settings.statistics.heatmap.less": "Menos",
  "settings.statistics.heatmap.more": "Mais",
  "settings.statistics.pro.title": "Insights anuais Pro",
  "settings.statistics.pro.summary": "Últimos {period} dias: {completed} dias na meta · melhor sequência {best} dias",
  "settings.statistics.pro.completed": "Dias na meta",
  "settings.statistics.pro.bestStreak": "Melhor sequência",
  "settings.statistics.pro.change": "Últimos 30 dias vs anteriores",
  "settings.statistics.exportPng": "Exportar imagem",
  "settings.statistics.exportPng.success": "Imagem das estatísticas salva",
  "settings.statistics.exportPng.failed": "Falha ao exportar a imagem, tente novamente mais tarde",
  "settings.statistics.exportPng.desktopOnly": "A exportação de imagem está disponível apenas no desktop",
  "settings.statistics.bucket.overnight": "Madrugada",
  "settings.statistics.bucket.morning": "Manhã",
  "settings.statistics.bucket.afternoon": "Tarde",
  "settings.statistics.bucket.evening": "Noite",
  "settings.statistics.pattern.timing.title": "Consumo por horário",
  "settings.statistics.pattern.timing.description":
    "Horário local, com base em {count} registros válidos",
  "settings.statistics.pattern.timing.empty":
    "A distribuição por horário aparece conforme novos registros chegam",
  "settings.statistics.pattern.timing.entry": "{amount} ml · {count} vezes",
  "settings.statistics.pattern.interval.title": "Intervalos entre bebidas",
  "settings.statistics.pattern.interval.description":
    "Apenas registros consecutivos no mesmo dia",
  "settings.statistics.pattern.interval.empty":
    "Registre pelo menos duas bebidas no mesmo dia para ver os intervalos",
  "settings.statistics.pattern.interval.average": "Intervalo médio",
  "settings.statistics.pattern.interval.shortest": "Mais curto",
  "settings.statistics.pattern.interval.median": "Mediana",
  "settings.statistics.pattern.interval.longest": "Mais longo",
  "settings.statistics.pattern.interval.basis":
    "Com base em {count} intervalos válidos",
  "settings.statistics.interval.lessThanMinute": "Menos de 1 min",
  "settings.statistics.interval.minutes": "{minutes} min",
  "settings.statistics.interval.hoursMinutes": "{hours} h {minutes} min",
  "settings.statistics.interval.hours": "{hours} h",
  "settings.statistics.reminder.title": "Estatísticas de pausas",
  "settings.statistics.reminder.description":
    "Apenas lembretes em tela cheia concluídos (inclui pausas imediatas da bandeja). Telas múltiplas contam como uma, arquivadas pela data de início.",
  "settings.statistics.reminder.error":
    "As estatísticas de lembretes estão indisponíveis agora",
  "settings.statistics.reminder.completed": "Lembretes concluídos",
  "settings.statistics.reminder.confirmed": "Água confirmada",
  "settings.statistics.reminder.skipped": "Ignorados / Esc",
  "settings.statistics.reminder.timedOut": "Fechado automaticamente",
  "settings.statistics.reminder.duration": "Tempo total exibido",
  "settings.statistics.reminder.count": "{count} vezes",
  "settings.statistics.reminder.durationValue": "{minutes} min {seconds} s",
  "settings.statistics.reminder.empty":
    "Nenhum lembrete concluído neste período. Os registros começam a acumular nesta versão.",
  "settings.statistics.reminder.note":
    "O tempo exibido não é o tempo real de pausa; cada lembrete conta no máximo 30 segundos. Notificações do sistema ficam de fora, e lembretes encerrados de forma anormal não contam.",
  "settings.statistics.note":
    "A análise por horário inclui só registros com horário; totais antigos e bebidas sem horário ficam de fora. Intervalos não cruzam dias, e registros no mesmo horário não geram intervalo.",
  "settings.statistics.legacy":
    "Registros antigos não guardavam a meta do dia; o atingimento é estimado pela meta atual de {goal} ml.",

  "common.close": "Fechar",

// ---- csv export ----
  "settings.statistics.csv.date": "Data",
  "settings.statistics.csv.total": "Total do dia (ml)",
  "settings.statistics.csv.goal": "Meta do dia (ml)",
  "settings.statistics.csv.reached": "Meta atingida",
  "settings.statistics.csv.amount": "Volume da bebida (ml)",
  "settings.statistics.csv.time": "Horário do registro (ISO)",
  "settings.statistics.csv.type": "Tipo de bebida",
  "settings.statistics.csv.yes": "Sim",
  "settings.statistics.csv.no": "Não",

// ---- desktop / updater / tray localizations ----
  "mobile.fullscreen.sessionEnded": "Este lembrete foi encerrado",
  "desktop.reminder.tip1":
    "Beba de 1500 a 1700 ml por dia, cerca de 7–8 copos, para se manter hidratado 💧",
  "desktop.reminder.tip2":
    "Beba pouco e com frequência, até 200 ml por vez, cuidando do coração e dos rins ❤️",
  "desktop.reminder.tip3":
    "Observe a cor da urina: amarelo claro é o ideal; escura, beba mais; incolor, talvez demais 🌟",
  "desktop.reminder.tip4":
    "Ao acordar, beba 200–300 ml de água morna para reidratar e ativar o metabolismo 🌅",
  "desktop.reminder.tip5":
    "Beba 100–150 ml uma hora antes das refeições para ajudar na digestão 🍽️",
  "desktop.reminder.tip6":
    "Uma hora antes de dormir, um pouco de água (uns 100 ml), sem exagerar 😴",
  "desktop.reminder.tip7":
    "Repõe 200–300 ml em até 15 minutos após o exercício para equilibrar os eletrólitos 💪",
  "desktop.reminder.tip8":
    "No escritório? Beba 100–150 ml por hora para manter o foco 💻",
  "desktop.reminder.tip9":
    "Água entre 35 e 40 °C é o ideal; muito quente pode fazer mal 🌡️",
  "desktop.reminder.tip10":
    "Água natural ou mineral é a melhor opção: segura e saudável ✨",
  "desktop.reminder.tip11":
    "Não troque água por bebidas: suco e bubble tea têm muito açúcar; café e chá forte desidratam 🥤",
  "desktop.reminder.tip12":
    "Pouca água durante as refeições atrapalha a digestão; espere meia hora depois de comer ⏰",
  "desktop.reminder.tip13":
    "Não espere a sede chegar — nesse ponto já é desidratação leve 💦",
  "desktop.reminder.tip14":
    "Inchaço não é por beber água demais — pode ser de menos 💭",
  "desktop.reminder.tip15":
    "No calor, beba água com um pouco de sal para repor sódio e potássio 🌞",
  "desktop.reminder.tip16":
    "Em voos, beba mais: o ar da cabine é seco, 100–150 ml por hora ✈️",
  "desktop.reminder.autoClose": "Fecha automaticamente em {seconds}s",
  "desktop.reminder.drank": "Bebido hoje: {amount} ml",
  "desktop.reminder.goal": "Meta: {amount} ml",
  "desktop.reminder.saveFailed":
    "Não foi possível salvar. Tente de novo, ou adicione na página de registros.",
  "desktop.reminder.goalToast.title": "🎉 Que ótimo! Meta de água do dia concluída",
  "desktop.reminder.goalToast.body": "Continue assim e mantenha o hábito saudável!",
  "updater.upToDate": "Você já está na versão mais recente",
  "updater.checkFailed": "Falha ao verificar atualizações",
  "updater.noUpdate": "Nenhuma atualização disponível",
  "updater.installFailed": "Falha ao instalar a atualização",
  "updater.needInstallPermission":
    "Permita instalar apps desconhecidos para poder atualizar",
  "updater.error.network":
    "Sem conexão com a internet. Verifique a rede e tente de novo.",
  "updater.error.notFound":
    "A lista de atualização não foi encontrada. Tente mais tarde ou baixe manualmente.",
  "updater.error.signature":
    "A verificação do pacote de atualização falhou; a instalação foi interrompida.",
  "updater.error.unknown":
    "O serviço de atualização está indisponível. Tente mais tarde.",
  "updater.badgeNew": "Nova versão disponível",
  "tray.preferences": "Preferências",
  "tray.restNow": "Descansar agora",
  "tray.recordDrink": "Registrar bebida",
  "tray.timerControl": "Controle do cronômetro",
  "tray.pause": "Pausar cronômetro",
  "tray.restart": "Reiniciar cronômetro",
  "tray.quit": "Sair",
  "tray.sync.connecting": "Sincronização · Conectando…",
  "tray.sync.waiting": "Sincronização · Aguardando outro dispositivo",
  "tray.sync.connected": "Sincronização · Conectado a {device}",
  "tray.sync.offline": "Sincronização · Off-line",
  "tray.sync.error": "Sincronização · Erro",
  "tray.sync.remindSelf": "Os lembretes vêm deste computador",
  "tray.sync.remindSelfNext": "Os lembretes vêm deste computador · próximo {time}",
  "tray.sync.remindDevice": "Os lembretes vêm de {device}",
  "tray.sync.remindDeviceNext": "Os lembretes vêm de {device} · próximo {time}",
  "tray.sync.fallback": "{device} está off-line · este computador lembra por enquanto",

// ---- notification localizations ----
  "mobile.notif.enabled": "Notificações permitidas",
  "mobile.notif.noMorePrompt":
    "O sistema não exibe mais o pedido de permissão. Ative as notificações nas configurações.",
  "mobile.notif.openSettingsFailed":
    "Não foi possível abrir essa página de configurações. Conclua manualmente nas configurações do sistema.",
  "mobile.notif.desktopPreview":
    "Prévia no desktop — as permissões de notificação são gerenciadas pelo sistema",
  "mobile.health.title": "Check-up de notificações",
  "mobile.health.loading": "Lendo configurações de notificação do sistema...",
  "mobile.health.androidOnly": "Disponível só dentro do app Android",
  "mobile.health.noChannel":
    "Sem canais de notificação Android neste ambiente. Abra o app no celular para ver os resultados.",
  "mobile.health.allPassed":
    "Todos os itens detectáveis passaram (os dois obrigatórios abaixo precisam da sua confirmação)",
  "mobile.health.todo":
    "{count} itens precisam de atenção, ou os lembretes podem ser bloqueados em silêncio",
  "mobile.health.on": "Ativo",
  "mobile.health.off": "Inativo",
  "mobile.health.yes": "Sim",
  "mobile.health.no": "Não",
  "mobile.health.minutes": "min",
  "mobile.health.allow": "Permitir",
  "mobile.health.goEnable": "Ativar",
  "mobile.health.goSettings": "Configurações",
  "mobile.health.goChannelSettings": "Canal",
  "mobile.health.style.channelRow":
    "Configurações do canal: ajuste banner / som / vibração no canal de lembretes",
  "mobile.health.join": "Adicionar",
  "mobile.health.joined": "Adicionado",
  "mobile.health.notJoined": "Não adicionado",
  "mobile.health.mustEnable": "OBRIGATÓRIO",
  "mobile.health.rom.pathHint": "Caminho manual em {brand}: ",
  "mobile.health.rom.genericBrand": "seu sistema",
  "mobile.health.rom.fallback":
    "Se o atalho cair em outra página, siga o caminho acima para ativar manualmente",
  "mobile.health.unknownDevice": "Aparelho desconhecido",
  "mobile.health.allowExact": "Permita que o Shui use Alarmes e lembretes",
  "mobile.health.exactEnabled": "Alarmes precisos ativados",
  "mobile.health.repaired":
    "Corrigido. Envie uma notificação de teste para conferir o banner.",
  "mobile.health.repairFailed":
    "Falha na correção. Ajuste manualmente nas configurações de notificação do sistema.",
  "mobile.health.addedWhitelist": "Adicionado à lista de exceção da bateria",
  "mobile.health.alreadyWhitelisted":
    "Já está na lista — confirme ou remova pela própria lista",
  "mobile.health.whitelistFailed":
    "Não foi possível abrir as configurações de bateria. Adicione manualmente nas configurações do sistema.",
  "mobile.health.whitelistOptional":
    "Item opcional — só deixa os lembretes mais estáveis",
  "mobile.health.copyReport": "Copiar diagnóstico",
  "mobile.health.reportCopied": "Diagnóstico copiado",
  "mobile.health.copyFailed": "Falha ao copiar — tire um print",
  "mobile.health.repair": "Corrigir notificações",
  "mobile.health.repairNote": "Restaura som, banner e vibração padrão",
  "mobile.health.openGuide": "Abrir o guia de 3 passos",
  "mobile.health.reviewGuide": "Rever o guia de 3 passos",
  "mobile.health.step.order": "Ordem de correção",
  "mobile.health.step.pending": "{count} pendentes",
  "mobile.health.step.confirm": "A confirmar",
  "mobile.health.check.permission": "Permissão de notificação",
  "mobile.health.check.permissionHint":
    "O Shui não pode enviar notificações; todos os lembretes são descartados em silêncio",
  "mobile.health.check.exact": "Alarmes precisos",
  "mobile.health.check.exactHint":
    "Desativado — lembretes programados podem atrasar 10 minutos ou mais",
  "mobile.health.native.title": "Limites em segundo plano",
  "mobile.health.native.hint": "Este sistema não tem um botão de início automático; apenas a otimização de bateria limita o segundo plano",
  "mobile.health.check.style": "Estilo da notificação",
  "mobile.health.style.hintOk": "Banner, som e vibração estão ativados",
  "mobile.health.style.banner": "Banner",
  "mobile.health.style.ringtone": "Som",
  "mobile.health.style.vibration": "Vibração",
  "mobile.health.style.lockscreenRow":
    "Tela de bloqueio: confirme nas configurações de notificação",
  "mobile.health.overdue.title": "O alarme não disparou: ",
  "mobile.health.overdue.body":
    "O alarme marcado para {time} está {seconds}s atrasado sem disparar — geralmente o app perdeu a permissão de segundo plano ou foi congelado pelo sistema. Comece por \"Autoinicializar\" e \"Segundo plano completo\" abaixo.",
  "mobile.health.details.title": "Detalhes da execução",
  "mobile.health.details.next": "Próximo: {time}",
  "mobile.health.details.recentMissed": "Lembrete perdido recente",
  "mobile.health.details.notDelivered": "{time} não entregue",
  "mobile.health.details.alarmHandle": "Alarme agendado",
  "mobile.health.details.clearedBySystem": "Removido pelo sistema",
  "mobile.health.details.deviceState": "Estado do aparelho",
  "mobile.health.details.belowFour": " (abaixo de 4, sem banner)",
  "mobile.health.report.title": "Diagnóstico do Shui",
  "mobile.health.report.time": "Horário",
  "mobile.health.report.gap": "Intervalo",
  "mobile.health.report.scheduled": "Alarme agendado",
  "mobile.health.report.lastReminder": "Último lembrete",
  "mobile.health.report.exact": "Alarme preciso",
  "mobile.health.report.permission": "Permissão de notificação",
  "mobile.health.report.importance": "Importância do canal",
  "mobile.health.report.headsUp": "Banner",
  "mobile.health.report.sound": "Som",
  "mobile.health.report.vibration": "Vibração",
  "mobile.health.report.whitelist": "Exceção de bateria",
  "mobile.health.report.dozing": "Doze profundo",
  "mobile.health.report.active": "Ativo",
  "mobile.health.report.screenOn": "Tela ligada",
  "mobile.health.report.screenOff": "Tela desligada",
  "mobile.health.report.missed": "Perdidos",
  "mobile.health.report.none": "Nenhum",
  "mobile.health.report.device": "Aparelho",
  "mobile.health.report.goal": "Notificação de meta",
  "mobile.health.report.goalNotified": "Enviada hoje",
  "mobile.health.report.goalNotSent": "Não enviada hoje",
  "mobile.health.report.goalResult": "Última tentativa",
  "mobile.health.goalTest": "Enviar notificação de meta de teste",
  "mobile.health.goalTestHint":
    "Se a notificação de meta de hoje não chegou, envie uma pelo mesmo canal",
  "mobile.health.goalTestSent": "Notificação de meta de teste enviada",
  "mobile.health.goalTestFailed":
    "O sistema bloqueou a notificação — verifique a permissão e o canal",
  "mobile.health.report.on": "Ativo",
  "mobile.health.report.off": "Inativo",
  "mobile.health.report.channel": "Canal",
  "mobile.health.report.readAt": "Última leitura",
  "mobile.guide.step.permission": "Permitir notificações",
  "mobile.guide.step.switches": "Ativar opções",
  "mobile.guide.step.background": "Segundo plano",
  "mobile.guide.stepAria": "Passo {current} de {total}",
  "mobile.guide.title": "Faça os lembretes aparecerem de verdade",
  "mobile.guide.stepsBadge": "{count} passos",
  "mobile.guide.subtitle": "Configuração única, vale para sempre · cerca de 1 minuto",
  "mobile.guide.later": "Configurar depois",
  "mobile.guide.doneToast":
    "Tudo pronto — banner, som e vibração vão funcionar quando o lembrete disparar",
  "mobile.guide.allow": "Permitir notificações",
  "mobile.guide.goEnable": "Abrir configurações",
  "mobile.guide.next": "Próximo",
  "mobile.guide.prev": "Voltar",
  "mobile.guide.openedNext": "Pronto, próximo",
  "mobile.guide.goNotificationSettings": "Abrir configurações de notificação",
  "mobile.guide.finish": "Concluir configuração",
  "mobile.guide.diagram.permissionAria":
    "Ilustração do diálogo de permissão: toque em Permitir à direita quando ele aparecer",
  "mobile.guide.diagram.allowTitle": "Permitir notificações?",
  "mobile.guide.diagram.allowBody": "O \"Shui\" quer enviar notificações para você",
  "mobile.guide.diagram.deny": "Não permitir",
  "mobile.guide.diagram.allow": "Permitir",
  "mobile.guide.diagram.switchesAria":
    "Ilustração das configurações de notificação: banner, tela de bloqueio, som e vibração ativados neste exemplo",
  "mobile.guide.diagram.manageTitle": "Gerenciamento de notificações",
  "mobile.guide.diagram.banner": "Banner",
  "mobile.guide.diagram.lockscreen": "Tela de bloqueio",
  "mobile.guide.diagram.ringtone": "Som",
  "mobile.guide.diagram.vibration": "Vibração",
  "mobile.guide.step0.title": "Permitir notificações",
  "mobile.guide.step0.bodyStart":
    "O sistema precisa permitir que o Shui envie notificações, senão todo lembrete é descartado —",
  "mobile.guide.step0.bodyEmphasis": "mesmo que o app mostre \"Ativado\"",
  "mobile.guide.step0.bodyEnd": ".",
  "mobile.guide.step0.caption":
    "Ilustração · toque em Permitir quando o diálogo aparecer",
  "mobile.guide.step1.title": "Ative 4 opções",
  "mobile.guide.step1.bodyStart":
    "Aparelhos chineses (OPPO / Xiaomi / vivo / Huawei etc.) costumam vir com tudo desligado. Sem isso, o lembrete só fica parado na central —",
  "mobile.guide.step1.bodyEmphasis": "sem banner, sem som, sem vibração",
  "mobile.guide.step1.bodyEnd": ".",
  "mobile.guide.step1.caption":
    "Ilustração · ative banner, tela de bloqueio, som e vibração um a um",
  "mobile.guide.step1.silentHint":
    "Aproveite e confirme se \"Notificação silenciosa / Tratar como pouco importante\" está desligado.",
  "mobile.guide.step2.title": "Garanta lembretes pontuais em segundo plano",
  "mobile.guide.step2.bodyStart":
    "Ative os dois: só a autoinicialização ainda deixa o app congelado com a tela bloqueada.",
  "mobile.guide.step2.bodyEmphasis":
    "Com os dois desligados, praticamente nenhum lembrete chega",
  "mobile.guide.step2.bodyEnd": ".",
  "mobile.guide.step2.exactTitle": "Alarmes precisos",
  "mobile.guide.step2.exactHint":
    "Permita \"Alarmes e lembretes\" para os horários saírem certos, senão pode atrasar 10 minutos ou mais",
  "mobile.guide.step2.battery":
    "Aproveite para deixar a bateria como \"Sem restrições\" e desligar {label}",
  "mobile.guide.step2.lockHint":
    "Depois, mantenha pressionado o Shui em Apps recentes e escolha \"Bloquear\" (a maioria dos aparelhos chineses suporta) para evitar limpeza com um toque.",

  "mobile.fullscreen.timeToDrink": "Hora de beber água",
  "mobile.fullscreen.closeIn": "Fecha em {seconds}s",
  "mobile.fullscreen.heading": "Já bebeu?",
  "mobile.fullscreen.drank": "{amount} ml hoje",
  "mobile.fullscreen.goal": "Meta {amount} ml",
  "mobile.fullscreen.skip": "Pular",
  "mobile.fullscreen.saveFailed":
    "Não foi possível salvar. Tente de novo, ou registre na aba Hoje.",
  "mobile.fullscreen.notificationHint":
    "Com o app fechado, o lembrete chega como notificação do sistema — e dá para registrar um copo direto por ela.",
  "mobile.fullscreen.tip1":
    "Beba de 1500 a 1700 ml por dia, cerca de 7–8 copos, para se manter hidratado 💧",
  "mobile.fullscreen.tip2":
    "Pouco de cada vez, até 200 ml — melhor para o coração e os rins ❤️",
  "mobile.fullscreen.tip3":
    "Observe a cor da urina: amarelo claro é o ideal; escura, beba mais 🌟",
  "mobile.fullscreen.tip4":
    "No escritório? Beba 100–150 ml por hora para manter o foco 💻",
  "mobile.fullscreen.tip5":
    "Não espere a sede chegar — nesse ponto já é desidratação leve 💦",
  "mobile.fullscreen.tip6":
    "Água entre 35 e 40 °C é o ideal; muito quente pode fazer mal 🌡️",
  "mobile.fullscreen.tip7":
    "Água natural ou mineral é a melhor opção: segura e saudável ✨",

  "mobile.missed.title": "O lembrete das {time} não chegou",
  "mobile.missed.cleared": "O sistema removeu o alarme agendado",
  "mobile.missed.notShown": "O alarme foi agendado, mas a notificação não apareceu",
  "mobile.missed.checkTwo": "Verifique se estes dois itens estão ativados",
  "mobile.missed.tipSwipe":
    "Além disso: saia com Voltar ou Home; não arraste o app fora dos recentes.",
  "mobile.missed.tipExact":
    "Além disso: confirme se os alarmes precisos estão permitidos.",
  "mobile.missed.viewSteps": "Ver os passos de configuração",
  "mobile.missed.gotIt": "Entendi",

  /**
   * 星期缩写。葡语两字母缩写会撞车：quarta/quinta 都是 Qu，segunda/sexta 都是 Se，
   * 所以用巴西日历标准的三字母缩写（Dom Seg Ter Qua Qui Sex Sáb），唯一且通用。
   */
  "feedback.title": "Feedback",
  "feedback.back": "Voltar",
  "feedback.hero.title": "Conte o que você pensa",
  "feedback.hero.subtitle": "Seu feedback abre no seu próprio app de e-mail. Nada é enviado automaticamente — você decide se envia.",
  "feedback.category.label": "Categoria",
  "feedback.category.general": "Geral",
  "feedback.category.bug": "Relatar erro",
  "feedback.category.feature": "Sugestão de recurso",
  "feedback.category.translation": "Problema de tradução",
  "feedback.category.content": "Problema de conteúdo",
  "feedback.category.other": "Outro",
  "feedback.content.label": "Seu feedback",
  "feedback.content.hint": "Quanto mais detalhes, mais fácil ajudar",
  "feedback.content.placeholder": "ex.: o horário definido na tela de lembrete não é salvo…",
  "feedback.reply.label": "E-mail de resposta (opcional)",
  "feedback.reply.hint": "Só é incluído se você preencher",
  "feedback.reply.placeholder": "you@example.com",
  "feedback.reply.invalid": "Digite um e-mail válido",
  "feedback.privacy": "O e-mail contém apenas o que você escreveu, a categoria, seu idioma, a versão do app e informações do sistema — sem identificadores de dispositivo, localização ou dados de conta.",
  "feedback.submit": "Continuar no app de e-mail",
  "feedback.submitting": "Abrindo o app de e-mail…",
  "feedback.copyEmail": "Copiar endereço de e-mail",
  "feedback.emailCopied": "Endereço de e-mail copiado",
  "feedback.copyFailed": "Não foi possível copiar — tente novamente",
  "feedback.mailOpened": "Rascunho pronto — toque em Enviar no seu app de e-mail",
  "feedback.mailUnavailable": "Nenhum app de e-mail encontrado",
  "feedback.mailFallbackHint": "Copie o endereço e envie por qualquer app de e-mail.",

  "weekday.short.0": "Dom",
  "weekday.short.1": "Seg",
  "weekday.short.2": "Ter",
  "weekday.short.3": "Qua",
  "weekday.short.4": "Qui",
  "weekday.short.5": "Sex",
  "weekday.short.6": "Sáb",
  "weekday.long.0": "Domingo",
  "weekday.long.1": "Segunda",
  "weekday.long.2": "Terça",
  "weekday.long.3": "Quarta",
  "weekday.long.4": "Quinta",
  "weekday.long.5": "Sexta",
  "weekday.long.6": "Sábado",
  "sync.title": "Sincronização entre dispositivos",
  "sync.takeover": "Lembrar neste celular (2 horas)",
  "sync.description": "Registre um copo no computador e veja no celular. Sem conta.",
  "sync.descriptionUnavailable": "Sincronização na nuvem não configurada. Os registros locais funcionam.",
  "sync.create": "Criar sincronização",
  "sync.join": "Entrar",
  "sync.codePlaceholder": "Digite o código de 8 caracteres",
  "sync.codeLabel": "Código de emparelhamento",
  "sync.refreshCode": "Atualizar código",
  "sync.unbind": "Desvincular",
  "sync.waitingHint": "Aguardando o outro dispositivo…",
  "sync.state.waiting": "Aguardando",
  "sync.state.offline": "Offline",
  "sync.state.error": "Erro",
  "sync.connected": "Conectado a {device}",
  "sync.nextReminder": "Próximo lembrete {time}",
  "sync.desktopDownload": "Sincronizar no computador? Baixar Pro para desktop",
  "sync.error.invalidCode": "Código incorreto. Verifique e tente novamente.",
  "sync.error.roomNotFound": "Este código de pareamento expirou. Peça ao outro dispositivo para gerar um novo código e tente de novo.",
  "sync.error.roomFull": "Já existe um dispositivo deste tipo vinculado",
  "sync.error.notConfigured": "A sincronização ainda não foi configurada",
  "sync.error.generic": "Sincronização indisponível. Os registros locais funcionam.",
  "sync.error.removedByPeer": "Este dispositivo foi removido da sincronização. Digite o código novamente para reconectar.",
  "sync.error.rulesOutdated": "Sincronização indisponível: as regras na nuvem estão desatualizadas",
  "sync.error.authUnavailable": "Sincronização indisponível: o login anônimo está desativado",
  "crossDevice.todayTotal": "Total de hoje",
  "crossDevice.dedupeHint": "Os dois dispositivos registraram água hoje? O Pro une tudo em um só progresso, contando cada copo uma vez.",
  "crossDevice.dedupeHintCta": "Saiba mais sobre deduplicação",
  "crossDevice.connected": "Conectado",
  "crossDevice.freeNote": "A versão gratuita sincroniza o consumo de hoje; mesclar histórico, ajustes e assumir lembretes são Pro.",
  "crossDevice.installMobile": "Instalar no celular",
  "crossDevice.installDesktop": "Instalar no computador",
  "crossDevice.confirmUnbind": "Confirmar desvinculação",
  "crossDevice.desktop": "Computador",
  "crossDevice.mobile": "Celular",
  "crossDevice.thisDevice": "Este dispositivo",
  "crossDevice.remove": "Remover",
  "crossDevice.confirmRemove": "Confirmar remoção",
  "settings.nav.sync": "Sincronização",
  "settings.nav.pro": "Conta e Pro",
  "pro.migrate.title": "Shui Pro é um app separado",
  "pro.migrate.desc": "Instale pelo Google Play. Celular e computador compartilham os mesmos dados, compra única.",
  "pro.migrate.export": "Exportar meus dados primeiro",
  "pro.migrate.exported": "Backup salvo. Importe no Shui Pro depois de instalar.",
  "pro.migrate.keepBoth": "As duas versões ficam instaladas lado a lado, nada é sobrescrito. Importe o backup no Shui Pro.",
  "pro.account.recheck": "Verificar novamente",
  "pro.account.switch": "Usar outra conta",
  "pro.account.noPurchase": "Nenhuma compra do Pro encontrada",
  "pro.account.desktopHint": "O Pro só pode ser comprado no Google Play pelo celular. Depois, entre aqui com a mesma conta do Google e ele é desbloqueado automaticamente.",
  "pro.title": "Shui Pro",
  "pro.status.locked": "Pro bloqueado · compra única",
  "pro.status.unlock": "Desbloquear agora",
  "pro.status.unlocked": "Pro desbloqueado · compra única",

  "pro.back": "Voltar",
  "pro.intro.open": "Ver a diferença entre Grátis e Pro",
  "pro.tagline": "Compra única, uso permanente",
  "pro.subtitle": "Desbloqueie estatísticas anuais, mapa de calor, exportação de dados e widget de desktop. Um único pagamento, sem assinatura.",
  "pro.feature.sync.title": "Um copo, um total só",
  "pro.feature.sync.desc": "O que você registra no celular e no computador vira um dia completo, sem contar duas vezes.",
  "pro.feature.devices.title": "O aviso toca uma vez",
  "pro.feature.devices.desc": "O computador avisa na mesa e o celular assume quando você sai. Sem aviso duplicado e sem esquecer.",
  "pro.feature.reminder.title": "Sem conta, só um código",
  "pro.feature.reminder.desc": "Basta um código de pareamento de 8 caracteres: sem número de telefone e sem cadastro. Para trocar de aparelho, remova o antigo.",
  "pro.compare.title": "Grátis x Pro",
  "pro.compare.note": "O registro diário, os lembretes, as estatísticas básicas e os widgets de desktop continuam grátis. O Pro adiciona sincronização entre dispositivos, mapa de calor e exportação.",
  "pro.compare.keepLocal": "Tema, idioma e ajustes exclusivos do desktop nunca são sincronizados, então os hábitos de cada lado não são sobrescritos.",
  "pro.compare.free": "Grátis",
  "pro.compare.pro": "Pro",
  "pro.compare.row.record.label": "Onde ficam os dados",
  "pro.compare.row.record.free": "Só neste aparelho",
  "pro.compare.row.record.pro": "Um histórico só para celular e computador",
  "pro.compare.row.dedupe.label": "O mesmo copo",
  "pro.compare.row.dedupe.free": "Cada aparelho conta e pode duplicar",
  "pro.compare.row.dedupe.pro": "Remove duplicados, conta uma vez",
  "pro.compare.row.progress.label": "Progresso de hoje e estatísticas",
  "pro.compare.row.progress.free": "Só este aparelho",
  "pro.compare.row.progress.pro": "Os dois aparelhos somam um dia",
  "pro.compare.row.ring.label": "Qual aparelho avisa",
  "pro.compare.row.ring.free": "Só este",
  "pro.compare.row.ring.pro": "O que estiver à sua frente",
  "pro.compare.row.time.label": "Próximo lembrete",
  "pro.compare.row.time.free": "Cada um decide",
  "pro.compare.row.time.pro": "Um cuida, o outro só mostra",
  "pro.compare.row.takeover.label": "Lembrar no celular por um tempo",
  "pro.compare.row.takeover.free": "Indisponível",
  "pro.compare.row.takeover.pro": "Um toque e o celular assume por 2 horas",
  "pro.compare.row.settings.label": "Ajustes de lembrete (intervalo, meta, horário, quantidades rápidas, som)",
  "pro.compare.row.settings.free": "Cada um com o seu",
  "pro.compare.row.settings.pro": "Muda uma vez e vale nos dois",
  "pro.compare.row.offline.label": "Registrar sem internet",
  "pro.compare.row.offline.free": "Salva no aparelho",
  "pro.compare.row.offline.pro": "Salva e sincroniza quando a conexão volta",
  "pro.compare.row.history.label": "Histórico antes do pareamento",
  "pro.compare.row.history.free": "Fica neste aparelho",
  "pro.compare.row.history.pro": "Entra depois de parear, sem digitar de novo",
  "pro.availability": "O Pro é uma compra única no Google Play. Restaure com a mesma conta Google. O app para desktop é gratuito e desbloqueia com essa mesma conta.",
  "pro.cta": "Ver Shui no Google Play",
  "pro.freeNote": "A versão gratuita continua completa: registro local, lembretes e estatísticas básicas.",
  "pro.account.unlocked": "Pro desbloqueado",
  "pro.account.locked":
    "Entre e compre o Pro com uma conta do Google no celular; este app é desbloqueado automaticamente.",
  "pro.locked.title": "Desbloquear com Pro",
  "pro.locked.description": "O mapa de calor anual e a exportação de dados fazem parte da compra única Pro.",
  "pro.upgrade": "Conhecer o Pro",
  "pro.purchase.title": "Shui Pro vitalício",
  "pro.purchase.description": "Compre uma vez e desbloqueie todos os recursos Pro. Sem assinatura.",
  "pro.purchase.owned": "Pro desbloqueado. Obrigado!",
  "pro.purchase.buy": "Desbloquear Pro",
  "pro.purchase.buyWithPrice": "Desbloquear Pro · {price}",
  "pro.purchase.restore": "Restaurar compra",
  "pro.purchase.restore.empty": "Nenhuma compra encontrada para restaurar",
  "pro.purchase.unavailable": "Compras não estão disponíveis neste canal",
  "pro.purchase.pending": "Pagamento em processamento; o Pro será desbloqueado automaticamente",
  "pro.purchase.success": "Pro desbloqueado",
  "pro.purchase.failed": "A compra não foi concluída, tente novamente mais tarde",
  "pro.purchase.note": "As compras são vinculadas à sua conta Google. Use \"Restaurar compra\" após reinstalar ou trocar de aparelho.",
  "settings.section.appearance": "Aparência",
  "settings.section.behavior": "Comportamento",
  "settings.section.privacy": "Privacidade",
  "settings.section.plan": "Plano de lembretes",
  "settings.section.channel": "Canal de lembretes",
  "mobile.today.next.byPhone": "Lembrete no celular · por volta de {time}",
  "mobile.today.next.byPhoneNoTime": "Lembrete no celular",
  "mobile.today.next.byDesktop": "Lembrete no computador · por volta de {time}",
  "mobile.today.next.byDesktopNoTime": "Lembrete no computador",
  "goal.celebrate.title": "Meta diária alcançada",
  "goal.celebrate.subtitle": "Você bebeu {total} ml hoje",
  "goal.celebrate.streak": "Sequência de {days} dias",
  "goal.celebrate.next": "Amanhã é o dia {days}",
  "goal.celebrate.dismiss": "Toque em qualquer lugar para fechar",
  "streak.milestone.title": "Sequência de {days} dias",
  "streak.milestone.desc": "Você desbloqueou um marco",
  "streak.milestone.view": "Ver",
  "streak.panel.bestTop": "Melhor sequência: {days} dias e subindo",
  "streak.panel.makeupUsed": "{count} cartão(ões) de recuperação usados neste mês",
  "streak.makeup.title": "Sua sequência de {days} dias quase quebrou",
  "streak.makeup.titleZero": "Ontem faltou pouco — recupere",
  "streak.makeup.desc": "{date}: {total} de {goal} ml",
  "streak.makeup.descEmpty": "{date}: sem registro, meta {goal} ml",
  "streak.makeup.result": "A sequência passa a {days} dias",
  "streak.makeup.quota": "Restam {count} cartão(ões) neste mês",
  "streak.makeup.action": "Recuperar",
  "streak.makeup.toast": "Recuperado — sequência de {days} dias",
  "streak.makeup.failed": "Não foi possível recuperar. Tente mais tarde",
  "streak.makeup.failedWindow": "Só os últimos 3 dias podem ser recuperados",
  "streak.makeup.failedNoCards": "Não há cartões sobrando neste mês",
  "streak.makeup.failedCompleted": "Esse dia já bateu a meta",
  "sync.joinLink": "Já tem um código? Entre aqui",
  "sync.cancel": "Cancelar",
  "sync.lastSynced": "Última sincronização {time}",
  "sync.rateLimit": "Muitos códigos errados. Tente em {seconds} s",
  "sync.error.timeout": "Tempo de conexão esgotado. Verifique sua rede",
  "sync.unbindTitle": "Desvincular este dispositivo?",
  "sync.unbindDesc": "Este dispositivo volta a enviar os próprios lembretes. Seus registros locais continuam.",
  "sync.unbindKeep": "Manter dados na nuvem",
  "sync.unbindKeepHint": "Se marcado, os registros e o código ficam para o outro dispositivo, então você pode parear de novo com o mesmo código. Por padrão, o código é removido.",
  "sync.unbindSoloHint": "Nenhum outro dispositivo conectado: desvincular também apaga os dados na nuvem.",
  "sync.devicesTitle": "Dispositivos conectados",
  "sync.deviceSelf": "este dispositivo",
  "sync.devicePrimary": "envia lembretes",
  "sync.deviceActive": "On-line",
  "sync.deviceLocked": "Tela bloqueada",
  "sync.devicePaused": "Lembretes pausados",
  "sync.deviceOffline": "Off-line",
  "sync.deviceDesktop": "Computador",
  "sync.deviceMobile": "Celular",
  "sync.deviceRemove": "Remover",
  "sync.deviceRemoved": "Dispositivo removido",
  "sync.removeDeviceTitle": "Remover este dispositivo?",
  "sync.removeDeviceDesc": "Depois de remover, {device} para de sincronizar imediatamente. Será preciso digitar o código novamente para reconectar. Seus registros locais continuam.",
  "sync.merge.title": "Mesclar registros",
  "sync.merge.body": "A nuvem tem {remoteEntries} registros em {remoteDays} dias e este dispositivo {localEntries} em {localDays} dias. A mesclagem remove duplicados.",
  "sync.merge.hint": "Registros excluídos também sincronizam, então os dois lados ficam iguais.",
  "sync.merge.configTitle": "Estas configurações passarão para as do outro dispositivo",
  "sync.merge.configSame": "As configurações de lembrete são iguais às do outro dispositivo",
  "sync.merge.configMore": "Mais {count}",
  "sync.merge.configApplied": "Configurações de lembrete sincronizadas do outro dispositivo",
  "sync.config.gap": "Intervalo do lembrete",
  "sync.config.gold": "Meta diária",
  "sync.config.weekdays": "Dias do lembrete",
  "sync.config.timeRange": "Horário do lembrete",
  "sync.config.quickAmounts": "Quantidades rápidas",
  "sync.config.sound": "Som",
  "sync.config.minutes": "{value} min",
  "sync.config.on": "Ativado",
  "sync.config.off": "Desativado",
  "sync.merge.confirm": "Começar a mesclar",
  "sync.merge.cancel": "Cancelar e sair",
  "sync.state.syncing": "Sincronizando",
  "sync.merge.abortedOnLeave": "Você saiu da prévia de mesclagem sem alterações",
  "mobile.config.remoteApplied": "As configurações de lembrete foram atualizadas do outro dispositivo",
  "settings.data.cloud.title": "Backup na nuvem e conta",
  "settings.data.cloud.description": "Crie uma conta para restaurar o histórico de bebidas, as estatísticas de lembretes e as configurações de lembrete em um novo dispositivo.",
  "settings.data.cloud.anonymous": "Você está usando uma identidade anônima. Crie uma conta ou entre para usar o backup na nuvem. Os registros locais funcionam sem login.",
  "settings.data.cloud.continueWithGoogle": "Continuar com Google",
  "settings.data.cloud.orEmail": "ou usar e-mail e senha",
  "settings.data.cloud.emailLinkSend": "Enviar link de acesso sem senha",
  "settings.data.cloud.emailLinkSent": "Link de acesso enviado. Verifique seu e-mail.",
  "settings.data.cloud.emailLinkEmail": "E-mail que recebeu o link",
  "settings.data.cloud.emailLinkConfirm": "Concluir login",
  "settings.data.cloud.emailLinkPending": "Link de acesso recebido. Informe o e-mail para o qual ele foi enviado.",
  "settings.data.cloud.emailLinkDone": "Login feito com e-mail.",
  "settings.data.cloud.error.google": "Falha no login com Google. Tente novamente.",
  "settings.data.cloud.error.emailLink": "O link de acesso é inválido ou expirou. Envie um novo.",
  "settings.data.cloud.email": "E-mail",
  "settings.data.cloud.password": "Senha",
  "settings.data.cloud.register": "Criar conta",
  "settings.data.cloud.signIn": "Entrar",
  "settings.data.cloud.switchToSignIn": "Já tem uma conta? Entre",
  "settings.data.cloud.switchToRegister": "Ainda não tem conta? Crie uma",
  "settings.data.cloud.working": "Processando…",
  "settings.data.cloud.signedInAs": "Conectado como {email}",
  "settings.data.cloud.autoBackup": "Backup automático",
  "settings.data.cloud.autoBackupHint": "Sincronizar na nuvem após registrar uma bebida ou alterar as configurações de lembrete.",
  "settings.data.cloud.backupNow": "Fazer backup agora",
  "settings.data.cloud.backedUp": "Backup feito na nuvem.",
  "settings.data.cloud.empty": "Ainda não há registros de bebidas, nada para copiar.",
  "settings.data.cloud.tooLarge": "Os dados são grandes demais. Use um backup de arquivo local.",
  "settings.data.cloud.lastBackup": "Último backup: {date}",
  "settings.data.cloud.never": "Ainda não há backup na nuvem",
  "settings.data.cloud.summary": "{days} dias / {entries} registros, {amount} ml no total na nuvem",
  "settings.data.cloud.summaryExtra": "Inclui {reminderDays} dias de estatísticas de lembretes e {configKeys} configurações",
  "settings.data.cloud.restore": "Restaurar da nuvem",
  "settings.data.cloud.restoreConfirm": "A restauração apenas adiciona as datas ausentes e nunca substitui registros existentes. Continuar?",
  "settings.data.cloud.restoreDone": "Restauração concluída: {days} dias adicionados.",
  "settings.data.cloud.restoreNoChange": "Todos os dados da nuvem já existem neste dispositivo.",
  "settings.data.cloud.noCloud": "Ainda não há backup na nuvem.",
  "settings.data.cloud.delete": "Excluir backup na nuvem",
  "settings.data.cloud.deleteConfirm": "Isso não pode ser desfeito. Excluir o backup na nuvem?",
  "settings.data.cloud.deleted": "Backup na nuvem excluído.",
  "settings.data.cloud.signOut": "Sair",
  "settings.data.cloud.signOutConfirm": "Você voltará a uma identidade anônima. O backup na nuvem permanece no servidor. Sair?",
  "settings.data.cloud.needAccount": "Crie uma conta ou entre primeiro.",
  "settings.data.cloud.error.generic": "Algo deu errado. Tente novamente.",
  "settings.data.cloud.error.emailInUse": "Este e-mail já está em uso. Entre em vez disso.",

  "account.signInHint": "Entre com a mesma conta em outro aparelho para desbloquear o Pro",
  "account.proLocked": "Pro bloqueado",
  "account.unavailable": "O login com Google não está disponível neste aparelho",
  "settings.data.cloud.error.invalidCredentials": "E-mail ou senha incorretos.",
  "settings.data.cloud.error.weakPassword": "A senha precisa ter pelo menos 6 caracteres.",
  "settings.data.cloud.error.invalidEmail": "Endereço de e-mail inválido.",
  "settings.data.cloud.error.network": "Rede indisponível. Tente novamente mais tarde.",
  "settings.data.cloud.error.recentLogin": "Sua sessão expirou. Entre novamente.",
} satisfies Record<MessageKey, string>;
