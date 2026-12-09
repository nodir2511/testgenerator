// Съёмка в камере: что происходит со снимком после нажатия (чистая логика, проверяется тестами).
// Камера (Camera.tsx) только показывает то, что здесь решено; состояние держит QueueCapture.
import type { Answers } from '../../../supabase/functions/_shared/omrScore';
import type { KeySource } from './Review';

/** aim — видео живое; reading — снимок читается; ask — учитель отвечает на вопросы по снимку; saving — лист уходит на сервер; result — кадр замер с баллом и стоит, пока не положат другой лист или не коснутся кадра; failed — сохранить не удалось */
export type Phase = 'aim' | 'reading' | 'ask' | 'saving' | 'result' | 'failed';
/** n — номер работы в съёмке; у листа с вопросами он выдаётся при сохранении (до того 0): выброшенный снимок не оставляет дыры в номерах */
export interface ShotInfo { n: number; ticket: number | null; print: string }
export interface SavedRef { id: string; n: number; ticket: number; score: number; max: number }

export interface Session {
  phase: Phase;
  /** Снимок на замершем кадре */
  shot: ShotInfo | null;
  /** result: сохранённая работа */
  saved: SavedRef | null;
  /** failed: текст ошибки */
  note: string;
  /** Балл, посчитанный в телефоне, — сверить с ответом сервера */
  expect: number;
  /** Сервер посчитал другой балл: ключ набора изменился после загрузки */
  keyChanged: boolean;
  /** Сколько проб подряд в кадре другой лист */
  away: number;
  /** Сколько проб подряд листа в кадре нет (не больше AWAY_PROBES) */
  gone: number;
  /** Лист убирали, и в кадре снова лист, похожий на снятый: тот же или почти такая же работа — на кадре подсказка, как её снять */
  back: boolean;
  /** Последняя сохранённая работа — строка под живым кадром, пока не принят следующий лист */
  last: SavedRef | null;
  /** Отпечаток прошлого принятого снимка: автоснимок того же листа ничего не делает */
  lastPrint: string;
  /** Растёт, когда лист сменили, не убирая из кадра: автоснимок взводится заново */
  arm: number;
}

export const SESSION_START: Session = { phase: 'aim', shot: null, saved: null, note: '', expect: 0, keyChanged: false, away: 0, gone: 0, back: false, last: null, lastPrint: '', arm: 0 };
/** Столько проб подряд с другим листом — и кадр отмирает; столько же проб без листа — лист убрали */
export const AWAY_PROBES = 2;
/** Под итогом на замершем кадре, когда лист убирали и положили похожий (одна строка и на телефоне, повёрнутом набок) */
export const ALIKE_HINT = 'Это другая работа? Нажмите кнопку съёмки';

export type SessionEvent =
  | { type: 'shoot' }
  | { type: 'unread' }
  | { type: 'ignored' }
  | { type: 'clean'; shot: ShotInfo; expect: number }
  | { type: 'ask'; print: string }
  | { type: 'answered'; n: number; ticket: number; expect: number }
  | { type: 'skip' }
  | { type: 'saved'; id: string; score: number; max: number }
  | { type: 'saveFailed'; note: string }
  | { type: 'retry' }
  | { type: 'retake' }
  | { type: 'tap' }
  | { type: 'probe'; seen: 'same' | 'other' | 'none' }
  | { type: 'undone'; id: string }
  | { type: 'closed' };

const live = (s: Session): Session => ({ ...s, phase: 'aim', shot: null, saved: null, note: '', away: 0, gone: 0, back: false });

/** Событие, которому в этой фазе не место (запоздалый ответ сервера, двойное нажатие), возвращает то же состояние */
export function step(s: Session, e: SessionEvent): Session {
  switch (e.type) {
    case 'shoot':
      return s.phase === 'aim' || s.phase === 'result' ? { ...live(s), phase: 'reading' } : s;
    case 'unread':
    case 'ignored':
      return s.phase === 'reading' ? live(s) : s;
    case 'clean':
      return s.phase === 'reading' ? { ...s, phase: 'saving', shot: e.shot, expect: e.expect, keyChanged: false, lastPrint: e.shot.print, last: null } : s;
    case 'ask':
      return s.phase === 'reading' ? { ...s, phase: 'ask', shot: { n: 0, ticket: null, print: e.print }, lastPrint: e.print, last: null } : s;
    case 'answered':
      return s.phase === 'ask' && s.shot ? { ...s, phase: 'saving', shot: { ...s.shot, n: e.n, ticket: e.ticket }, expect: e.expect, keyChanged: false } : s;
    case 'skip':
      // «Не сохранять»: лист ещё под камерой, отпечаток остаётся — сам он снова не снимется
      return s.phase === 'ask' ? live(s) : s;
    case 'saved': {
      if (s.phase !== 'saving' || !s.shot || s.shot.ticket === null) return s;
      const saved: SavedRef = { id: e.id, n: s.shot.n, ticket: s.shot.ticket, score: e.score, max: e.max };
      return { ...s, phase: 'result', saved, last: saved, keyChanged: e.score !== s.expect, away: 0 };
    }
    case 'saveFailed':
      return s.phase === 'saving' ? { ...s, phase: 'failed', note: e.note } : s;
    case 'retry':
      return s.phase === 'failed' ? { ...s, phase: 'saving', note: '' } : s;
    case 'retake':
      // Снимок выброшен; автоснимок взводится заново — тот же лист переснимется, как только его подержат ровно
      return s.phase === 'failed' || s.phase === 'ask' ? { ...live(s), lastPrint: '', arm: s.arm + 1 } : s;
    case 'tap':
      return s.phase === 'result' ? live(s) : s;
    case 'probe': {
      if (s.phase !== 'result') return s;
      // Листа нет или он тот же: кадр с итогом стоит — учитель отмечает на листе ошибки. Счёт «другого листа» начинается заново
      if (e.seen !== 'other') {
        const gone = e.seen === 'none' ? Math.min(AWAY_PROBES, s.gone + 1) : 0;
        // Проба уменьшенного кадра не отличит прежний лист от почти такой же работы: кадр не трогаем, но подсказываем
        const back = e.seen === 'none' ? s.back && gone < AWAY_PROBES : s.back || s.gone >= AWAY_PROBES;
        return s.away || gone !== s.gone || back !== s.back ? { ...s, away: 0, gone, back } : s;
      }
      const away = s.away + 1;
      if (away < AWAY_PROBES) return { ...s, away };
      // Положили следующий лист, не касаясь экрана: кадр оживает, автоснимок взводится
      return { ...live(s), arm: s.arm + 1 };
    }
    case 'undone': {
      if (s.saved?.id !== e.id && s.last?.id !== e.id) return s;
      const onScreen = s.phase === 'result' && s.saved?.id === e.id;
      return { ...(onScreen ? live(s) : s), saved: s.saved?.id === e.id ? null : s.saved, last: null, lastPrint: '' };
    }
    case 'closed':
      return { ...SESSION_START, arm: s.arm };
  }
}

