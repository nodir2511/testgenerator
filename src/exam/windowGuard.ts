// Размер окна Telegram на странице билета. Плавающее окно и экран пополам (Android) оставляют страницу «видимой» и
// «в фокусе» — единственное, что замечает страница, это размер: окно стало меньше, чем было на этом же телефоне.
// Здесь только расчёты, без браузера: замеры и хранилище передаются снаружи.
import { isPhonePlatform } from '../../supabase/functions/_shared/exam';

/** Замер окна: ширина и высота области страницы и поворот экрана (0, 90, 180, 270; null — телефон не сообщает) */
export interface WinSample { w: number; h: number; angle: number | null }
/** Наибольший размер окна, который видели в каждой ориентации: ключ ориентации → [ширина, высота] */
export type WinMax = Record<string, [number, number]>;

/** Окно уже этой доли наибольшей ширины — уменьшено */
export const WIN_WIDTH_MIN = 0.92;
/**
 * По высоте запас больше: выход из полного экрана Telegram возвращает шапку и строку состояния (около 100 точек),
 * и это не уменьшение. Уменьшено — когда высота упала больше чем на эту долю и больше чем на столько точек.
 */
export const WIN_HEIGHT_DROP = 0.2;
export const WIN_HEIGHT_DROP_PX = 140;
/** Размер должен простоять столько без изменений: кадры анимации и поворота не считаются */
export const WIN_SETTLE_MS = 900;
/** Короткая сторона экрана телефона (в точках страницы); больше — планшет или раскрытый складной телефон */
export const PHONE_SIDE_MAX = 500;
const SIDE_MIN = 100; // меньше — страница ещё не размечена или скрыта
const SIDE_MAX = 20_000;

const valid = (s: WinSample): boolean => Number.isFinite(s.w) && Number.isFinite(s.h) && s.w >= SIDE_MIN && s.h >= SIDE_MIN;

/**
 * Ключ ориентации — по повороту телефона, а не по форме окна: широкое плавающее окно на вертикальном телефоне
 * осталось бы «вертикальным» и сравнивалось бы с прежним размером. Поворот неизвестен — по форме окна.
 */
export function orientKey(s: WinSample): string {
  if (s.angle === null || !Number.isFinite(s.angle)) return s.w > s.h ? 'w' : 't';
  return ((s.angle % 180) + 180) % 180 === 0 ? 'p' : 'l';
}

/** Форма окна соответствует повороту: вертикально — высокое, горизонтально — широкое. Кадр посреди поворота не соответствует */
const shapeFits = (key: string, s: WinSample): boolean => (key === 'p' ? s.h >= s.w : key === 'l' ? s.w >= s.h : true);

/** Запомнить замер, если он больше прежнего наибольшего. Ничего не выросло — возвращается тот же объект */
export function growMax(max: WinMax, s: WinSample): WinMax {
  if (!valid(s)) return max;
  const key = orientKey(s);
  if (!shapeFits(key, s)) return max;
  const old = max[key];
  const w = Math.max(old?.[0] ?? 0, Math.round(s.w)), h = Math.max(old?.[1] ?? 0, Math.round(s.h));
  if (old && old[0] === w && old[1] === h) return max;
  return { ...max, [key]: [w, h] };
}

/** Окно меньше, чем было в этой же ориентации: заметно уже или намного ниже */
export function isSmall(max: WinMax, s: WinSample): boolean {
  if (!valid(s)) return false;
  const m = max[orientKey(s)];
  if (!m) return false;
  return s.w < m[0] * WIN_WIDTH_MIN || m[1] - s.h > Math.max(m[1] * WIN_HEIGHT_DROP, WIN_HEIGHT_DROP_PX);
}

/**
 * Правило действует только на телефоне: приложение Telegram для Android или iOS и экран размером с телефон.
 * На планшете, раскрытом складном телефоне и компьютере мини-приложение и так занимает часть экрана, а окно меняют свободно.
 */
export function guardApplies(platform: string | null | undefined, screenW: number, screenH: number): boolean {
  if (!isPhonePlatform(platform)) return false;
  const side = Math.min(screenW, screenH);
  return Number.isFinite(side) && side > 0 && side <= PHONE_SIDE_MAX;
}

export interface WindowGuard {
  /**
   * Новый замер. true — устоявшийся размер изменился: стоит перечитать small, max и size.
   * applies — действует ли правило на этом экране сейчас (guardApplies). Не действует (складной телефон раскрыт) —
   * замер наибольшим не становится и окно уменьшенным не считается: иначе после складывания внешний экран
   * выглядел бы «уменьшенным окном» рядом с размером большого.
   */
  sample(s: WinSample, now: number, applies?: boolean): boolean;
  readonly small: boolean;
  readonly max: WinMax;
  /** Последний устоявшийся замер */
  readonly size: WinSample | null;
}

