import { loadTelegramScript } from '../tg/telegramScript';
import { FN_REGION } from '../lib/fnRegion';
import { serverOffset } from './examLogic';
import type { Answer, Answers, ExamQ, Lang, ReviewItem } from './examLogic';
import type { SignalEvent } from './signalLog';
import type { WinSnapshot } from './windowGuard';

// Клиент Edge Function tg-exam (действия ученика). Подлинность — подпись initData в заголовке.

export interface TgWebApp {
  initData: string;
  ready(): void;
  expand(): void;
  colorScheme?: 'light' | 'dark';
  /** android, ios, tdesktop, macos, web, weba, webk… — что сообщает приложение Telegram */
  platform?: string;
  onEvent?(e: string, cb: () => void): void;
  offEvent?(e: string, cb: () => void): void;
  HapticFeedback?: { notificationOccurred(s: string): void };
  // Полный экран, подтверждение закрытия и жест «смахнуть вниз» — есть не во всех версиях Telegram
  isVersionAtLeast?(v: string): boolean;
  isFullscreen?: boolean;
  /** Мини-приложение сейчас на экране (Telegram 8.0+); false — свёрнуто */
  isActive?: boolean;
  requestFullscreen?(): void;
  exitFullscreen?(): void;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  disableVerticalSwipes?(): void;
  enableVerticalSwipes?(): void;
}
export const tgApp = (): TgWebApp | undefined => (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;

/** Telegram иногда внедряет initData с задержкой в несколько миллисекунд */
export async function waitTelegram(maxWaitMs = 800): Promise<TgWebApp | undefined> {
  await loadTelegramScript();
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const app = tgApp();
    if (app?.initData) return app;
    await new Promise((r) => setTimeout(r, 60));
  }
  return tgApp();
}

export class ExamApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
  /** Нет связи или сбой сервера: ответ можно повторить */
  get retryable() { return this.status === 0 || this.status >= 500; }
}

/** Сервер не отдаёт идущий билет этому устройству: открыт на другом или разрешён только с телефона */
export const isBlockedError = (e: unknown): boolean =>
  e instanceof ExamApiError && (e.code === 'other_device' || e.code === 'phone_only');

