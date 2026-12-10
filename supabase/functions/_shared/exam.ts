// Прохождение билета в Telegram: чистая логика (снимок без ответов, подсчёт баллов, сроки, разбор ошибок).
// Модуль без импортов: его подключает Edge Function tg-app, тесты — напрямую.
// Баллы те же, что в omrScore.ts: тест — 1; соответствие — по 1 за каждый верный пункт; открытый вопрос — 2.

export const EXAM_LINK_HOURS = 24;

/** тест: id варианта; соответствие: { idЛевого: idПравого }; открытый: строка с числом */
export type ExamAnswer = string | Record<string, string> | null;
/** ключ — id строки ticket_questions */
export type ExamAnswers = Record<string, ExamAnswer>;
export interface ExamQuestion { tqId: string; snapshot: any }

const POINTS = { test: 1, matchingRow: 1, open: 2 } as const;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const isEmpty = (snap: any) => !snap || snap.empty === true;

const pickKeys = (o: any, keys: string[]) => {
  const r: any = {};
  for (const k of keys) if (o?.[k] !== undefined) r[k] = o[k];
  return r;
};
const TEXT_KEYS = ['id', 'text', 'text_ru', 'text_tg', 'image_url', 'order_index'];

/** Снимок для ученика: только перечисленные поля (список разрешённых), поэтому ключи ответов и любые будущие поля не попадут. Исходный не меняется. */
export function publicSnapshot(snap: any): any {
  if (isEmpty(snap)) return snap;
  const out = pickKeys(snap, ['id', 'type', 'content', 'content_ru', 'content_tg', 'image_url', 'order_index', 'passage_order']);
  if (Array.isArray(snap.options)) out.options = snap.options.map((o: any) => pickKeys(o, TEXT_KEYS));
  if (Array.isArray(snap.matching_items)) out.matching_items = snap.matching_items.map((m: any) => pickKeys(m, [...TEXT_KEYS, 'side']));
  if (snap.passage && typeof snap.passage === 'object') out.passage = pickKeys(snap.passage, ['id', 'kind', 'title', 'content']);
  return out;
}

/** Снимок для разбора (после сдачи и отправки разбора): publicSnapshot плюс только три поля ключа. Пустое место — признак и тип. */
export function reviewSnapshot(snap: any): any {
  if (isEmpty(snap)) return snap ? { empty: true, type: snap.type ?? null } : snap;
  const out = publicSnapshot(snap);
  if (snap.correct_numeric_answer !== undefined) out.correct_numeric_answer = snap.correct_numeric_answer;
  if (Array.isArray(snap.options)) {
    out.options = snap.options.map((o: any) => ({ ...pickKeys(o, TEXT_KEYS), is_correct: o?.is_correct === true }));
  }
  if (Array.isArray(snap.matching_items)) {
    out.matching_items = snap.matching_items.map((m: any) => ({ ...pickKeys(m, [...TEXT_KEYS, 'side']), ...pickKeys(m, ['correct_match_id']) }));
  }
  return out;
}

/** «12,5» → 12.5; не число → null */
export function parseOpen(raw: string | null | undefined): number | null {
  const s = (raw ?? '').trim().replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const sortByOrder = (a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0);
const lefts = (snap: any): any[] => (snap.matching_items ?? []).filter((m: any) => m.side === 'left').sort(sortByOrder);

function scoreOne(snap: any, ans: ExamAnswer | undefined): { points: number; max: number; answered: boolean } {
  if (isEmpty(snap)) return { points: 0, max: 0, answered: false };
  if (snap.type === 'matching') {
    const rows = lefts(snap);
    const a = ans && typeof ans === 'object' ? ans : {};
    const points = rows.filter((l) => l.correct_match_id != null && a[l.id] === l.correct_match_id).length * POINTS.matchingRow;
    return { points, max: rows.length * POINTS.matchingRow, answered: Object.values(a).some((v) => !!v) };
  }
  if (snap.type === 'open') {
    const given = typeof ans === 'string' ? parseOpen(ans) : null;
    const key = snap.correct_numeric_answer == null ? null : Number(snap.correct_numeric_answer);
    const ok = given !== null && key !== null && Number.isFinite(key) && Math.abs(given - key) < 1e-9;
    return { points: ok ? POINTS.open : 0, max: POINTS.open, answered: typeof ans === 'string' && ans.trim() !== '' };
  }
  const chosen = typeof ans === 'string' && ans !== '' ? ans : null;
  const ok = chosen !== null && (snap.options ?? []).some((o: any) => o.id === chosen && o.is_correct === true);
  return { points: ok ? POINTS.test : 0, max: POINTS.test, answered: chosen !== null };
}

export function scoreAttempt(questions: ExamQuestion[], answers: ExamAnswers) {
  const items = questions.map((q) => ({ tqId: q.tqId, ...scoreOne(q.snapshot, answers[q.tqId]) }));
  return { score: items.reduce((s, i) => s + i.points, 0), max: items.reduce((s, i) => s + i.max, 0), items };
}

export function pickVariant<T>(tickets: T[], rnd: () => number = Math.random): T {
  if (!tickets.length) throw new Error('В наборе нет билетов');
  return tickets[Math.min(tickets.length - 1, Math.floor(rnd() * tickets.length))];
}

export function examCode(rnd: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.floor(rnd() * CODE_ALPHABET.length))];
  return s;
}

