// Тексты страницы ученика /tg/exam на языке билета: русский или таджикский.
// Язык выбирает ученик на экране ввода имени; до выбора (загрузка, «откройте в Telegram») страница русская.
// Вопросы и варианты сюда не относятся: они приходят с сервера уже на языке попытки.
import { timesRu } from '../lib/examView';
import type { Lang } from './examLogic';

export interface ExamTexts {
  ticket: string;
  retry: string;
  backToResult: string;
  genericFail: string;
  // вход
  hintWaiting: string;
  hintRunning: (minutes: number) => string;
  nameLabel: string;
  namePlaceholder: string;
  langLabel: string;
  enter: string;
  entering: string;
  // зал ожидания
  yourVariant: string;
  waitTeacher: string;
  soon: string;
  starting: string;
  minutes: (n: number) => string;
  offline: string;
  // билет
  progress: (pos: number, total: number, answered: number) => string;
  unsavedCount: (n: number) => string;
  saving: string;
  saveFailed: string;
  saved: string;
  questionAria: (n: number) => string;
  back: string;
  next: string;
  submit: string;
  confirmTitle: (unanswered: number) => string;
  confirmHint: (answered: number, total: number, unanswered: number) => string;
  confirmYes: string;
  submitting: string;
  confirmBack: string;
  submitFailed: string;
  sessionExpired: string;
  away: (count: number) => string;
  /** Открытое правило о выходах (преподаватель включил закрытие билета) */
  awayRule: (maxCount: number, maxSec: number) => string;
  awayUsed: (count: number, maxCount: number, sec: number, maxSec: number) => string;
  copyBlocked: (count: number) => string;
  /** Вопрос сгорел при выходе из билета: на самом вопросе и после перехода к следующему (n — номер сгоревшего) */
  burnedHere: string;
  burnedMoved: (n: number) => string;
  /** Окно Telegram меньше, чем было (плавающее окно, экран пополам): заставка поверх билета и предупреждение в зале ожидания */
  winSmallTitle: string;
  winSmallText: string;
  winSmallButton: string;
  winSmallLobby: string;
  awayClosedTitle: string;
  awayClosedText: string;
  awayClosedReturn: string;
  /** Режим «без возврата к вопросам» */
  noBackRule: string;
  noBackSkip: string;
  noBackUnsaved: string;
  emptyPlace: string;
  openAria: string;
  digitAria: (n: number) => string;
  keyBackAria: string;
  keyClearAria: string;
  noBackNextFailed: string;
  questionMissing: string;
  loadQuestion: string;
  lateTitle: string;
  lateText: string;
  blockedTitle: string;
  // результат и разбор
  done: string;
  score: (score: number, max: number) => string;
  viewReview: string;
  reviewLater: string;
  reviewNotSent: string;
  reviewLoadFailed: string;
  reviewUnavailable: string;
  reviewTitle: (title: string) => string;
  noMistakes: string;
  reportButton: string;
  reportPrompt: string;
  reportPlaceholder: string;
  reportSend: string;
  reportCancel: string;
  reportSent: string;
  points: (points: number, max: number) => string;
  correct: string;
  yours: string;
  notAnswered: string;
  yourAnswer: string;
  rightShort: string;
  rightAnswer: string;
  closedTitle: string;
  closedText: string;
  // Домашка: запись до начала срока, «Начать билет», «Работа принята», «Срок закончился»
  /** Дата и время: «12 декабря в 15:00» (date — «12 декабря», time — «15:00») */
  at: (date: string, time: string) => string;
  hwTitle: string;
  hwOpens: (when: string, until: string, minutes: number) => string;
  hwRegisterHint: string;
  hwRegister: string;
  hwRegistering: string;
  hwRegisteredTitle: string;
  hwRegisteredText: string;
  hwStartHint: (minutes: number, until: string) => string;
  hwStartNote: string;
  hwStart: string;
  hwStarting: string;
  hwAcceptedTitle: string;
  hwAcceptedText: string;
  hwOverTitle: string;
  hwOverText: string;
  /** Ошибки сервера и связи по коду (ExamApiError.code); кода нет в списке — errorFallback */
  errors: Record<string, string>;
  errorFallback: string;
}

