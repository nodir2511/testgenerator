// Чистые функции раздела «Билеты классу»: состояние запуска, сводка, строки таблицы. Без обращений к базе.
import { isPhonePlatform, OFFLINE_GAP_MS } from '../../supabase/functions/_shared/exam';
import { PHONE_SIDE_MAX } from '../exam/windowGuard';

type Finishable = { finished_at: string | null; /** Конец попытки домашки (у «В классе» не используется) */ deadline_at?: string | null };
/** Режим запуска: «В классе» (общий старт по «Начать») или «Домашка» (срок, каждый начинает сам) */
export type LinkMode = 'class' | 'homework';
/** Поля домашки у запуска; у «В классе» пусты */
export interface HomeworkLinkFields { mode?: LinkMode | null; opens_at?: string | null; starts_until?: string | null; results_sent_at?: string | null }
/** Поля запуска, от которых зависит время: «В классе» — старт и длительность задаёт преподаватель, конец общий для класса; домашка — свой конец у каждой попытки */
export interface SessionLinkTimes extends HomeworkLinkFields { session_start_at: string | null; duration_min: number; closed_at: string | null; closes_at: string }
export type LinkState = 'waiting' | 'open' | 'closed' | 'expired';
/** not_started — попытку закрыли в ожидании (до старта сессии): ученик не писал билет */
export type AttemptState = 'finished' | 'running' | 'timeout' | 'not_started';

/** Попытка закончена внутри сессии (как inSession на сервере): закрытые до старта «сдали» не считаются */
export function finishedInSession(finishedAt: string | null | undefined, sessionStartAt: string | null | undefined): boolean {
  if (!finishedAt || !sessionStartAt) return false;
  return Date.parse(finishedAt) > Date.parse(sessionStartAt);
}

/** «Начать» вернуло другую длительность (сессию уже запустили, например из другой вкладки) */
export function startedMinutesNotice(chosen: number, returned: number | null | undefined): string | null {
  return typeof returned === 'number' && returned !== chosen ? `Сессия уже запущена на ${returned} мин` : null;
}

export function buildExamUrl(bot: string | undefined, code: string): string {
  return bot ? `https://t.me/${bot}?start=exam_${code}` : '';
}

export const isHomework = (l: { mode?: string | null } | null | undefined): boolean => l?.mode === 'homework';

/**
 * waiting — преподаватель ещё не нажал «Начать»; open — сессия начата; closed/expired — приём окончен.
 * Домашка зала ожидания не знает: до конца она «идёт» (в том числе до начала срока), а после выдачи итогов — закрыта.
 */
export function linkState(l: { closed_at: string | null; closes_at: string; session_start_at: string | null } & HomeworkLinkFields, now: number): LinkState {
  if (l.closed_at) return 'closed';
  if (Date.parse(l.closes_at) <= now) return 'expired';
  if (isHomework(l)) return l.results_sent_at ? 'closed' : 'open';
  return l.session_start_at ? 'open' : 'waiting';
}

/** Этап домашки: scheduled — срок ещё не начался; open — можно начать; finishing — начать уже нельзя, начавшие дописывают; over — всё кончено */
export type HomeworkStage = 'scheduled' | 'open' | 'finishing' | 'over';
export function homeworkStage(l: { closed_at: string | null; closes_at: string; session_start_at: string | null } & HomeworkLinkFields, now: number): HomeworkStage {
  if (linkState(l, now) !== 'open') return 'over';
  if (l.opens_at && now < Date.parse(l.opens_at)) return 'scheduled';
  if (l.starts_until && now < Date.parse(l.starts_until)) return 'open';
  return 'finishing';
}

/** У домашки каждая попытка — настоящий старт ученика (записавшиеся заранее лежат в exam_invites): сдачу считаем от начала времён */
export const HOMEWORK_FROM = '1970-01-01T00:00:00.000Z';

/** Начало, от которого сдача считается «внутри сессии» (finishedInSession, разбор, Excel, «быстро»): у домашки — все попытки */
export function sessionStartFor(l: { session_start_at: string | null } & HomeworkLinkFields): string | null {
  return isHomework(l) ? HOMEWORK_FROM : l.session_start_at;
}

/** Конец сессии класса: старт + минуты, но не позже закрытия и срока ссылки; null, пока сессия не начата */
export function sessionEndOf(l: SessionLinkTimes): string | null {
  if (!l.session_start_at) return null;
  const start = Date.parse(l.session_start_at);
  if (Number.isNaN(start)) return null;
  const end = start + l.duration_min * 60_000;
  const at = (v: string | null | undefined) => {
    const t = v ? Date.parse(v) : NaN;
    return Number.isNaN(t) ? Infinity : t;
  };
  return new Date(Math.min(end, at(l.closed_at), at(l.closes_at))).toISOString();
}