/** '/start exam_K7M2QX' → 'K7M2QX' */
export function parseStartPayload(text: string): string | null {
  const m = /^\/start(?:@\w+)?\s+exam_([A-Za-z0-9]{6})\s*$/.exec((text ?? '').trim());
  if (!m) return null;
  const code = m[1].toUpperCase();
  return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** Язык вопросов запуска: только 'tg' даёт таджикский, остальное — русский */
export const examLang = (v: unknown): 'ru' | 'tg' => (v === 'tg' ? 'tg' : 'ru');

/** Сколько ученик был не на странице билета, по словам клиента (мс): целое больше нуля и не больше суток; иначе null */
export const AWAY_MS_MAX = 24 * 3600 * 1000;
export function awayMs(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) return null;
  return Math.min(Math.round(v), AWAY_MS_MAX);
}

/**
 * Открытое правило о выходах (запуск с exam_links.away_strict): билет закрывается сам после стольких выходов
 * или когда вне страницы набралось больше стольких миллисекунд. Пороги передаются в exam_attempt_away_check.
 */
export const AWAY_LIMIT_COUNT = 3;
export const AWAY_LIMIT_MS = 10_000;

// ---------------- Защита от списывания: устройство, платформа, связь, вопросы по одному ----------------

/** Страница билета подаёт сигнал связи раз в столько миллисекунд (tg-exam: ping) */
export const EXAM_PING_MS = 15_000;
/** Разрыв между сигналами больше этого (три пропущенных сигнала), не объяснённый уходами, — «не на связи» */
export const OFFLINE_GAP_MS = EXAM_PING_MS * 3;

/** Метка устройства от страницы билета: случайная строка, 16–64 знака; иначе null */
export function cleanDevice(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : null;
}

/** Платформа, которую сообщает приложение Telegram (android, ios, tdesktop, macos, web, weba, webk…); иначе null */
export function cleanPlatform(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.toLowerCase();
  return /^[a-z0-9_]{1,20}$/.test(s) ? s : null;
}

/** Телефон или планшет: приложение Telegram для Android (в том числе Telegram X) или iOS. Всё остальное — компьютер или браузер */
export const isPhonePlatform = (p: string | null | undefined): boolean => p === 'android' || p === 'android_x' || p === 'ios';

/**
 * Одно устройство на билет. bound — метка, к которой привязана попытка (пусто — ещё не привязана), given — метка запроса.
 * claim — привязать к этому устройству; other — билет открыт на другом устройстве, отказ.
 * Запрос без метки (страница старой версии) проходит, пока билет не привязан.
 */
export function deviceCheck(bound: string | null | undefined, given: string | null): 'ok' | 'claim' | 'other' {
  if (!bound) return given ? 'claim' : 'ok';
  return given === bound ? 'ok' : 'other';
}

// ---------------- Окно и сигналы страницы билета ----------------

/**
 * Замер окна Telegram с телефона ученика (exam_attempts.client_info): w, h — область страницы; sw, sh, dpr — экран,
 * как его сообщает телефон; a — поворот экрана (0, 90, 180, 270; −1 — неизвестен); fs — полный экран Telegram;
 * s — окно меньше, чем было (плавающее окно, экран пополам: страница засчитывает это уходом); mw, mh — наибольший
 * размер окна в этой ориентации. По замеру преподаватель видит «окно уменьшено» и «окно меньше экрана».
 */
export interface ClientWin { w: number; h: number; sw: number; sh: number; dpr: number; a: number; fs: number; s: number; mw: number; mh: number }
const WIN_SIDE_MAX = 20_000;
const WIN_KEYS: Array<keyof ClientWin> = ['w', 'h', 'sw', 'sh', 'dpr', 'a', 'fs', 's', 'mw', 'mh'];

/** Замер окна из запроса: только числа в разумных пределах; без размеров окна — null */
export function cleanWin(v: unknown): ClientWin | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const side = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(WIN_SIDE_MAX, Math.round(x))) : 0);
  const flag = (x: unknown) => (x === true || (typeof x === 'number' && x > 0) ? 1 : 0);
  const w = side(o.w), h = side(o.h);
  if (w < 1 || h < 1) return null;
  const dpr = typeof o.dpr === 'number' && Number.isFinite(o.dpr) ? Math.round(Math.max(0, Math.min(10, o.dpr)) * 100) / 100 : 0;
  const a = o.a === 0 || o.a === 90 || o.a === 180 || o.a === 270 ? o.a : -1;
  return { w, h, sw: side(o.sw), sh: side(o.sh), dpr, a, fs: flag(o.fs), s: flag(o.s), mw: side(o.mw), mh: side(o.mh) };
}

/**
 * Номер замера, к которому относится снимок окна из запроса (поле e; у страницы без номера — 0). Преподаватель сбросил
 * замер или вернул ученика в билет — номер в попытке вырос (win_epoch), и снимок с прежним номером уже ничего не значит:
 * его сделали до сброса, записывать его нельзя — иначе снятая отметка «окно уменьшено» вернулась бы на доску.
 */