/** «1 минута», «2 минуты», «5 минут», «21 минута» */
export function minutesRu(n: number): string {
  const d = n % 10, h = n % 100;
  return `${n} ${d === 1 && h !== 11 ? 'минута' : d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? 'минуты' : 'минут'}`;
}

const ru: ExamTexts = {
  ticket: 'Билет',
  retry: 'Повторить',
  backToResult: 'Назад к результату',
  genericFail: 'Что-то пошло не так. Повторите.',
  hintWaiting: 'Время назначит преподаватель, попытка одна.',
  hintRunning: (m) => `Сессия уже идёт, осталось ${m} мин. Попытка одна.`,
  nameLabel: 'Фамилия и имя',
  namePlaceholder: 'Например, Расулов Алишер',
  langLabel: 'Язык билета',
  enter: 'Войти',
  entering: 'Входим…',
  yourVariant: 'Ваш вариант',
  waitTeacher: 'Ждите, преподаватель начнёт сессию',
  soon: 'Скоро начнём…',
  starting: 'Начинаем!',
  minutes: (n) => `Время: ${n} мин`,
  offline: 'Нет связи, пробуем снова…',
  progress: (p, t, a) => `Вопрос ${p} из ${t} · отвечено ${a}`,
  unsavedCount: (n) => `не сохранено: ${n}`,
  saving: 'сохраняем…',
  saveFailed: 'не сохранено — повторяем отправку…',
  saved: '✓ сохранено',
  questionAria: (n) => `Вопрос ${n}`,
  back: 'Назад',
  next: 'Далее',
  submit: 'Сдать',
  confirmTitle: (u) => (u > 0 ? `Не отвечено: ${u}. Сдать?` : 'Сдать билет?'),
  confirmHint: (a, t, u) => `Отвечено ${a} из ${t}.${u > 0 ? ' Вопросы без ответа получат 0 баллов.' : ''} После сдачи изменить ответы нельзя.`,
  confirmYes: 'Да, сдать',
  submitting: 'Сдаём…',
  confirmBack: 'Вернуться к билету',
  submitFailed: 'Не удалось сдать билет. Повторите.',
  sessionExpired: 'Сессия Telegram устарела: ответ не сохранён. Закройте страницу и откройте ссылку на билет заново.',
  away: (n) => `Вы уходили со страницы билета: ${timesRu(n)}. Преподаватель это видит.`,
  awayRule: (c, s) => `Не выходите из билета: каждый выход закрывает вопрос, на котором вы были, а после ${c} выходов или ${s} секунд вне страницы билет закроется сам.`,
  burnedHere: 'Этот вопрос закрыт: вы выходили из билета. Ответ остался таким, каким был, изменить его нельзя.',
  burnedMoved: (n) => `Вопрос ${n} закрыт: вы выходили из билета. Ответ на него остался таким, каким был.`,
  awayUsed: (c, mc, s, ms) => `Выходов: ${c} из ${mc} · вне страницы: ${s} из ${ms} с. Преподаватель это видит.`,
  copyBlocked: (n) => `Копировать текст билета нельзя. Попытка записана (${timesRu(n)}) — преподаватель это видит.`,
  winSmallTitle: 'Окно Telegram уменьшено',
  winSmallText: 'Разверните Telegram на весь экран — билет откроется снова. Пока окно уменьшено, идёт время вне билета.',
  winSmallButton: 'Развернуть на весь экран',
  winSmallLobby: 'Окно Telegram уменьшено. Разверните его на весь экран до начала: с уменьшенным окном билет не откроется.',
  awayClosedTitle: 'Билет закрыт: вы выходили со страницы',
  awayClosedText: 'Засчитаны ответы, которые вы успели дать.',
  awayClosedReturn: 'Если это случайность (звонок, уведомление), скажите преподавателю: он может вернуть вас в билет. Страница обновится сама.',
  noBackRule: 'Вопросы идут по порядку: вернуться к прошлому вопросу нельзя.',
  noBackSkip: 'Вы не ответили на этот вопрос. Нажмите «Далее» ещё раз, чтобы пропустить его, — вернуться будет нельзя.',
  noBackUnsaved: 'Ответ ещё не сохранён. Подождите секунду и нажмите «Далее» ещё раз.',
  emptyPlace: 'Это место в билете пустое — пропустите его.',
  openAria: 'Ответ — число, по одной цифре в клетке',
  digitAria: (n) => `Цифра ${n}`,
  keyBackAria: 'Стереть цифру',
  keyClearAria: 'Стереть всё',
  noBackNextFailed: 'Следующий вопрос не загрузился: нет связи. Нажмите «Далее» ещё раз.',
  questionMissing: 'Вопрос не загрузился: нет связи.',
  loadQuestion: 'Загрузить вопрос',
  lateTitle: 'Вход закрыт',
  lateText: 'Билет уже начался, и преподаватель закрыл вход. Обратитесь к преподавателю.',
  blockedTitle: 'Билет не открыт',
  done: 'Билет сдан',
  score: (s, m) => `Вы набрали ${s} из ${m}`,
  viewReview: 'Посмотреть разбор',
  reviewLater: 'Разбор ошибок появится, когда преподаватель его отправит.',
  reviewNotSent: 'Разбор пока не отправлен: он появится, когда преподаватель его отправит.',
  reviewLoadFailed: 'Не удалось загрузить разбор',
  reviewUnavailable: 'Разбор недоступен',
  reviewTitle: (title) => `Разбор${title ? `: ${title}` : ''}`,
  noMistakes: 'Ошибок нет',
  reportButton: 'Сообщить об ошибке в вопросе',
  reportPrompt: 'Что не так с вопросом или ключом? Сообщение получат составители вопросов.',
  reportPlaceholder: 'Например: верный ответ — B, а не C',
  reportSend: 'Отправить',
  reportCancel: 'Отмена',
  reportSent: 'Спасибо! Сообщение отправлено.',
  points: (p, m) => `Баллы: ${p} из ${m}`,
  correct: 'верный',
  yours: 'ваш',
  notAnswered: 'Вы не ответили',
  yourAnswer: 'Ваш ответ: ',
  rightShort: 'Верный: ',
  rightAnswer: 'Верный ответ: ',
  closedTitle: 'Приём ответов закрыт',
  closedText: 'Билет по этой ссылке закрыт. Спросите новую ссылку у преподавателя.',
  at: (date, time) => `${date} в ${time}`,
  hwTitle: 'Домашка',
  hwOpens: (when, until, m) => `Домашка откроется ${when}. Сдать можно до ${until}, на билет ${minutesRu(m)}.`,
  hwRegisterHint: 'Запишитесь заранее: бот напомнит, когда домашка откроется.',
  hwRegister: 'Записаться',
  hwRegistering: 'Записываем…',
  hwRegisteredTitle: 'Вы записаны',
  hwRegisteredText: 'Бот напомнит, когда домашка откроется.',
  hwStartHint: (m, until) => `На билет ${minutesRu(m)}. Начать можно до ${until}.`,
  hwStartNote: 'Время пойдёт сразу после нажатия «Начать билет». Попытка одна.',
  hwStart: 'Начать билет',
  hwStarting: 'Начинаем…',
  hwAcceptedTitle: 'Работа принята',
  hwAcceptedText: 'Ваш балл и разбор придут в бот, когда закончится срок и последний ученик сдаст билет.',
  hwOverTitle: 'Срок домашки закончился',
  hwOverText: 'Начать билет уже нельзя. Если нужно, обратитесь к преподавателю.',
  // По-русски сервер уже прислал понятный текст: показываем его (см. examErrorText)
  errors: {},
  errorFallback: 'Что-то пошло не так. Повторите.',
};

