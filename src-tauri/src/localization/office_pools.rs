//! 打工人语气（Workday voice）的提醒文案池。
//!
//! 与标准文案池同样是四档 × 12 条，只是措辞换成同事口吻：带薪喝水、午休闭嘴、
//! 下班收尾。九种语言都有各自的 office 池（按当地职场口吻写，不是直译），
//! 标题也各有一版；`localization::reminder_copy_pool_for` 按 `ReminderTone::Office` 取。
//!
//! 与 Android `Localization.kt` 的 `ReminderCopy`（`*_OFFICE_*`）逐条一致，
//! 改文案时两端要同步。

use super::Locale;

pub const START_ZH: [&str; 12] = [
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
    "今天的水，从这一杯开始",
];

pub const HALF_ZH: [&str; 12] = [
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
    "小口喝，别等口干才想起来",
];

pub const NEAR_ZH: [&str; 12] = [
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
    "忙里偷闲，喝口水",
];

pub const ALMOST_ZH: [&str; 12] = [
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
    "坚持到今天收工，明天继续",
];

pub const START_ZHTW: [&str; 12] = [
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
    "今天的水，從這一杯開始",
];

pub const HALF_ZHTW: [&str; 12] = [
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
    "小口喝，別等口乾才想起來",
];

pub const NEAR_ZHTW: [&str; 12] = [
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
    "忙裡偷閒，喝口水",
];

pub const ALMOST_ZHTW: [&str; 12] = [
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
    "堅持到今天收工，明天繼續",
];

pub const START_EN: [&str; 12] = [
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
    "Cup's empty? That's your cue",
];

pub const HALF_EN: [&str; 12] = [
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
    "Quick sip, then back to it",
];

pub const NEAR_EN: [&str; 12] = [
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
    "Your 6 p.m. self will say thanks",
];

pub const ALMOST_EN: [&str; 12] = [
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
    "Today's water goal is almost in the bag",
];

// ── es ──

pub const START_ES: [&str; 12] = [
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
];

pub const HALF_ES: [&str; 12] = [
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
];

pub const NEAR_ES: [&str; 12] = [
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
];

pub const ALMOST_ES: [&str; 12] = [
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
];

// ── pt ──

pub const START_PT: [&str; 12] = [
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
];

pub const HALF_PT: [&str; 12] = [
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
];

pub const NEAR_PT: [&str; 12] = [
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
];

pub const ALMOST_PT: [&str; 12] = [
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
];

// ── ja ──

pub const START_JA: [&str; 12] = [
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
];

pub const HALF_JA: [&str; 12] = [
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
];

pub const NEAR_JA: [&str; 12] = [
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
];

pub const ALMOST_JA: [&str; 12] = [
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
];

// ── de ──

pub const START_DE: [&str; 12] = [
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
];

pub const HALF_DE: [&str; 12] = [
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
];

pub const NEAR_DE: [&str; 12] = [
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
];

pub const ALMOST_DE: [&str; 12] = [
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
];

// ── fr ──

pub const START_FR: [&str; 12] = [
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
];

pub const HALF_FR: [&str; 12] = [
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
];

pub const NEAR_FR: [&str; 12] = [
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
];

pub const ALMOST_FR: [&str; 12] = [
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
];

// ── ko ──

pub const START_KO: [&str; 12] = [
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
];

pub const HALF_KO: [&str; 12] = [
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
];

pub const NEAR_KO: [&str; 12] = [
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
];

pub const ALMOST_KO: [&str; 12] = [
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
];

/// 打工人语气的标题；九种语言各一版。
pub fn title(locale: Locale) -> Option<&'static str> {
    match locale {
        Locale::Zh => Some("喝水时间到"),
        Locale::ZhTw => Some("喝水時間到"),
        Locale::En => Some("Water break"),
        Locale::Es => Some("Pausa de agua"),
        Locale::Pt => Some("Pausa para a água"),
        Locale::Ja => Some("水分補給タイム"),
        Locale::De => Some("Wasserpause"),
        Locale::Fr => Some("Pause hydratation"),
        Locale::Ko => Some("수분 충전 타임"),
        _ => None,
    }
}

/// 某语言、某档位的 office 文案池；不支持的语言返回 `None`。
pub fn pool(locale: Locale, bucket: usize) -> Option<&'static [&'static str]> {
    match (locale, bucket) {
        (Locale::Zh, 0) => Some(&START_ZH),
        (Locale::Zh, 1) => Some(&HALF_ZH),
        (Locale::Zh, 2) => Some(&NEAR_ZH),
        (Locale::Zh, 3) => Some(&ALMOST_ZH),
        (Locale::ZhTw, 0) => Some(&START_ZHTW),
        (Locale::ZhTw, 1) => Some(&HALF_ZHTW),
        (Locale::ZhTw, 2) => Some(&NEAR_ZHTW),
        (Locale::ZhTw, 3) => Some(&ALMOST_ZHTW),
        (Locale::En, 0) => Some(&START_EN),
        (Locale::En, 1) => Some(&HALF_EN),
        (Locale::En, 2) => Some(&NEAR_EN),
        (Locale::En, 3) => Some(&ALMOST_EN),
        (Locale::Es, 0) => Some(&START_ES),
        (Locale::Es, 1) => Some(&HALF_ES),
        (Locale::Es, 2) => Some(&NEAR_ES),
        (Locale::Es, 3) => Some(&ALMOST_ES),
        (Locale::Pt, 0) => Some(&START_PT),
        (Locale::Pt, 1) => Some(&HALF_PT),
        (Locale::Pt, 2) => Some(&NEAR_PT),
        (Locale::Pt, 3) => Some(&ALMOST_PT),
        (Locale::Ja, 0) => Some(&START_JA),
        (Locale::Ja, 1) => Some(&HALF_JA),
        (Locale::Ja, 2) => Some(&NEAR_JA),
        (Locale::Ja, 3) => Some(&ALMOST_JA),
        (Locale::De, 0) => Some(&START_DE),
        (Locale::De, 1) => Some(&HALF_DE),
        (Locale::De, 2) => Some(&NEAR_DE),
        (Locale::De, 3) => Some(&ALMOST_DE),
        (Locale::Fr, 0) => Some(&START_FR),
        (Locale::Fr, 1) => Some(&HALF_FR),
        (Locale::Fr, 2) => Some(&NEAR_FR),
        (Locale::Fr, 3) => Some(&ALMOST_FR),
        (Locale::Ko, 0) => Some(&START_KO),
        (Locale::Ko, 1) => Some(&HALF_KO),
        (Locale::Ko, 2) => Some(&NEAR_KO),
        (Locale::Ko, 3) => Some(&ALMOST_KO),
        _ => None,
    }
}