export function winEpochOf(v: unknown): number {
  if (!v || typeof v !== 'object') return 0;
  const e = (v as { e?: unknown }).e;
  return typeof e === 'number' && Number.isFinite(e) && e > 0 ? Math.floor(e) : 0;
}

/**
 * Выход сжигает вопрос (правило о выходах включено): вопрос, который был на экране в момент выхода, закрывается —
 * ответ на него остаётся таким, каким был. tq — id места в билете, которое прислала страница. Сгорает он, только если
 * этот запрос засчитал новый выход (счётчик выходов вырос: before → after), вопрос есть в билете и ещё не сгорел.
 */
export function burnTarget(o: { strict: boolean; before: number; after: number; tq: unknown; ids: string[]; burned: string[] }): string | null {
  if (!o.strict || !(o.after > o.before) || typeof o.tq !== 'string') return null;
  return o.ids.includes(o.tq) && !o.burned.includes(o.tq) ? o.tq : null;
}

/** Сгоревшие вопросы попытки (exam_attempts.burned): только строки, без повторов */
export function burnedOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string'))];
}

/** Записанный замер тот же, что пришёл (порядок полей в базе другой) — обновлять попытку не нужно */
export function sameWin(stored: unknown, next: ClientWin): boolean {
  if (!stored || typeof stored !== 'object') return false;
  const o = stored as Record<string, unknown>;
  return WIN_KEYS.every((k) => o[k] === next[k]);
}

/** Столько записей журнала сигналов сервер берёт из одного запроса; в попытке хранятся последние SIGNALS_KEEP (exam_attempt_signals) */
export const SIGNALS_PER_REQUEST = 120;
export const SIGNALS_KEEP = 600;
export type SignalRecord = [number, string, ...number[]];

/**
 * Журнал сигналов страницы билета из запроса (exam_attempts.signals): запись — [время телефона, короткое имя, числа…].
 * Журнал нужен только для разбора, что сообщает телефон; на уходы и баллы не влияет. Всё, что не похоже на запись, отбрасывается.
 */
export function cleanSignals(v: unknown): SignalRecord[] {
  if (!Array.isArray(v)) return [];
  const out: SignalRecord[] = [];
  const LIMIT = 1e13;
  for (const e of v.slice(0, SIGNALS_PER_REQUEST)) {
    if (!Array.isArray(e) || e.length < 2 || e.length > 8) continue;
    const [t, code, ...rest] = e as unknown[];
    if (typeof t !== 'number' || !Number.isFinite(t) || typeof code !== 'string' || !/^[a-z0-9]{1,6}$/.test(code)) continue;
    if (!rest.every((n) => typeof n === 'number' && !Number.isNaN(n))) continue;
    out.push([Math.round(t), code, ...(rest as number[]).map((n) => Math.max(-LIMIT, Math.min(LIMIT, Math.round(n))))]);
  }
  return out;
}

/**
 * «Без возврата к вопросам»: какой вопрос показывать ученику, дошедшему до номера pos (с нуля, по порядку в билете).
 * Пустые места вопросами не считаются: первый настоящий вопрос не раньше pos, иначе последний настоящий; -1 — вопросов нет.
 * То же правило, что noBackStartPos на странице билета.
 */
export function noBackVisibleIndex(questions: Array<{ snapshot: any }>, pos: number): number {
  const real = questions.flatMap((q, i) => (isEmpty(q.snapshot) ? [] : [i]));
  if (!real.length) return -1;
  return real.find((i) => i >= pos) ?? real[real.length - 1];
}

/**
 * «Без возврата к вопросам»: на телефон уходит только текущий вопрос. У остальных остаётся номер и тип (для счётчика
 * и полосы номеров) — ни условия, ни вариантов: будущие вопросы нельзя прочитать заранее даже в данных страницы.
 */
export function noBackQuestions<T extends { tqId: string; snapshot: any }>(questions: T[], pos: number): T[] {
  const visible = noBackVisibleIndex(questions, pos);
  return questions.map((q, i) => (i === visible || isEmpty(q.snapshot) ? q : { ...q, snapshot: { hidden: true, type: q.snapshot?.type ?? null } }));
}

/** Счётчики, по которым судит правило: выходы и время сверх тех, что были до возвращения преподавателем */
export interface AwayCounters { away_count?: number | null; away_ms?: number | null; away_base_count?: number | null; away_base_ms?: number | null }
export function awayUsed(a: AwayCounters): { count: number; ms: number } {
  return {
    count: Math.max(0, (a.away_count ?? 0) - (a.away_base_count ?? 0)),
    ms: Math.max(0, Number(a.away_ms ?? 0) - Number(a.away_base_ms ?? 0)),
  };
}

/** Сколько учеников можно пригласить одним нажатием (повторная отправка ссылки ученикам прошлого запуска) */
export const INVITE_MAX = 100;
/**
 * Кому слать приглашение: ученики прошлого запуска, по одному сообщению на аккаунт Telegram, не больше INVITE_MAX.
 * ids — выбранные преподавателем попытки (null или не массив — все).
 */