const tg: ExamTexts = {
  ticket: 'Билет',
  retry: 'Такрор кардан',
  backToResult: 'Бозгашт ба натиҷа',
  genericFail: 'Хато рух дод. Такрор кунед.',
  hintWaiting: 'Вақтро омӯзгор таъин мекунад, кӯшиш якто аст.',
  hintRunning: (m) => `Сессия аллакай оғоз шудааст, ${m} дақиқа мондааст. Кӯшиш якто аст.`,
  nameLabel: 'Насаб ва ном',
  namePlaceholder: 'Масалан, Расулов Алишер',
  langLabel: 'Забони билет',
  enter: 'Даромадан',
  entering: 'Ворид мешавем…',
  yourVariant: 'Варианти шумо',
  waitTeacher: 'Интизор шавед, омӯзгор сессияро оғоз мекунад',
  soon: 'Ба зудӣ оғоз мекунем…',
  starting: 'Оғоз мекунем!',
  minutes: (n) => `Вақт: ${n} дақиқа`,
  offline: 'Пайваст нест, боз кӯшиш мекунем…',
  progress: (p, t, a) => `Саволи ${p} аз ${t} · ҷавоб дода шуд: ${a}`,
  unsavedCount: (n) => `сабт нашуд: ${n}`,
  saving: 'сабт мекунем…',
  saveFailed: 'сабт нашуд — аз нав мефиристем…',
  saved: '✓ сабт шуд',
  questionAria: (n) => `Саволи ${n}`,
  back: 'Ба қафо',
  next: 'Ба пеш',
  submit: 'Супоридан',
  confirmTitle: (u) => (u > 0 ? `Бе ҷавоб: ${u}. Месупоред?` : 'Билетро месупоред?'),
  confirmHint: (a, t, u) => `Ҷавоб дода шуд: ${a} аз ${t}.${u > 0 ? ' Саволҳои беҷавоб 0 хол мегиранд.' : ''} Пас аз супоридан ҷавобҳоро иваз кардан мумкин нест.`,
  confirmYes: 'Ҳа, месупорам',
  submitting: 'Месупорем…',
  confirmBack: 'Бозгашт ба билет',
  submitFailed: 'Билет супорида нашуд. Такрор кунед.',
  sessionExpired: 'Сессияи Telegram кӯҳна шуд: ҷавоб сабт нашуд. Саҳифаро пӯшед ва истиноди билетро аз нав кушоед.',
  away: (n) => `Шумо аз саҳифаи билет баромадед: ${n} маротиба. Омӯзгор инро мебинад.`,
  awayRule: (c, s) => `Аз билет набароед: ҳар баромад саволеро, ки дар он будед, мепӯшад, пас аз ${c} баромад ё ${s} сония берун аз саҳифа билет худаш пӯшида мешавад.`,
  burnedHere: 'Ин савол пӯшида шуд: шумо аз билет баромадед. Ҷавоб ҳамон тавре ки буд монд, онро иваз кардан мумкин нест.',
  burnedMoved: (n) => `Саволи ${n} пӯшида шуд: шумо аз билет баромадед. Ҷавоб ба он ҳамон тавре ки буд монд.`,
  awayUsed: (c, mc, s, ms) => `Баромадҳо: ${c} аз ${mc} · берун аз саҳифа: ${s} аз ${ms} сония. Омӯзгор инро мебинад.`,
  copyBlocked: (n) => `Нусхабардории матни билет манъ аст. Кӯшиш сабт шуд (${n} маротиба) — омӯзгор инро мебинад.`,
  winSmallTitle: 'Равзанаи Telegram хурд карда шудааст',
  winSmallText: 'Telegram-ро ба тамоми экран кушоед — билет аз нав кушода мешавад. То равзана хурд аст, вақти берун аз билет ҳисоб мешавад.',
  winSmallButton: 'Ба тамоми экран кушодан',
  winSmallLobby: 'Равзанаи Telegram хурд карда шудааст. То оғоз онро ба тамоми экран кушоед: бо равзанаи хурд билет кушода намешавад.',
  awayClosedTitle: 'Билет пӯшида шуд: шумо аз саҳифа баромадед',
  awayClosedText: 'Ҷавобҳое, ки додед, ба ҳисоб гирифта шуданд.',
  awayClosedReturn: 'Агар ин тасодуф бошад (занг, огоҳинома), ба омӯзгор гӯед: ӯ метавонад шуморо ба билет баргардонад. Саҳифа худаш нав мешавад.',
  noBackRule: 'Саволҳо бо тартиб меоянд: ба саволи гузашта баргаштан мумкин нест.',
  noBackSkip: 'Шумо ба ин савол ҷавоб надодед. Барои гузаштан «Ба пеш»-ро боз пахш кунед — баргаштан мумкин нест.',
  noBackUnsaved: 'Ҷавоб ҳанӯз сабт нашудааст. Як сония интизор шавед ва «Ба пеш»-ро боз пахш кунед.',
  emptyPlace: 'Ин ҷой дар билет холӣ аст — онро гузаред.',
  openAria: 'Ҷавоб — адад, дар ҳар катак як рақам',
  digitAria: (n) => `Рақами ${n}`,
  keyBackAria: 'Рақамро пок кардан',
  keyClearAria: 'Ҳамаро пок кардан',
  noBackNextFailed: 'Саволи навбатӣ бор нашуд: пайваст нест. «Ба пеш»-ро боз пахш кунед.',
  questionMissing: 'Савол бор нашуд: пайваст нест.',
  loadQuestion: 'Боргирии савол',
  lateTitle: 'Даромад пӯшида аст',
  lateText: 'Билет аллакай оғоз шудааст ва омӯзгор даромадро пӯшидааст. Ба омӯзгор муроҷиат кунед.',
  blockedTitle: 'Билет кушода нашуд',
  done: 'Билет супорида шуд',
  score: (s, m) => `Шумо ${s} аз ${m} гирифтед`,
  viewReview: 'Дидани шарҳ',
  reviewLater: 'Шарҳи хатоҳо вақте пайдо мешавад, ки омӯзгор онро фиристад.',
  reviewNotSent: 'Шарҳ ҳанӯз фиристода нашудааст: он вақте пайдо мешавад, ки омӯзгор онро фиристад.',
  reviewLoadFailed: 'Шарҳ бор нашуд',
  reviewUnavailable: 'Шарҳ дастрас нест',
  reviewTitle: (title) => `Шарҳ${title ? `: ${title}` : ''}`,
  noMistakes: 'Хатоҳо нест',
  reportButton: 'Дар бораи хатои савол хабар диҳед',
  reportPrompt: 'Дар савол ё калид чӣ нодуруст аст? Паёмро тартибдиҳандагони саволҳо мегиранд.',
  reportPlaceholder: 'Масалан: ҷавоби дуруст B аст, на C',
  reportSend: 'Фиристодан',
  reportCancel: 'Бекор кардан',
  reportSent: 'Ташаккур! Паём фиристода шуд.',
  points: (p, m) => `Холҳо: ${p} аз ${m}`,
  correct: 'дуруст',
  yours: 'ҷавоби шумо',
  notAnswered: 'Шумо ҷавоб надодед',
  yourAnswer: 'Ҷавоби шумо: ',
  rightShort: 'Дуруст: ',
  rightAnswer: 'Ҷавоби дуруст: ',
  closedTitle: 'Қабули ҷавобҳо пӯшида шуд',
  closedText: 'Билет бо ин истинод пӯшида аст. Аз омӯзгор истиноди нав пурсед.',
  at: (date, time) => `${date}, соати ${time}`,
  hwTitle: 'Вазифаи хонагӣ',
  hwOpens: (when, until, m) => `Вазифаи хонагӣ ${when} кушода мешавад. То ${until} супоридан мумкин аст, барои билет ${m} дақиқа.`,
  hwRegisterHint: 'Пешакӣ сабти ном шавед: вақте ки вазифаи хонагӣ кушода мешавад, бот хотиррасон мекунад.',
  hwRegister: 'Сабти ном шудан',
  hwRegistering: 'Сабт мекунем…',
  hwRegisteredTitle: 'Шумо сабти ном шудед',
  hwRegisteredText: 'Вақте ки вазифаи хонагӣ кушода мешавад, бот хотиррасон мекунад.',
  hwStartHint: (m, until) => `Барои билет ${m} дақиқа. То ${until} оғоз кардан мумкин аст.`,
  hwStartNote: 'Вақт баъди пахши «Оғози билет» фавран оғоз мешавад. Кӯшиш якто аст.',
  hwStart: 'Оғози билет',
  hwStarting: 'Оғоз мекунем…',
  hwAcceptedTitle: 'Кор қабул шуд',
  hwAcceptedText: 'Хол ва шарҳи шумо ба бот вақте меоянд, ки мӯҳлат тамом шавад ва хонандаи охирин билетро супорад.',
  hwOverTitle: 'Мӯҳлати вазифаи хонагӣ гузашт',
  hwOverText: 'Билетро дигар оғоз кардан мумкин нест. Агар лозим бошад, ба омӯзгор муроҷиат кунед.',
  errors: {
    network: 'Бо сервер пайваст нест. Интернетро санҷед.',
    bad_init_data: 'Билетро аз Telegram кушоед.',
    bad_code: 'Истиноди билет нодуруст аст.',
    not_found: 'Истиноди билет ёфт нашуд: билет нест карда шудааст.',
    bad_name: 'Насаб ва номро нависед (аз 2 то 80 аломат).',
    no_tickets: 'Дар маҷмӯа билет нест.',
    start_failed: 'Билет оғоз нашуд. Боз кӯшиш кунед.',
    bad_question: 'Ин савол дар билети шумо нест.',
    bad_answer: 'Ҷавоб нодуруст навишта шудааст.',
    question_locked: 'Ба ин савол баргаштан мумкин нест.',
    question_burned: 'Ин савол пӯшида шуд: шумо аз билет баромадед.',
    other_device: 'Билет аллакай дар дастгоҳи дигар кушода шудааст. Агар телефонро иваз карда бошед, аз омӯзгор хоҳиш кунед, ки даромадро иҷозат диҳад.',
    phone_only: 'Ин билетро танҳо аз телефон гузаштан мумкин аст: онро дар Telegram-и телефон кушоед.',
    late_closed: 'Даромад пӯшида аст: билет аллакай оғоз шудааст. Ба омӯзгор муроҷиат кунед.',
    not_started: 'Билет ҳанӯз оғоз нашудааст.',
    session_not_started: 'Омӯзгор ҳанӯз билетро оғоз накардааст.',
    review_not_ready: 'Шарҳ вақте пайдо мешавад, ки омӯзгор онро фиристад.',
    bad_report: 'Хаторо нависед (аз 3 то 1000 аломат).',
    report_no_question: 'Ин саволро қайд кардан мумкин нест.',
    report_limit: 'Дар бораи ин билет паёмҳо хеле зиёд фиристода шуданд.',
    not_scheduled: 'Сабти ном дигар лозим нест: мӯҳлати вазифаи хонагӣ аллакай оғоз шудааст.',
    not_open_yet: 'Вазифаи хонагӣ ҳанӯз кушода нашудааст.',
    homework_over: 'Мӯҳлати вазифаи хонагӣ гузашт: билетро дигар оғоз кардан мумкин нест.',
    results_pending: 'Хол ва шарҳ вақте меоянд, ки мӯҳлат тамом шавад ва хонандаи охирин билетро супорад.',
  },
  errorFallback: 'Хато рух дод. Боз кӯшиш кунед.',
};