/** Конец одной попытки: «В классе» — общий конец сессии; домашка — свой deadline_at, но не позже закрытия и срока ссылки */
export function attemptEndOf(a: { deadline_at?: string | null }, l: SessionLinkTimes): string | null {
  if (!isHomework(l)) return sessionEndOf(l);
  const end = a.deadline_at ? Date.parse(a.deadline_at) : NaN;
  if (Number.isNaN(end)) return null;
  const at = (v: string | null | undefined) => {
    const t = v ? Date.parse(v) : NaN;
    return Number.isNaN(t) ? Infinity : t;
  };
  return new Date(Math.min(end, at(l.closed_at), at(l.closes_at))).toISOString();
}

/** Начать можно, пока запуск ждёт старта и в зале есть хотя бы один ученик */
export function canStartSession(l: { closed_at: string | null; closes_at: string; session_start_at: string | null }, attemptsCount: number, now: number): boolean {
  return linkState(l, now) === 'waiting' && attemptsCount >= 1;
}

/** end — конец сессии (sessionEndOf); null — сессия не начата, работа ещё не «вышла». start — session_start_at запуска */
export function attemptState(a: Finishable, now: number, end: string | null, start: string | null): AttemptState {
  if (a.finished_at) return finishedInSession(a.finished_at, start) ? 'finished' : 'not_started';
  if (end === null) return 'running';
  return Date.parse(end) > now ? 'running' : 'timeout';
}

export function remainingMinutes(deadline: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(deadline) - now) / 60_000));
}

export interface AttemptCounts { finished: number; running: number; timeout: number; notStarted: number }

export function countAttempts(attempts: Finishable[], now: number, link: SessionLinkTimes): AttemptCounts {
  const c: AttemptCounts = { finished: 0, running: 0, timeout: 0, notStarted: 0 };
  const start = sessionStartFor(link);
  for (const a of attempts) {
    const s = attemptState(a, now, attemptEndOf(a, link), start);
    if (s === 'not_started') c.notStarted++; else c[s]++;
  }
  return c;
}

/** Для запуска в ожидании — «ждут: N» (все, кто пришёл) */
export function summaryText(c: AttemptCounts, state?: LinkState): string {
  const all = c.finished + c.running + c.timeout + c.notStarted;
  if (state === 'waiting') return `ждут: ${all}`;
  if (all === 0) return 'пока никто не начал';
  return `сдали ${c.finished}, идут ${c.running}`;
}