export function inviteTargets<T extends { id: string; tg_user_id: number | string | null }>(attempts: T[], ids: unknown): T[] {
  const pick = Array.isArray(ids) ? new Set(ids.filter((x): x is string => typeof x === 'string')) : null;
  const seen = new Set<string>();
  const out: T[] = [];
  for (const a of attempts) {
    if (a.tg_user_id == null || (pick && !pick.has(a.id))) continue;
    const key = String(a.tg_user_id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
    if (out.length >= INVITE_MAX) break;
  }
  return out;
}
/** Приглашение ученику на новый запуск (parse_mode HTML; title уже очищен tgPlain), на языке его прошлой попытки */
export function inviteText(title: string, lang: unknown): string {
  return examLang(lang) === 'tg'
    ? `📝 <b>Билет: ${title}</b>\nОмӯзгор шуморо ба билети нав даъват мекунад. «Войти в билет»-ро пахш кунед ва интизор шавед.`
    : `📝 <b>Билет: ${title}</b>\nПреподаватель приглашает вас на новый билет. Нажмите «Войти в билет» и ждите начала.`;
}

/** Разбор отправляли меньше 10 секунд назад — вторую рассылку (двойной щелчок) не начинаем */
export const REVIEW_RESEND_GUARD_MS = 10_000;
export function reviewJustSent(reviewSentAt: string | null | undefined, now: Date): boolean {
  if (!reviewSentAt) return false;
  const ago = now.getTime() - new Date(reviewSentAt).getTime();
  return ago >= 0 && ago < REVIEW_RESEND_GUARD_MS;
}

// ---------- свой порядок вариантов у каждого ученика ----------
/** FNV-1a (32 бита): строка → число для генератора */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** mulberry32: детерминированный генератор 0..1 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Копии пунктов в исходном порядке (order_index), затем перестановка Фишера — Йетса и order_index 0..n-1 */
function shuffled(items: any[], key: string): any[] {
  const out = [...items].sort(sortByOrder).map((x) => ({ ...x }));
  const rnd = rng(hash32(key));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  out.forEach((x, i) => { x.order_index = i; });
  return out;
}
// Смысл таких вариантов зависит от места («оба», «все перечисленные») — вопрос не перемешиваем
const POSITIONAL = /(^|[^\p{L}])(вс[её]\s+(выше)?перечисл|вс[её]\s+вышеуказанн|ни\s+од(ин|на|но|ни)\s+из|(оба|обе|ҳамаи|ҳама)(?!\p{L})|ҳеҷ\s+як)/iu;
const positional = (items: any[]) => items.some((o) => ['text', 'text_ru', 'text_tg'].some((k) => typeof o?.[k] === 'string' && POSITIONAL.test(o[k])));

/**
 * Копия снимка с перемешанными вариантами (тест) или пунктами (соответствие: левые и правые — независимо).
 * Порядок зависит только от seed (id попытки) и id вопроса; у снимка без id — от запасного ключа fallbackKey
 * (tqId — id места в билете), чтобы такие вопросы не перемешивались одинаково. id, ключи и прочие поля не меняются,
 * order_index — 0..n-1. open, пустое место, один вариант и вопросы с вариантами вроде «все перечисленные» — как есть.
 * Исходный снимок не меняется.
 */
export function shuffleOptions(snap: any, seed: string, fallbackKey?: string): any {
  if (isEmpty(snap) || snap.type === 'open') return snap;
  const base = `${seed}:${snap.id ?? fallbackKey ?? ''}`;
  if (Array.isArray(snap.options) && snap.options.length > 1 && !positional(snap.options)) {
    return { ...snap, options: shuffled(snap.options, base) };
  }
  if (Array.isArray(snap.matching_items) && !positional(snap.matching_items)) {
    const l = snap.matching_items.filter((m: any) => m?.side === 'left');
    const r = snap.matching_items.filter((m: any) => m?.side === 'right');
    if (l.length < 2 && r.length < 2) return snap;
    const other = snap.matching_items.filter((m: any) => m?.side !== 'left' && m?.side !== 'right');
    return {
      ...snap,
      matching_items: [...(l.length > 1 ? shuffled(l, `${base}:left`) : l), ...(r.length > 1 ? shuffled(r, `${base}:right`) : r), ...other],
    };
  }
  return snap;
}

// ---------- текст для чата ----------
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' };
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾' };

function script(inner: string, map: Record<string, string>, fallback: string): string {
  const chars = [...inner];
  if (chars.length && chars.every((c) => map[c])) return chars.map((c) => map[c]).join('');
  return chars.length === 1 ? fallback + inner : `${fallback}(${inner})`;
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescHtml = (s: string) => s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');

// b, i, u, lab1–9 — разметка вопросов сайта (fractions.ts); sub, sup, frac, br разобраны выше; em, strong, span, p — из вставленного текста
const KNOWN_TAG = /<\/?(?:b|i|u|em|strong|sub|sup|frac|lab[1-9]|(?:span|p)(?:\s+[a-z-]+=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*\/?>/gi;

/** Разметка сайта → простой текст для Telegram (parse_mode HTML: «<», «>», «&» экранированы). Дробь — «числитель/знаменатель». */
export function tgPlain(text: string): string {
  let s = String(text ?? '');
  s = s.replace(/<frac>\s*([^/<]+)\/([^<]+)<\/frac>/gi, '$1/$2').replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2');
  s = s.replace(/<sub>([\s\S]*?)<\/sub>/gi, (_, t) => script(t, SUB, '_'));
  s = s.replace(/<sup>([\s\S]*?)<\/sup>/gi, (_, t) => script(t, SUP, '^'));
  // Убираем только известную разметку сайта; всё остальное («x<y и z>w») остаётся текстом и экранируется ниже
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(KNOWN_TAG, '');
  return escHtml(unescHtml(s));
}

// ---------- разбор ошибок ----------
type Lang = 'ru' | 'tg';
const pick = (o: any, lang: Lang, base = 'text') => String((lang === 'tg' ? o?.[`${base}_tg`] : o?.[`${base}_ru`]) || o?.[base] || '');
const NONE = '—';

// Буквы и цифры — как на странице ученика (ExamQuestion.tsx): по порядку order_index
const LETTERS = 'ABCDEFGH';
const letter = (i: number) => LETTERS[i] ?? String(i + 1);

function givenAndRight(snap: any, ans: ExamAnswer | undefined, lang: Lang): { given: string; right: string } {
  if (snap.type === 'matching') {
    const rights = (snap.matching_items ?? []).filter((m: any) => m.side === 'right').sort(sortByOrder);
    const a = ans && typeof ans === 'object' ? ans : {};
    const rightText = (rid: string | null | undefined) => {
      const k = rid ? rights.findIndex((m: any) => m.id === rid) : -1;
      return k >= 0 ? `${k + 1}) ${tgPlain(pick(rights[k], lang))}` : NONE;
    };
    const rows = lefts(snap);
    const pair = (l: any, i: number, rid: string | null | undefined) => `${letter(i)}) ${tgPlain(pick(l, lang))} — ${rightText(rid)}`;
    return { given: rows.map((l, i) => pair(l, i, a[l.id])).join('; '), right: rows.map((l, i) => pair(l, i, l.correct_match_id)).join('; ') };
  }
  if (snap.type === 'open') {
    const k = snap.correct_numeric_answer;
    return { given: typeof ans === 'string' && ans.trim() ? escHtml(ans.trim()) : NONE, right: k == null ? NONE : String(k) };
  }
  const opts: any[] = [...(snap.options ?? [])].sort(sortByOrder);
  const opt = (i: number) => (i >= 0 ? `${letter(i)}) ${tgPlain(pick(opts[i], lang))}` : NONE);
  return { given: opt(typeof ans === 'string' ? opts.findIndex((o) => o.id === ans) : -1), right: opt(opts.findIndex((o) => o.is_correct)) };
}

const REVIEW_TEXT: Record<Lang, { mine: string; right: string; none: string; head: string; score: (a: number, b: number) => string; button: string }> = {
  ru: { mine: 'Ваш ответ', right: 'Верный ответ', none: 'Ошибок нет', head: 'Разбор', score: (a, b) => `Вы набрали ${a} из ${b}.`, button: 'Открыть с формулами и рисунками' },
  tg: { mine: 'Ҷавоби шумо', right: 'Ҷавоби дуруст', none: 'Хатоҳо нест', head: 'Шарҳ', score: (a, b) => `Шумо ${a} аз ${b} гирифтед.`, button: 'Кушодан бо формулаҳо ва расмҳо' },
};

/** Первая строка сообщения с разбором: заголовок (уже очищенный tgPlain) и баллы */
export function reviewHead(title: string, score: number, max: number, lang: Lang): string {
  return `📝 <b>${REVIEW_TEXT[lang].head}: ${title}</b>\n${REVIEW_TEXT[lang].score(score, max)}`;
}
export const reviewButtonText = (lang: Lang): string => REVIEW_TEXT[lang].button;

/**
 * Только вопросы с потерянными баллами: номер, текст, «Ваш ответ», «Верный ответ». Один элемент — один вопрос.
 * seed (id попытки) — тот же порядок вариантов, что видел ученик (shuffleOptions), чтобы буквы совпадали с экраном.
 * Номер — среди непустых мест, как в билете ученика и на странице разбора (src/exam/examLogic.ts reviewMistakes).
 */
export function reviewLines(questions: ExamQuestion[], answers: ExamAnswers, lang: Lang, seed?: string): string[] {
  const out: string[] = [];
  let n = 0;
  for (const q of questions) {
    if (isEmpty(q.snapshot)) continue;
    n++;
    const r = scoreOne(q.snapshot, answers[q.tqId]);
    if (r.points >= r.max) continue;
    const snap = seed ? shuffleOptions(q.snapshot, seed, q.tqId) : q.snapshot;
    const { given, right } = givenAndRight(snap, answers[q.tqId], lang);
    const pic = snap.image_url ? ' [рисунок]' : '';
    out.push(`${n}.${pic} ${tgPlain(pick(snap, lang, 'content'))}\n${REVIEW_TEXT[lang].mine}: ${given}\n${REVIEW_TEXT[lang].right}: ${right}`);
  }
  return out.length ? out : [REVIEW_TEXT[lang].none];
}

// ---------- сообщения преподавателю ----------
export const LINK_SEND_BUTTON = '📝 Войти в билет';
/** Ссылка для класса в чат преподавателя (title и subject уже очищены tgPlain) */
export function linkSendText(title: string, subject: string, url: string): string {
  const subj = subject ? `\nПредмет: ${subject}` : '';
  return `📝 <b>Билет: ${title}</b>${subj}\nВремя назначит преподаватель, попытка одна.\nОткройте ссылку и нажмите «Войти в билет»:\n${url}`;
}

/**
 * Итог запуска для преподавателя. «Сдали» и средний балл — только попытки, сданные в начатой сессии
 * (finished_at позже session_start_at): закрытые в ожидании (с нулём, вопросов не видели) не считаются.
 */
export function closedSummary(
  rows: Array<{ finished_at: string | null; score: number | null; max_score: number | null }>,
  sessionStartAt: string | null,
): { finished: number; started: number; lines: string[] } {
  const start = sessionStartAt ? Date.parse(sessionStartAt) : NaN;
  const done = Number.isNaN(start) ? [] : rows.filter((r) => r.finished_at && Date.parse(r.finished_at) > start);
  const avg = (k: 'score' | 'max_score') => done.reduce((s, r) => s + (r[k] ?? 0), 0) / (done.length || 1);
  const fmt = (n: number) => (Math.round(n * 10) / 10).toString().replace('.', ',');
  const lines = [`Сдали: ${done.length} из ${rows.length} начавших.`];
  if (done.length) lines.push(`Средний балл: ${fmt(avg('score'))} из ${fmt(avg('max_score'))}.`);
  return { finished: done.length, started: rows.length, lines };
}

/** Где резать слишком длинную строку: по пробелу, не внутри «&...;». */
function cutAt(line: string, limit: number): number {
  if (line.length <= limit) return line.length;
  let cut = limit;
  const sp = line.lastIndexOf(' ', limit);
  if (sp > limit / 2) cut = sp + 1;
  const amp = line.lastIndexOf('&', cut - 1);
  if (amp >= 0 && amp > cut - 12 && !line.slice(amp, cut).includes(';')) cut = amp;
  return cut > 0 ? cut : limit;
}

/** Сообщения не длиннее limit знаков; строка длиннее limit режется по пробелу, не внутри HTML-сущности. */
export function chunkLines(lines: string[], limit = 3800): string[] {
  const parts: string[] = [];
  let cur = '';
  const flush = () => { if (cur) { parts.push(cur); cur = ''; } };
  for (const line of lines) {
    let rest = line;
    do {
      const n = cutAt(rest, limit);
      const piece = rest.slice(0, n);
      rest = rest.slice(n);
      if (cur && cur.length + 1 + piece.length > limit) flush();
      cur = cur ? `${cur}
${piece}` : piece;
    } while (rest.length);
  }
  flush();
  return parts;
}

// ── Общий старт для класса: зал ожидания, отсчёт, единое время окончания ──
export const EXAM_MIN_MINUTES = 5;
export const EXAM_MAX_MINUTES = 45;
/** Сколько цифр отсчёта видит ученик (3, 2, 1): клиент показывает их только за последние 3 с до старта */
export const EXAM_COUNTDOWN_SEC = 3;
export const EXAM_POLL_MS = 3000;
/**
 * Старт сессии — через столько секунд после «Начать» (exam_session_start: now() + 6 seconds; тест сверяет с SQL).
 * Не меньше отсчёта плюс одного интервала опроса: ученик, опросивший сервер прямо перед «Начать», узнаёт о старте
 * через ≤ 3 с и ещё успевает увидеть все три цифры. Фаза countdown на сервере — всё время от «Начать» до старта.
 */
export const EXAM_START_LEAD_SEC = 6;
export type SessionPhase = 'waiting' | 'countdown' | 'running' | 'ended';
export interface SessionLink { session_start_at: string | null; duration_min: number }

/** Конец сессии: старт + минуты; null, если сессия не начата. */
export function sessionEnd(link: SessionLink): Date | null {
  if (!link.session_start_at) return null;
  const start = Date.parse(link.session_start_at);
  if (Number.isNaN(start)) return null;
  return new Date(start + link.duration_min * 60_000);
}

export function sessionPhase(link: SessionLink, now: Date): SessionPhase {
  const end = sessionEnd(link);
  if (!end) return 'waiting';
  const t = now.getTime();
  if (t < Date.parse(link.session_start_at as string)) return 'countdown';
  return t < end.getTime() ? 'running' : 'ended';
}

/** Целое число минут в пределах 5..45 или null. */
export function clampMinutes(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n)) return null;
  return n >= EXAM_MIN_MINUTES && n <= EXAM_MAX_MINUTES ? n : null;
}

/** Цифра отсчёта 3,2,1; 0 — отсчёт закончен. */
export function countdownDigit(startsAtMs: number, nowMs: number): number {
  return Math.min(EXAM_COUNTDOWN_SEC, Math.max(0, Math.ceil((startsAtMs - nowMs) / 1000)));
}

// ---------- Один запрос к базе на запрос ученика ----------
// Функция tg-exam работает рядом с базой, но каждое обращение к базе — отдельный путь туда и обратно. Запуск, своя
// попытка (exam_attempts ссылается на exam_links), номер варианта и — для save, focus, advance — вопросы билета
// читаются одним запросом: попытка вложена в запуск и отфильтрована по tg_user_id (фильтр attempts.tg_user_id).

/** select для exam_links: попытка (attempts) с номером варианта, при withQuestions — и вопросы варианта */
export const ctxSelect = (linkCols: string, attemptCols: string, withQuestions: boolean): string =>
  `${linkCols}, attempts:exam_attempts(${attemptCols}, ticket:tickets(ticket_number${withQuestions ? ', questions:ticket_questions(id, order_index, question_snapshot)' : ''}))`;

/**
 * Разобрать строку ctxSelect: запуск без вложенной попытки, попытка (или null) с ticket = { ticket_number } и
 * вопросы варианта по order_index (null — не запрашивали или варианта нет).
 */
export function splitCtx(row: any): { link: any; attempt: any | null; questions: ExamQuestion[] | null } | null {
  if (!row) return null;
  const { attempts, ...link } = row;
  const raw = Array.isArray(attempts) ? attempts[0] ?? null : null;
  if (!raw) return { link, attempt: null, questions: null };
  const t = raw.ticket ?? null;
  const questions: ExamQuestion[] | null = t && Array.isArray(t.questions)
    ? [...t.questions]
      .sort((x: any, y: any) => Number(x.order_index) - Number(y.order_index))
      .map((q: any) => ({ tqId: String(q.id), snapshot: q.question_snapshot }))
    : null;
  const attempt = { ...raw, ticket: t ? { ticket_number: t.ticket_number ?? null } : null };
  return { link, attempt, questions };
}

// ---------- «Домашка»: срок начала, свой таймер у каждого ученика, итоги всем сразу ----------
// Запуск с exam_links.mode = 'homework': начать билет можно в [opens_at, starts_until); у попытки свой конец
// deadline_at = started_at + duration_min (полная длительность, даже если выходит за starts_until);
// closes_at = starts_until + duration_min. Итоги (балл и разбор) уходят один раз — results_sent_at.

/** Время в сообщениях бота — по Душанбе */
export const HOMEWORK_TZ_OFFSET_MIN = 5 * 60;
/** «Скоро конец» — за столько до starts_until и только при сроке не короче HOMEWORK_REMIND_CLOSE_MIN_SPAN_MS */
export const HOMEWORK_REMIND_CLOSE_BEFORE_MS = 3600_000;
export const HOMEWORK_REMIND_CLOSE_MIN_SPAN_MS = 2 * 3600_000;
/** «Открылась» — только если начало позже запуска больше чем на столько (иначе приглашение пришло в момент начала) */
export const HOMEWORK_REMIND_OPEN_MIN_LEAD_MS = 60_000;

export type HomeworkPhase = 'scheduled' | 'open' | 'over';
/** Запуск в любом режиме: mode пустой или 'class' — «В классе» */
export interface HomeworkLinkLike {
  mode?: string | null;
  session_start_at: string | null;
  duration_min: number;
  closed_at: string | null;
  closes_at: string | null;
}

const msOr = (iso: string | null | undefined, fallback: number) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? fallback : t;
};

/** Состояние срока домашки: до начала — scheduled; начать можно — open; срок кончился или закрыта — over */
export function homeworkPhase(l: { opens_at: string; starts_until: string; closed_at: string | null }, now: Date): HomeworkPhase {
  if (l.closed_at) return 'over';
  const t = now.getTime();
  if (t < msOr(l.opens_at, Infinity)) return 'scheduled';
  return t < msOr(l.starts_until, -Infinity) ? 'open' : 'over';
}

/**
 * Окно, в котором попытка идёт (мс). «В классе» — как прежде: общий старт session_start_at (не начат — Infinity)
 * и конец sessionEnd, раньше — если запуск закрыт или ссылка истекла. Домашка — от своего started_at до своего
 * deadline_at (нет — started_at + duration_min), раньше — если запуск закрыт досрочно или истёк closes_at.
 */
export function attemptWindow(l: HomeworkLinkLike, a: { started_at: string; deadline_at: string | null }): { start: number; end: number } {
  const cut = Math.min(msOr(l.closed_at, Infinity), msOr(l.closes_at, Infinity));
  if (l.mode !== 'homework') {
    return { start: msOr(l.session_start_at, Infinity), end: Math.min(sessionEnd(l)?.getTime() ?? Infinity, cut) };
  }
  const start = msOr(a.started_at, Infinity);
  const own = msOr(a.deadline_at, start + l.duration_min * 60_000);
  return { start, end: Math.min(own, cut) };
}

/**
 * Пора выдать итоги домашки: ещё не выданы и либо закрыта досрочно, либо срок кончился и никто не решает
 * (каждая попытка сдана или её deadline_at прошёл). Попытка без deadline_at (такой у домашки не бывает) не держит.
 */
export function releaseDue(
  l: { starts_until: string; closed_at: string | null; results_sent_at: string | null },
  attempts: Array<{ finished_at: string | null; deadline_at: string | null }>,
  now: Date,
): boolean {
  if (l.results_sent_at) return false;
  if (l.closed_at) return true;
  const t = now.getTime();
  if (t < msOr(l.starts_until, Infinity)) return false;
  return attempts.every((a) => !!a.finished_at || msOr(a.deadline_at, -Infinity) <= t);
}

/**
 * Какое напоминание пора разослать (одно за раз; отметку remind_*_at ставит вызывающий атомарно).
 * close — за час до конца срока, если срок не короче 2 часов. open — с начала срока, если начало позже запуска
 * больше чем на минуту; пропущенное (расписание стояло) не шлётся, когда уже пора «скоро конец» или оно отправлено.
 */
export function reminderDue(
  l: { created_at: string; opens_at: string; starts_until: string; remind_open_at: string | null; remind_close_at: string | null },
  now: Date,
): 'open' | 'close' | null {
  const t = now.getTime();
  const opens = msOr(l.opens_at, NaN), until = msOr(l.starts_until, NaN), created = msOr(l.created_at, NaN);
  if (Number.isNaN(opens) || Number.isNaN(until) || t < opens || t >= until) return null;
  const closeWanted = until - opens >= HOMEWORK_REMIND_CLOSE_MIN_SPAN_MS;
  const closeTime = closeWanted && t >= until - HOMEWORK_REMIND_CLOSE_BEFORE_MS;
  if (closeTime) return l.remind_close_at ? null : 'close';
  if (!l.remind_open_at && !l.remind_close_at && !Number.isNaN(created) && opens - created > HOMEWORK_REMIND_OPEN_MIN_LEAD_MS) return 'open';
  return null;
}

/** Кому напоминать: приглашённые и записавшиеся (exam_invites), у кого нет попытки; по одному разу на аккаунт */
export function reminderTargets(invites: Array<{ tg_user_id: string | number }>, attempts: Array<{ tg_user_id: string | number }>): string[] {
  const started = new Set(attempts.map((a) => String(a.tg_user_id)));
  const out: string[] = [];
  for (const i of invites) {
    const id = String(i.tg_user_id);
    if (started.has(id) || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

/** '2026-12-12T10:00:00Z' → '12.12 15:00' (Душанбе, UTC+5) */
export function homeworkWhen(iso: string): string {
  const d = new Date(Date.parse(iso) + HOMEWORK_TZ_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** subject — уже очищен tgPlain (parse_mode HTML) */
export interface HomeworkTextParams { subject: string; opensAt: string; startsUntil: string; minutes: number }

/** Приглашение на домашку (кнопка — LINK_SEND_BUTTON со ссылкой на бота), на языке прошлой попытки ученика */
export function homeworkInviteText(lang: 'ru' | 'tg', p: HomeworkTextParams): string {
  const from = homeworkWhen(p.opensAt), to = homeworkWhen(p.startsUntil);
  return examLang(lang) === 'tg'
    ? `📝 <b>Вазифаи хонагӣ: ${p.subject}</b>\nАз ${from} то ${to} (вақти Душанбе), барои билет ${p.minutes} дақиқа.\nДар ин мӯҳлат ҳар вақте ки хоҳед, «Войти в билет»-ро пахш кунед ва билетро оғоз кунед.`
    : `📝 <b>Домашка: ${p.subject}</b>\nС ${from} до ${to} (время Душанбе), на билет ${p.minutes} минут.\nВ любое время в этот срок нажмите «Войти в билет» и начните билет.`;
}

/** Напоминание тем, кто ещё не начал: open — срок начался, close — до конца срока час */
export function homeworkReminderText(lang: 'ru' | 'tg', kind: 'open' | 'close', p: HomeworkTextParams): string {
  const to = homeworkWhen(p.startsUntil);
  if (examLang(lang) === 'tg') {
    return kind === 'open'
      ? `🔔 <b>Вазифаи хонагӣ кушода шуд: ${p.subject}</b>\nБилетро то ${to} оғоз кардан мумкин аст, барои билет ${p.minutes} дақиқа.`
      : `⏰ <b>Вазифаи хонагӣ: ${p.subject}</b>\nШумо ҳанӯз билетро оғоз накардаед. То анҷоми мӯҳлат 1 соат монд: билетро то ${to} оғоз кунед, барои билет ${p.minutes} дақиқа.`;
  }
  return kind === 'open'
    ? `🔔 <b>Домашка открылась: ${p.subject}</b>\nНачать билет можно до ${to}, на билет ${p.minutes} минут.`
    : `⏰ <b>Домашка: ${p.subject}</b>\nВы ещё не начали билет. До конца срока остался час: начните до ${to}, на билет ${p.minutes} минут.`;
}

/** Первая строка итогов домашки (дальше — reviewLines и кнопка разбора) */
export function homeworkResultText(lang: 'ru' | 'tg', p: { subject: string; score: number; max: number }): string {
  return examLang(lang) === 'tg'
    ? `🏁 <b>Натиҷаҳои вазифаи хонагӣ: ${p.subject}</b>\nШумо ${p.score} аз ${p.max} гирифтед. Шарҳ:`
    : `🏁 <b>Итоги домашки: ${p.subject}</b>\nВы набрали ${p.score} из ${p.max}. Разбор:`;
}