export type Verdict = 'ignore' | 'ask' | 'clean';

/**
 * Что делать с прочитанным снимком. questions — сколько вопросов по нему набралось (questions.buildQuiz), повтор в их числе.
 * Тот же лист автоснимком сразу после прошлого снимка — ничего; есть вопросы — спросить; иначе сохранить.
 */
export function judge(o: { auto: boolean; print: string; lastPrint: string; questions: number }): Verdict {
  if (o.auto && o.print === o.lastPrint) return 'ignore';
  return o.questions ? 'ask' : 'clean';
}

/** Уже сохранённая за эту съёмку работа с тем же отпечатком листа */
export function twinOf<T extends { print?: string }>(prior: T[], print: string): T | null {
  return (print && prior.find((p) => p.print === print)) || null;
}

/** hint — строка под кнопками вместо обычной «Положите следующий лист…» */
export interface StillText { tone: 'busy' | 'ok' | 'warn' | 'error'; title: string; sub: string; locked: boolean; buttons: Array<'undo' | 'retry' | 'retake'>; hint?: string }

const about = (n: number, ticket: number | null) => `№ ${n}${ticket === null ? '' : ` · вариант ${ticket}`}`;

/** Что написать на замершем кадре; null — кадр живой, камера сама пишет «Читаю…» или идёт вопрос (его панель рисует хозяин камеры) */
export function stillText(s: Session): StillText | null {
  if (!s.shot) return null;
  const who = about(s.shot.n, s.shot.ticket);
  if (s.phase === 'saving') return { tone: 'busy', title: 'Сохраняю…', sub: who, locked: true, buttons: [] };
  if (s.phase === 'failed') return { tone: 'error', title: 'Не удалось сохранить', sub: s.note, locked: true, buttons: ['retry', 'retake'] };
  if (s.phase !== 'result' || !s.saved) return null;
  return {
    tone: s.keyChanged ? 'warn' : 'ok',
    title: `${s.saved.score} из ${s.saved.max}`,
    sub: s.keyChanged ? `${who} · ключ на сервере изменился, балл посчитан по нему` : who,
    locked: false,
    buttons: ['undo'],
    ...(s.back ? { hint: ALIKE_HINT } : {}),
  };
}

/** Строка о последней сохранённой работе под живым кадром */
export function footText(s: Session): { text: string; id: string } | null {
  if (!s.last || (s.phase !== 'aim' && s.phase !== 'reading')) return null;
  return { text: `№ ${s.last.n}: ${s.last.score} из ${s.last.max}`, id: s.last.id };
}

/** Снимок, который пропадёт, если закрыть камеру сейчас: сохранить не удалось */
export const unsaved = (s: Session): boolean => s.phase === 'failed';

/** Тело запроса check_save — одно для камеры и для экрана проверки. Ключ уходит только у своего ключа: у набора и ежедневного теста сервер берёт его из базы */
export function savePayload(src: Pick<KeySource, 'kind' | 'batchId' | 'comp' | 'keys' | 'dailyTestId' | 'sessionId'>, layout: string, ticket: number, answers: Answers, student = ''): Record<string, unknown> {
  if (src.kind === 'daily') return { dailyTestId: src.dailyTestId, sessionId: src.sessionId, ticketNumber: ticket, comp: src.comp, layout, student, answers };
  return { batchId: src.batchId, ticketNumber: ticket, comp: src.comp, layout, student, answers, ...(src.kind === 'custom' ? { key: src.keys[ticket] } : {}) };
}

/** Как назвать сохранённую работу в итоге съёмки и в Excel: имени пока нет — номер из камеры */
export const savedTitle = (d: { student: string; n?: number }): string => d.student || (d.n ? `№ ${d.n}` : 'Без имени');