// Функции выполняются в регионе базы (Сеул): иначе каждый запрос к базе идёт через полмира. Параметр, а не заголовок x-region: он не вызывает CORS-предпроверку
const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/tg-exam?forceFunctionRegion=${FN_REGION}`;

/** Смещение часов сервера относительно телефона (мс); null — сервер ещё не ответил со своим временем. Обновляется с каждым ответом. */
let serverOffsetMs: number | null = null;
export const getServerOffset = (): number | null => serverOffsetMs;

const DEVICE_KEY = 'exam-device';
let memoryDevice = '';
/**
 * Метка этого устройства: случайная строка, один раз созданная и сохранённая на телефоне. Идущий билет сервер
 * привязывает к первой метке и с другого устройства его не отдаёт. Хранилище недоступно — метка живёт, пока
 * открыта страница (после перезахода преподавателю придётся разрешить вход).
 */
export function deviceId(): string {
  if (memoryDevice) return memoryDevice;
  try { memoryDevice = window.localStorage.getItem(DEVICE_KEY) ?? ''; } catch { /* хранилище закрыто */ }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(memoryDevice)) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    memoryDevice = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    try { window.localStorage.setItem(DEVICE_KEY, memoryDevice); } catch { /* останется в памяти страницы */ }
  }
  return memoryDevice;
}

/**
 * Замер окна Telegram (зал ожидания и билет обновляют его, когда размер устоялся): едет с каждым запросом, сервер
 * пишет его в попытку — преподаватель видит «окно уменьшено» и «окно меньше экрана». null — замера ещё нет.
 */
let winSnapshot: WinSnapshot | null = null;
export const setWinSnapshot = (w: WinSnapshot | null): void => { winSnapshot = w; };

/** keepalive — запрос должен уйти, даже если страницу тут же свернули или закрыли (сообщение об уходе) */
export async function examApi<T>(action: string, body: Record<string, unknown> = {}, opts: { keepalive?: boolean } = {}): Promise<T> {
  let res: Response;
  const sentAt = Date.now();
  try {
    res = await fetch(FN_URL, {
      method: 'POST',
      keepalive: opts.keepalive === true,
      // text/plain и подпись в теле: «простой» запрос, браузер не делает CORS-предпроверку (лишний круг до сервера)
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      // device и platform — для защиты идущего билета: одно устройство и «только с телефона»
      body: JSON.stringify({ action, ...body, device: deviceId(), platform: tgApp()?.platform ?? '', ...(winSnapshot ? { win: winSnapshot } : {}), initData: tgApp()?.initData ?? '' }),
    });
  } catch {
    throw new ExamApiError('network', 'Нет связи с сервером. Проверьте интернет.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (typeof data.now === 'number') serverOffsetMs = serverOffset(data.now, sentAt, Date.now());
  if (!res.ok) throw new ExamApiError(data.error || 'error', data.message || (typeof data.error === 'string' ? data.error : '') || `Ошибка ${res.status}`, res.status);
  return data as T;
}

/**
 * minutes — null, пока преподаватель не назначил время (зал ожидания). mode — «В классе» или «Домашка»; у домашки
 * homework — срок (ISO): с opensAt можно начать билет до startsUntil, на билет minutes минут
 */
export interface ViewBase {
  now?: number; title: string; subject: string; minutes: number | null; lang: Lang;
  mode: 'class' | 'homework';
  homework?: { opensAt: string; startsUntil: string; minutes: number };
}
/** Правило о выходах: включено ли (галочка преподавателя), пороги и сколько уже израсходовано (выходов и мс вне страницы) */
export interface AwayRules { strict: boolean; maxCount: number; maxMs: number; count: number; ms: number }
export type OpenResponse =
  // new: попытки ещё нет; session — идёт ли уже сессия класса (тогда remainingMs — сколько осталось)
  | (ViewBase & { state: 'new'; session?: 'waiting' | 'running'; remainingMs?: number })
  // Домашка в сроке, попытки нет: имя и язык — из записи или приглашения, для подстановки в форму
  | (ViewBase & { state: 'new'; session: 'homework'; studentName?: string; lang?: Lang })
  // Домашка до начала срока: registered — ученик уже записался (или приглашён)
  | (ViewBase & { state: 'scheduled'; registered: boolean; studentName?: string; lang?: Lang })
  // late — запуск открыт, но преподаватель закрыл вход после начала; over — срок домашки кончился, попытки не было
  | (ViewBase & { state: 'closed'; late?: boolean; over?: boolean })
  // awayClosed — билет закрыло правило о выходах; canReturn — сессия ещё идёт, преподаватель может вернуть в билет.
  // pending — домашка, итоги ещё не выданы: баллов нет (null), «Работа принята»
  | (ViewBase & { state: 'finished'; attempt: { score: number | null; max: number | null; pending?: boolean; review: boolean; awayClosed?: boolean; canReturn?: boolean } })
  // зал ожидания и отсчёт: вопросов нет, только номер варианта (и время старта)
  | (ViewBase & { state: 'waiting'; attempt: { ticketNumber: number | null } })
  | (ViewBase & { state: 'countdown'; attempt: { ticketNumber: number | null; startsAt: string; awayStrict?: boolean } })
  // winEpoch — номер замера окна: меняется, когда преподаватель возвращает ученика в билет или сбрасывает замер
  | (ViewBase & { state: 'running'; attempt: { ticketNumber: number | null; deadline: string; questions: ExamQ[]; answers: Answers; away?: AwayRules; noBack?: boolean; pos?: number; studentName?: string; winEpoch?: number; burned?: string[]; flagged?: boolean } });

export type LobbyResponse = Extract<OpenResponse, { state: 'waiting' | 'countdown' }>;

export const apiOpen =(code: string) => examApi<OpenResponse>('open', { code });
export const apiStart = (code: string, name: string, lang: Lang = 'ru') => examApi<OpenResponse>('start', { code, name, lang });
/** Запись на домашку до начала срока: ответ — scheduled с registered: true */
export const apiRegister = (code: string, name: string, lang: Lang) => examApi<OpenResponse>('register', { code, name, lang });
export const apiSave = (code: string, tqId: string, answer: Answer) =>
  // waiting — по часам сервера сессия ещё не началась (граница старта): ответ не записан, повторить
  examApi<{ ok: boolean; state?: 'new' | 'closed' | 'finished' | 'waiting'; now?: number }>('save', { code, tqId, answer });
/** Ученик ушёл со страницы билета (away) или вернулся (ms — сколько его не было по часам телефона) */
export const apiFocus = (code: string, away: boolean, ms?: number, q?: string) =>
  // closed — этим выходом правило закрыло билет; away — счётчики правила после этого сообщения; burned — сгоревшие
  // вопросы (q — вопрос на экране в момент ухода: при правиле о выходах он сгорает)
  examApi<{ ok: boolean; closed?: boolean; away?: AwayRules; burned?: string[] }>('focus', { code, away, ...(ms == null ? {} : { ms }), ...(q ? { q } : {}) }, { keepalive: true });
/** Ученик перешёл к вопросу с номером pos (с нуля, по порядку в билете): в режиме «без возврата» сервер закрывает прошлые */
// В режиме «без возврата» ответ несёт сам вопрос (question) и его номер в билете (index): раньше его на телефоне не было
export const apiAdvance = (code: string, pos: number) => examApi<{ ok: boolean; pos?: number; index?: number; question?: ExamQ | null }>('advance', { code, pos });
/**
 * Сигнал связи: страница билета открыта и на связи (раз в EXAM_PING_MS). events — очередная пачка журнала сигналов
 * телефона. В ответе winEpoch — номер замера окна: изменился — преподаватель сбросил замер, страница начинает его заново
 */
export const apiPing = (code: string, events?: SignalEvent[]) => examApi<{ ok: boolean; winEpoch?: number }>('ping', { code, ...(events?.length ? { events } : {}) });
/** Попытка скопировать текст билета: преподаватель видит счётчик */
export const apiCopy = (code: string) => examApi<{ ok: boolean }>('copy', { code }, { keepalive: true });
/** pending — домашка, итоги ещё не выданы: баллы null, придут в бот, когда закончат все */
export type SubmitResult = { score: number | null; max: number | null; pending?: boolean; now?: number };
export const apiSubmit =(code: string) => examApi<SubmitResult>('submit', { code });
export const apiReview = (code: string) => examApi<{ questions: ReviewItem[] }>('review', { code });
/** «Сообщить об ошибке» в вопросе из разбора */
export const apiReport = (code: string, tqId: string, message: string) => examApi<{ ok: boolean }>('report', { code, tqId, message });