/** Ждущие и идущие запуски сверху, внутри групп — новые сверху */
export function sortLinks<T extends { closed_at: string | null; closes_at: string; created_at: string; session_start_at: string | null }>(rows: T[], now: number): T[] {
  const rank = (r: T) => {
    const s = linkState(r, now);
    return s === 'open' || s === 'waiting' ? 0 : 1;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function formatScore(score: number | null, max: number | null): string {
  return score == null || max == null ? '' : `${score} / ${max}`;
}

/** Уходы ученика со страницы билета (exam_attempts): сколько раз, сколько всего мс и с какого момента не на странице сейчас */
export interface AwayFields { away_count?: number | null; away_ms?: number | null; away_since?: string | null; away_closed_at?: string | null }

/** «1 раз», «2 раза», «5 раз», «21 раз», «22 раза» */
export function timesRu(n: number): string {
  const d = n % 10, h = n % 100;
  return `${n} ${d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? 'раза' : 'раз'}`;
}

/** Длительность словами: «48 с», «2 мин», «1 мин 20 с»; меньше секунды — «1 с» */
export function formatAwayMs(ms: number): string {
  const s = Math.max(1, Math.round(Math.max(0, ms) / 1000));
  const m = Math.floor(s / 60);
  if (m === 0) return `${s} с`;
  return s % 60 === 0 ? `${m} мин` : `${m} мин ${s % 60} с`;
}

/** «0:14», «12:05»: минуты и секунды, меньше нуля — «0:00» */
export const formatClock = (ms: number): string => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export interface AwayView {
  /** Текст столбца «Уходил»; пусто — не уходил */
  text: string;
  /** Не на странице прямо сейчас (и билет ещё идёт) */
  now: boolean;
  count: number;
}

/** Столбец «Уходил»: кто не на странице сейчас и как давно, иначе — сколько раз уходил и на сколько всего */
export function awayView(a: AwayFields, status: AttemptState, now: number): AwayView {
  const count = Math.max(0, a.away_count ?? 0);
  const since = a.away_since ? Date.parse(a.away_since) : NaN;
  if (status === 'running' && !Number.isNaN(since)) {
    return { text: `сейчас не на странице · ${formatClock(now - since)}${count > 1 ? ` · уже ${timesRu(count)}` : ''}`, now: true, count };
  }
  if (count === 0) return { text: '', now: false, count };
  // Билет закрыло правило о выходах — это главное, что нужно знать преподавателю
  return { text: `${timesRu(count)} · всего ${formatAwayMs(a.away_ms ?? 0)}${a.away_closed_at ? ' · билет закрыт за выходы' : ''}`, now: false, count };
}

/**
 * Кто ушёл со страницы с прошлого опроса таблицы: имена тех, у кого вырос счётчик уходов.
 * prev — счётчики прошлого опроса по id попытки; null — первый опрос (о старых уходах не сообщаем).
 */
export function newAwayNames(
  prev: ReadonlyMap<string, number> | null,
  attempts: Array<{ id: string; student_name: string } & AwayFields>,
): string[] {
  if (!prev) return [];
  return attempts.filter((a) => (a.away_count ?? 0) > (prev.get(a.id) ?? 0)).map((a) => a.student_name);
}

export const awayToastText = (names: string[]): string => `Уход со страницы билета: ${names.join(', ')}`;

/** Кто пытался скопировать текст билета с прошлого опроса таблицы (как newAwayNames: первый опрос только запоминает) */
export function newCopyNames(
  prev: ReadonlyMap<string, number> | null,
  attempts: Array<{ id: string; student_name: string; copy_count?: number | null }>,
): string[] {
  if (!prev) return [];
  return attempts.filter((a) => (a.copy_count ?? 0) > (prev.get(a.id) ?? 0)).map((a) => a.student_name);
}

export const copyToastText = (names: string[]): string => `Попытка скопировать текст билета: ${names.join(', ')}`;

/** Поля защиты билета в попытке: откуда открыт, попытки с другого устройства, разрывы связи */
export interface GuardFields {
  platform?: string | null; device_conflicts?: number | null;
  offline_count?: number | null; offline_ms?: number | null; last_seen_at?: string | null; away_since?: string | null;
}

/**
 * Столбец «Связь». Страница билета подаёт сигнал раз в 15 с; долгий разрыв, не объяснённый уходом со страницы, —
 * «не на связи» (нет интернета или страницу закрыли). Пока билет идёт и сигнала нет дольше порога — «нет сигнала»
 * со счётом времени; иначе — сколько раз и на сколько всего. Записанный уход показывает столбец «Уходил».
 */
export function offlineView(a: GuardFields, status: AttemptState, now: number): { text: string; now: boolean } {
  const count = Math.max(0, a.offline_count ?? 0);
  const seen = a.last_seen_at ? Date.parse(a.last_seen_at) : NaN;
  if (status === 'running' && !a.away_since && !Number.isNaN(seen) && now - seen > OFFLINE_GAP_MS) {
    return { text: `нет сигнала · ${formatClock(now - seen)}${count > 0 ? ` · уже было ${timesRu(count)}` : ''}`, now: true };
  }
  return { text: count > 0 ? `${timesRu(count)} · всего ${formatAwayMs(a.offline_ms ?? 0)}` : '', now: false };
}

/** Столбец «Устройство»: «с компьютера» (приложение Telegram не для телефона) и попытки открыть билет с другого устройства */
export function deviceView(a: GuardFields): string {
  const parts: string[] = [];
  if (a.platform && !isPhonePlatform(a.platform)) parts.push('с компьютера');
  if ((a.device_conflicts ?? 0) > 0) parts.push(`другое устройство: ${timesRu(a.device_conflicts ?? 0)}`);
  return parts.join(' · ');
}

/** Окно уже этой доли ширины экрана или ниже этой доли его высоты (в процентах) — «меньше экрана» */
export const WIN_SHARE_WIDTH_MIN = 85;
/** По высоте запас больше: без полного экрана Telegram шапка, строка состояния и кнопки телефона занимают до пятой части */
export const WIN_SHARE_HEIGHT_MIN = 65;
/** Окно «больше экрана»: телефон сообщает экран и окно в разных единицах — такому замеру не верим */
const WIN_SHARE_MAX = 110;

const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Страница билета сама заметила, что окно стало меньше, чем было (client_info.s) */
const isWinSmall = (info: unknown): boolean => !!info && typeof info === 'object' && (info as { s?: unknown }).s === 1;

/**
 * Отметка об окне Telegram по замеру с телефона ученика (exam_attempts.client_info):
 *  «окно уменьшено» — страница сама это заметила (окно стало меньше, чем было на этом телефоне), считает уходом
 *    и закрыла билет заставкой;
 *  «окно меньше экрана: ширина 70%, высота 59%» — окно заметно меньше экрана телефона: его могли уменьшить ещё до
 *    входа, когда странице было не с чем сравнивать. Это только отметка — экран телефоны сообщают по-разному.
 * Пусто — замечаний нет, замера нет или это не телефон (на планшете и компьютере окно и так меньше экрана).
 */
export function windowNote(info: unknown, platform: string | null | undefined): string {
  if (!info || typeof info !== 'object') return '';
  if (isWinSmall(info)) return 'окно уменьшено';
  if (!isPhonePlatform(platform)) return '';
  const i = info as Record<string, unknown>;
  const w = finite(i.w), h = finite(i.h);
  const short = Math.min(finite(i.sw), finite(i.sh)), long = Math.max(finite(i.sw), finite(i.sh));
  if (w < 1 || h < 1 || short < 1 || short > PHONE_SIDE_MAX) return '';
  // Экран телефон сообщает то «как держат сейчас» (Android), то всегда «стоя» (iPhone) — стороны берём по повороту
  const landscape = i.a === 90 || i.a === 270 ? true : i.a === 0 || i.a === 180 ? false : w > h;
  const pw = Math.round((100 * w) / (landscape ? long : short));
  const ph = Math.round((100 * h) / (landscape ? short : long));
  if (pw > WIN_SHARE_MAX || ph > WIN_SHARE_MAX) return '';
  const parts: string[] = [];
  if (pw < WIN_SHARE_WIDTH_MIN) parts.push(`ширина ${pw}%`);
  if (ph < WIN_SHARE_HEIGHT_MIN) parts.push(`высота ${ph}%`);
  return parts.length ? `окно меньше экрана: ${parts.join(', ')}` : '';
}

/**
 * Сколько ученик писал билет: от начала сессии (опоздавший — от своего входа) до сдачи.
 * null — не сдан, сессия не начата или попытку закрыли до начала.
 */
export function attemptDurationMs(a: { started_at?: string | null; finished_at: string | null }, sessionStartAt: string | null | undefined): number | null {
  if (!finishedInSession(a.finished_at, sessionStartAt)) return null;
  const from = Math.max(Date.parse(sessionStartAt as string), a.started_at ? Date.parse(a.started_at) : 0);
  const ms = Date.parse(a.finished_at as string) - from;
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

/** Сдавших должно быть не меньше: иначе «обычное время класса» не с чем считать */
export const FAST_MIN_FINISHED = 4;
/** «Быстро» — быстрее этой доли обычного (срединного) времени класса… */
export const FAST_TIME_SHARE = 0.5;
/** …и при балле не ниже этой доли: быстрая сдача с низким баллом — «сдал наугад», это видно и так */
export const FAST_SCORE_SHARE = 0.5;

/**
 * Кто сдал подозрительно быстро: вдвое быстрее обычного для класса при балле не ниже половины. Это повод
 * присмотреться, а не вывод. Билеты, закрытые правилом о выходах, — не сдача: в расчёт не идут.
 */
export function fastFinishIds(
  attempts: Array<{ id: string; started_at?: string | null; finished_at: string | null; score: number | null; max_score: number | null; away_closed_at?: string | null }>,
  sessionStartAt: string | null | undefined,
): Set<string> {
  const out = new Set<string>();
  const rows: Array<{ a: (typeof attempts)[number]; ms: number }> = [];
  for (const a of attempts) {
    if (a.away_closed_at) continue;
    const ms = attemptDurationMs(a, sessionStartAt);
    if (ms !== null) rows.push({ a, ms });
  }
  if (rows.length < FAST_MIN_FINISHED) return out;
  const sorted = rows.map((r) => r.ms).sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  for (const { a, ms } of rows) {
    if (a.score === null || !a.max_score || a.max_score <= 0) continue;
    if (ms < median * FAST_TIME_SHARE && a.score >= a.max_score * FAST_SCORE_SHARE) out.add(a.id);
  }
  return out;
}
export const FAST_HINT = 'Сдал вдвое быстрее обычного для класса и набрал не меньше половины баллов — стоит присмотреться';
export const WIN_RESET_HINT = 'Нажмите, если окно у ученика уже на весь экран, а билет всё ещё закрыт заставкой «Окно Telegram уменьшено»: замер начнётся заново, билет откроется в течение 15 секунд';

/** У кого с прошлого опроса таблицы выросло число попыток с другого устройства (первый опрос только запоминает) */
export function newDeviceNames(
  prev: ReadonlyMap<string, number> | null,
  attempts: Array<{ id: string; student_name: string; device_conflicts?: number | null }>,
): string[] {
  if (!prev) return [];
  return attempts.filter((a) => (a.device_conflicts ?? 0) > (prev.get(a.id) ?? 0)).map((a) => a.student_name);
}

export const deviceToastText = (names: string[]): string => `Билет пытались открыть с другого устройства: ${names.join(', ')}`;

export const PHONE_ONLY_LABEL = 'Только с телефона';
export const PHONE_ONLY_HINT = 'Билет откроется только в Telegram на телефоне или планшете. С компьютера ученик увидит просьбу открыть билет на телефоне.';
export const NO_LATE_LABEL = 'После начала не пускать';
export const NO_LATE_HINT = 'Кто не вошёл до «Начать», в билет не попадёт. Опоздавшего можно впустить кнопкой в таблице запуска.';
/** Кнопка в таблице запуска: noLate — вход опоздавшим сейчас закрыт */
export const lateToggleLabel = (noLate: boolean): string => (noLate ? 'Впускать опоздавших' : 'Закрыть вход опоздавшим');

/** Текст галочки в зале ожидания и подсказка к ней (пороги — AWAY_LIMIT_COUNT и AWAY_LIMIT_MS) */
export const awayStrictLabel = (maxCount: number, maxMs: number): string =>
  `Закрывать за выходы: каждый выход закрывает вопрос, ${maxCount} выхода или ${Math.round(maxMs / 1000)} секунд вне страницы — весь билет`;
export const NO_BACK_LABEL = 'Без возврата к вопросам';
export const NO_BACK_HINT = 'Ученик отвечает по порядку и не может вернуться к прошлому вопросу. Собрать ответы у соседей и расставить их потом не получится.';

/** Подпись прошлого запуска в списке «кого пригласить»: название набора и дата */
export function inviteSourceLabel(s: { code: string; created_at: string; batch: { title: string } | null }): string {
  const d = new Date(s.created_at);
  const date = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return `${s.batch?.title || s.code}${date ? ` · ${date}` : ''}`;
}
export const inviteResultText = (sent: number, failed: number): string =>
  failed > 0 ? `Приглашения отправлены: ${sent}, не доставлено: ${failed}` : `Приглашения отправлены: ${sent}`;

export const AWAY_STRICT_HINT = 'Ученик видит это правило и свой счётчик. Закрытый по ошибке билет можно вернуть кнопкой «Вернуть в билет», пока идёт сессия.';

export interface AttemptInput extends Finishable, AwayFields, GuardFields {
  id: string;
  student_name: string;
  tg_username: string | null;
  tg_name: string | null;
  ticket: { ticket_number: number } | null;
  score: number | null;
  max_score: number | null;
  /** Попытки скопировать текст билета */
  copy_count?: number | null;
  /** Конец попытки домашки (started_at + минуты); у «В классе» не используется — срок общий для класса (см. sessionEndOf) */
  deadline_at?: string | null;
  /** Аккаунт Telegram ученика: по нему приглашённые без попытки отделяются от начавших */
  tg_user_id?: number | string | null;
  /** Когда ученик вошёл (в зал ожидания или сразу в идущую сессию) */
  started_at?: string | null;
  /** Последний замер окна Telegram с телефона ученика (windowNote) */
  client_info?: unknown;
}
export interface AttemptRowView {
  id: string;
  name: string;
  account: string;
  variant: string;
  score: string;
  status: AttemptState;
  /** Для идущих и просроченных — пояснение вместо баллов */
  note: string;
  finishedAt: string | null;
  /** Столбец «Уходил» (пусто — не уходил) и признак «не на странице сейчас» */
  away: string;
  awayNow: boolean;
  /** Столбец «Копировал»: «2 раза»; пусто — не пытался */
  copy: string;
  /** Билет закрыло правило о выходах, и сессия ещё идёт: преподаватель может вернуть ученика в билет */
  canReopen: boolean;
  /** Столбец «Связь» (пусто — разрывов не было) и признак «сигнала нет прямо сейчас» */
  offline: string;
  offlineNow: boolean;
  /** Столбец «Устройство»: «с компьютера», «другое устройство: 2 раза»; пусто — телефон без замечаний */
  device: string;
  /** Билет идёт, и его пытались открыть с другого устройства: преподаватель может разрешить смену устройства */
  canResetDevice: boolean;
  /** Билет идёт, а страница считает окно уменьшенным (билет закрыт заставкой): преподаватель может сбросить замер */
  canResetWindow: boolean;
  /** Сколько ученик писал билет: «за 12 мин»; пусто — не сдан (или билет закрыло правило о выходах) */
  took: string;
  /** Сдал подозрительно быстро (fastFinishIds) */
  fast: boolean;
}

/** fast — кто сдал подозрительно быстро (fastFinishIds по всем попыткам запуска); без него признак не ставится */
export function mapAttemptRow(a: AttemptInput, now: number, link: SessionLinkTimes, fast?: ReadonlySet<string>): AttemptRowView {
  const hw = isHomework(link);
  const end = attemptEndOf(a, link);
  const start = sessionStartFor(link);
  const status = attemptState(a, now, end, start);
  // Не сдана, но время вышло: сервер засчитывает такую попытку по сохранённым ответам при ближайшем обращении
  const note = status === 'running' ? (end ? `идёт, осталось ${remainingMinutes(end, now)} мин` : hw ? 'идёт' : 'ждёт начала')
    : status === 'timeout' ? 'время вышло, баллы появятся после подсчёта'
    : status === 'not_started' ? 'не начал' : '';
  const away = awayView(a, status, now);
  const offline = offlineView(a, status, now);
  // Замер окна: у идущего — что сейчас, у сданного — в каком окне сдавал; у не начавшего он ни о чём не говорит
  const win = status === 'not_started' ? '' : windowNote(a.client_info, a.platform);
  const took = status === 'finished' && !a.away_closed_at ? attemptDurationMs(a, start) : null;
  return {
    away: away.text,
    awayNow: away.now,
    copy: (a.copy_count ?? 0) > 0 ? timesRu(a.copy_count ?? 0) : '',
    // Домашка: только до своего конца попытки и пока итоги не выданы
    canReopen: !!a.away_closed_at && !!a.finished_at && end !== null && Date.parse(end) > now && !(hw && link.results_sent_at),
    offline: offline.text,
    offlineNow: offline.now,
    device: [deviceView(a), win].filter(Boolean).join(' · '),
    canResetDevice: status === 'running' && (a.device_conflicts ?? 0) > 0,
    canResetWindow: status === 'running' && isWinSmall(a.client_info),
    took: took === null ? '' : `за ${formatAwayMs(took)}`,
    fast: fast?.has(a.id) === true,
    id: a.id,
    name: a.student_name,
    account: a.tg_username ? `@${a.tg_username}` : (a.tg_name ?? ''),
    variant: a.ticket ? String(a.ticket.ticket_number) : '',
    score: status === 'finished' ? formatScore(a.score, a.max_score) : '',
    status,
    note,
    finishedAt: a.finished_at,
  };
}

// ---------------- Таблица запуска на телефоне: карточки вместо широкой таблицы ----------------

/** Замечание по ученику в карточке: графа таблицы, в которой что-то есть */
export interface RowAlert { key: 'away' | 'copy' | 'offline' | 'device'; label: string; text: string; /** происходит прямо сейчас */ now: boolean }
type AlertFields = Pick<AttemptRowView, 'away' | 'awayNow' | 'copy' | 'offline' | 'offlineNow' | 'device'>;

/** Замечания для карточки ученика: только то, что есть (пустые графы на телефоне не показываются), в порядке граф таблицы */
export function rowAlerts(r: AlertFields): RowAlert[] {
  const out: RowAlert[] = [];
  if (r.away) out.push({ key: 'away', label: 'Уходил', text: r.away, now: r.awayNow });
  if (r.copy) out.push({ key: 'copy', label: 'Копировал', text: r.copy, now: false });
  if (r.offline) out.push({ key: 'offline', label: 'Связь', text: r.offline, now: r.offlineNow });
  if (r.device) out.push({ key: 'device', label: 'Устройство', text: r.device, now: false });
  return out;
}

/** Насколько заметной должна быть карточка: now — ученик сейчас не в билете, note — были замечания или билет сдан слишком быстро, calm — всё спокойно */
export function rowTone(r: AlertFields & { fast?: boolean }): 'now' | 'note' | 'calm' {
  if (r.awayNow || r.offlineNow) return 'now';
  return rowAlerts(r).length > 0 || r.fast === true ? 'note' : 'calm';
}

/** На телефоне те, кто прямо сейчас не в билете (ушёл со страницы, уменьшил окно, пропал сигнал), идут первыми; остальные — в прежнем порядке */
export function splitAttention<T extends { awayNow: boolean; offlineNow: boolean }>(rows: T[]): { now: T[]; rest: T[] } {
  const now = rows.filter((r) => r.awayNow || r.offlineNow);
  return now.length === 0 ? { now, rest: rows } : { now, rest: rows.filter((r) => !(r.awayNow || r.offlineNow)) };
}

/** Запустить набор может его автор или главный админ */
export function canLaunchByUser(b: { created_by?: string | null; generation_params?: any }, userId: string | undefined, isOwner: boolean): boolean {
  return canLaunchBatch(b) && (isOwner || (!!userId && b.created_by === userId));
}

/** Кластерные наборы классу запускать нельзя */
export function canLaunchBatch(b: { generation_params?: any }): boolean {
  return b?.generation_params?.source !== 'cluster';
}

export const REVIEW_OPEN_HINT = 'Сначала закройте запуск — разбор отправляется после закрытия';

/** Разбор можно слать только после закрытия запуска (иначе ответы увидят те, кто ещё пишет) и если есть сданные */
export function reviewSendState(
  l: { closed_at: string | null; closes_at: string; session_start_at: string | null; review_sent_at: string | null },
  finished: number,
  now: number,
): { enabled: boolean; again: boolean; hint: string } {
  const again = !!l.review_sent_at;
  if (['open', 'waiting'].includes(linkState(l, now))) return { enabled: false, again, hint: REVIEW_OPEN_HINT };
  if (finished <= 0) return { enabled: false, again, hint: 'Пока никто не сдал билет' };
  return { enabled: true, again, hint: '' };
}

export function reviewConfirmText(finished: number, again: boolean): string {
  return again
    ? 'Разбор уже отправляли. Отправить ещё раз?'
    : `Ученики увидят свои ошибки и верные ответы. Отправить ${finished} ученикам?`;
}

export function reviewResultText(sent: number, failed: number): string {
  return `Отправлено: ${sent}, не доставлено: ${failed}`;
}

export type ExamLang = 'ru' | 'tg';

export const langName = (lang: string | null | undefined): string => (lang === 'tg' ? 'Тоҷикӣ' : 'Русский');

export const RELAUNCH_WARNING = 'Ответы этого набора уже отправлены другому классу. Запустить всё равно?';

/** У набора уже есть запуск, которому разослали разбор (верные ответы у прежнего класса): перед новым запуском нужно подтверждение */
export function needsRelaunchConfirm(links: Array<{ batch_id: string; review_sent_at: string | null }> | null | undefined, batchId: string | null | undefined): boolean {
  if (!batchId) return false;
  return (links ?? []).some((l) => l.batch_id === batchId && !!l.review_sent_at);
}

/** Понятный текст ошибки рассылки разбора; status — код ответа функции (если был) */
export function friendlyReviewError(msg: string, status?: number): string {
  if (/только что отправлен/.test(msg)) return 'Разбор только что отправлен — повторно не отправляем. Подождите несколько секунд.';
  if (status === 403 || /доступ|Нет прав|forbidden/i.test(msg)) return 'Нет доступа: разбор может отправить автор запуска или главный админ.';
  if (status === 409 || /Сначала закройте/.test(msg)) return 'Сначала закройте запуск — разбор отправляется после закрытия.';
  if (/Failed to send|fetch|network/i.test(msg)) return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
  return msg;
}

// ---------------- Домашка: срок, приглашённые, шапка ----------------

/** Срок домашки не длиннее 24 часов, начало не позже чем через 7 дней; по умолчанию — сейчас и +3 часа */
export const HOMEWORK_MAX_HOURS = 24;
export const HOMEWORK_AHEAD_DAYS = 7;
export const HOMEWORK_DEFAULT_HOURS = 3;
const HOUR_MS = 3_600_000;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Значение поля «дата и время» браузера (datetime-local) по местному времени: «2026-12-12T15:05» */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Обратно из поля datetime-local (местное время); пусто или нераспознано — null */
export function fromLocalInput(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** «12.12 15:00» по времени браузера */
export function shortWhen(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * Проверка срока домашки перед запуском. Начало в прошлом — значит «сейчас» (opensAt в ответе уже поправлен).
 * error — понятная подсказка преподавателю; null — можно запускать.
 */
export function homeworkWindowCheck(opensAt: Date, startsUntil: Date, now: number): { opensAt: Date; error: string | null } {
  const o = opensAt.getTime(), u = startsUntil.getTime();
  if (Number.isNaN(o) || Number.isNaN(u)) return { opensAt, error: 'Укажите дату и время начала и конца срока' };
  const start = new Date(Math.max(o, now));
  const s = start.getTime();
  if (s > now + HOMEWORK_AHEAD_DAYS * 24 * HOUR_MS) return { opensAt: start, error: `Начало срока — не позже чем через ${HOMEWORK_AHEAD_DAYS} дней` };
  if (u <= s) return { opensAt: start, error: 'Конец срока должен быть позже начала' };
  if (u - s > HOMEWORK_MAX_HOURS * HOUR_MS) return { opensAt: start, error: `Срок не длиннее ${HOMEWORK_MAX_HOURS} часов: сдвиньте конец ближе к началу` };
  return { opensAt: start, error: null };
}

/** Проверка нового конца срока при «Продлить срок»; null — можно сохранять */
export function homeworkExtendError(l: { opens_at?: string | null; starts_until?: string | null }, next: Date, now: number): string | null {
  const t = next.getTime();
  if (Number.isNaN(t)) return 'Укажите новый конец срока';
  const prev = l.starts_until ? Date.parse(l.starts_until) : NaN;
  if (!Number.isNaN(prev) && t <= prev) return `Новый конец должен быть позже нынешнего (${shortWhen(l.starts_until)})`;
  if (t <= now) return 'Новый конец должен быть позже текущего времени';
  const opens = l.opens_at ? Date.parse(l.opens_at) : NaN;
  if (!Number.isNaN(opens) && t - opens > HOMEWORK_MAX_HOURS * HOUR_MS) {
    return `Срок не длиннее ${HOMEWORK_MAX_HOURS} часов от начала: не позже ${shortWhen(new Date(opens + HOMEWORK_MAX_HOURS * HOUR_MS).toISOString())}`;
  }
  return null;
}

/** Приглашённый или записавшийся на домашку (exam_invites) */
export interface InviteLike { tgUserId: string; name: string; source: 'invited' | 'registered' }
export interface InviteRowView { id: string; name: string; note: string; source: 'invited' | 'registered' }

export const INVITED_NOTE = 'Приглашён, не начинал';
export const REGISTERED_NOTE = 'Записался, не начинал';

/** Строки таблицы для тех, кто приглашён или записался, но билет ещё не начал; по имени */
export function pendingInvites(invites: InviteLike[], attempts: Array<{ tg_user_id?: number | string | null }>): InviteRowView[] {
  const started = new Set(attempts.map((a) => (a.tg_user_id == null ? '' : String(a.tg_user_id))));
  return invites
    .filter((i) => !started.has(String(i.tgUserId)))
    .map((i) => ({ id: String(i.tgUserId), name: i.name, note: i.source === 'registered' ? REGISTERED_NOTE : INVITED_NOTE, source: i.source }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

/** Шапка таблицы домашки: «Домашка · с 12.12 15:00 до 12.12 18:00 · 30 мин · начали 5 · сдали 3 · не начинали 2» */
export function homeworkSummary(
  l: { opens_at?: string | null; starts_until?: string | null; duration_min: number },
  c: { started: number; finished: number; notStarted: number },
): string {
  return `Домашка · с ${shortWhen(l.opens_at)} до ${shortWhen(l.starts_until)} · ${l.duration_min} мин · начали ${c.started} · сдали ${c.finished} · не начинали ${c.notStarted}`;
}

/** Подтверждение «Закрыть досрочно»: сколько ещё решают и что будет с их билетами */
export function homeworkCloseText(running: number): string {
  const first = running > 0
    ? `Ещё решают: ${running}. Их билеты закроются сейчас с сохранёнными ответами.`
    : 'Сейчас никто не решает.';
  return `${first} Начать билет больше никто не сможет, а баллы и разбор сразу придут ученикам в бот.`;
}

/** Ученик из списка «Пригласить учеников» (все, кто раньше был в запусках преподавателя) */
export interface PastStudentLike { tgUserId: string; name: string }

/** Поиск по имени без учёта регистра */
export function filterStudents<T extends PastStudentLike>(list: T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase('ru');
  return q ? list.filter((s) => s.name.toLocaleLowerCase('ru').includes(q)) : list;
}

/** «Отметить всех»: к уже отмеченным добавляются видимые по порядку, пока не набралось max */
export function pickAllCapped(picked: ReadonlySet<string>, list: PastStudentLike[], max: number): Set<string> {
  const out = new Set(picked);
  for (const s of list) {
    if (out.size >= max) break;
    out.add(s.tgUserId);
  }
  return out;
}