export const examTexts = (lang: Lang | null | undefined): ExamTexts => (lang === 'tg' ? tg : ru);

/**
 * Текст ошибки на языке билета. Сервер отвечает по-русски, поэтому для таджикского текст берётся по коду ошибки;
 * для русского показываем текст сервера (он точнее), а без него — общий.
 */
export function examErrorText(e: unknown, lang: Lang | null | undefined): string {
  const t = examTexts(lang);
  const x = e as { code?: unknown; message?: unknown } | null;
  const code = typeof x?.code === 'string' ? x.code : '';
  if (code && t.errors[code]) return t.errors[code];
  if (lang !== 'tg' && code && typeof x?.message === 'string' && x.message) return x.message;
  return t.errorFallback;
}

const MONTHS_TG = ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];

/**
 * Время домашки по часам телефона: «12 декабря в 15:00» («12 декабр, соати 15:00»). sameDayAs — момент того же дня:
 * тогда только «15:00» (срок в один день: «откроется 12 декабря в 15:00, сдать до 18:00»). Плохая дата — пустая строка.
 */
export function examWhen(iso: string, lang: Lang | null | undefined, sameDayAs?: string | number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (sameDayAs != null && new Date(sameDayAs).toDateString() === d.toDateString()) return time;
  // Таджикские названия месяцев есть не в каждом телефоне (Intl без локали tg): берём свои
  const date = lang === 'tg'
    ? `${d.getDate()} ${MONTHS_TG[d.getMonth()]}`
    : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return examTexts(lang).at(date, time);
}