/** Сторож размера: ждёт, пока размер устоится, помнит наибольший и говорит, уменьшено ли окно. initial — что запомнили раньше (зал ожидания, прошлая загрузка страницы) */
export function createWindowGuard(initial: WinMax = {}, settleMs = WIN_SETTLE_MS): WindowGuard {
  let max = initial;
  let small = false;
  let pending: (WinSample & { at: number }) | null = null;
  let settled: WinSample | null = null;
  let settledApplies = true;
  const same = (a: WinSample | null, b: WinSample) => !!a && a.w === b.w && a.h === b.h && a.angle === b.angle;
  return {
    sample(s, now, applies = true) {
      if (!valid(s)) return false;
      if (!same(pending, s)) { pending = { ...s, at: now }; return false; }
      if (now - (pending?.at ?? now) < settleMs || (same(settled, s) && settledApplies === applies)) return false;
      settled = { w: s.w, h: s.h, angle: s.angle };
      settledApplies = applies;
      if (applies) max = growMax(max, s);
      small = applies && isSmall(max, s);
      return true;
    },
    get small() { return small; },
    get max() { return max; },
    get size() { return settled; },
  };
}

// ---------------- Память между перезагрузками страницы ----------------

const STORE_KEY = 'exam-win';
export interface WinStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

/**
 * Наибольший размер хранится на телефоне: перезагрузка страницы в уменьшенном окне его не сбрасывает.
 * Привязан к коду билета и к «эпохе» — числу возвращений в билет (exam_attempts.away_base_count): преподаватель
 * вернул ученика кнопкой «Вернуть в билет» — замеры начинаются заново, ошибочное «уменьшено» не повторится.
 */
export function loadWinMax(storage: WinStorage | undefined, code: string, epoch: number): WinMax {
  try {
    const raw = storage?.getItem(STORE_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as { c?: unknown; e?: unknown; m?: unknown };
    if (v?.c !== code || v.e !== epoch || !v.m || typeof v.m !== 'object') return {};
    const out: WinMax = {};
    for (const [k, pair] of Object.entries(v.m as Record<string, unknown>)) {
      if (!/^[a-z]{1,4}$/.test(k) || !Array.isArray(pair) || pair.length !== 2) continue;
      const [w, h] = pair as unknown[];
      if (typeof w !== 'number' || typeof h !== 'number' || !(w >= SIDE_MIN && w <= SIDE_MAX && h >= SIDE_MIN && h <= SIDE_MAX)) continue;
      out[k] = [w, h];
    }
    return out;
  } catch { return {}; }
}

export function saveWinMax(storage: WinStorage | undefined, code: string, epoch: number, max: WinMax): void {
  try { storage?.setItem(STORE_KEY, JSON.stringify({ c: code, e: epoch, m: max })); } catch { /* хранилище закрыто: проживём до перезагрузки */ }
}

// ---------------- Замер для сервера ----------------

/** Что страница сообщает серверу о своём окне (exam_attempts.client_info): по нему преподаватель видит «окно уменьшено» и «окно меньше экрана» */
export interface WinSnapshot {
  w: number; h: number;
  /** Экран, как его сообщает телефон */
  sw: number; sh: number; dpr: number;
  /** Поворот экрана: 0, 90, 180, 270; −1 — неизвестен */
  a: number;
  /** Полный экран Telegram включён */
  fs: 0 | 1;
  /** Окно меньше, чем было */
  s: 0 | 1;
  /** Наибольший размер в этой ориентации (0 — ещё нет) */
  mw: number; mh: number;
  /** Номер замера: снимок, сделанный до сброса замера преподавателем, сервер не записывает (в попытке номер не хранится) */
  e: number;
}

export function winSnapshot(s: WinSample, screen: { sw: number; sh: number; dpr: number; fullscreen: boolean }, max: WinMax, small: boolean, epoch = 0): WinSnapshot {
  const int = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(SIDE_MAX, Math.round(n))) : 0);
  const m = max[orientKey(s)];
  return {
    w: int(s.w), h: int(s.h), sw: int(screen.sw), sh: int(screen.sh),
    dpr: Number.isFinite(screen.dpr) ? Math.round(Math.max(0, Math.min(10, screen.dpr)) * 100) / 100 : 0,
    a: s.angle === null || !Number.isFinite(s.angle) ? -1 : ((Math.round(s.angle) % 360) + 360) % 360,
    fs: screen.fullscreen ? 1 : 0, s: small ? 1 : 0,
    mw: int(m?.[0] ?? 0), mh: int(m?.[1] ?? 0),
    e: Number.isFinite(epoch) && epoch > 0 ? Math.floor(epoch) : 0,
  };
}
