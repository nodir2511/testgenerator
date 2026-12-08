// Сторож страницы билета: собирает сигналы телефона (скрыта, без фокуса, Telegram свёрнут, окно уменьшено)
// и решает, когда сообщать серверу об уходе и возвращении. Без React и браузера: часы и состояние страницы передаются снаружи.
import { applyFocusSignal, isAway, NO_FOCUS_FLAGS, type AwayReporter, type FocusFlags, type FocusSignal } from './awayReporter';

/**
 * Таймер страницы срабатывает раз в секунду. Промежуток больше этого — телефон останавливал страницу («заморозил» в фоне).
 * iPhone делает так, когда Telegram свернули, и часто не успевает сообщить странице об уходе: события «скрыта / видна»
 * приходят уже после возвращения, и уход выглядел бы секундным. Поэтому время заморозки само считается уходом.
 */
export const FREEZE_MS = 5000;
/** «Тихие» секунды: после перехода в полный экран и после заморозки сигналы «скрыта», «без фокуса», «свёрнут» не считаются сразу */
export const QUIET_MS = 2500;
/** После заморозки сигнал связи ждёт, пока дойдёт сообщение об уходе, но не дольше этого */
export const PING_HOLD_MS = 8000;

/** Короткие имена сигналов для журнала (exam_attempts.signals) */
const LOG_CODE: Partial<Record<FocusSignal, string>> = {
  hidden: 'vh', visible: 'vv', blur: 'bl', focus: 'fo', inactive: 'ti', active: 'ta', small: 'sm', full: 'fu',
};

export interface FocusWatchDeps {
  reporter: AwayReporter;
  now: () => number;
  /** Состояние страницы прямо сейчас: при открытии билета и для сверки после «тихих» секунд */
  isHidden: () => boolean;
  hasFocus: () => boolean;
  /** Мини-приложение Telegram сейчас свёрнуто (Telegram этого не сообщает — false) */
  isInactive: () => boolean;
  /** Запись в журнал сигналов */
  log?: (code: string, ...n: number[]) => void;
  /** Ученик ушёл или вернулся, либо засчитан пропущенный уход: страница перерисует предупреждение */
  onChange?: () => void;
}

export interface FocusWatch {
  /** Событие страницы или Telegram (уменьшенное окно сообщается через size) */
  signal(s: Exclude<FocusSignal, 'small' | 'full'>): void;
  /** Раз в секунду и перед сигналом связи: заморозка и сверка после «тихих» секунд. Возвращает, сколько мс страница стояла (0 — не стояла) */
  tick(): number;
  /** Начать «тихие» секунды (переход в полный экран на миг отнимает у страницы фокус) */
  quiet(): void;
  /** Окно Telegram меньше, чем было (плавающее окно, экран пополам), или снова развёрнуто */
  size(small: boolean): void;
  /** Сигнал связи пока отправлять нельзя: после заморозки сначала должен дойти уход, иначе сервер посчитал бы то же время ещё и разрывом связи */
  pingHeld(): boolean;
  /** Сообщение об уходе дошло — сигнал связи можно отправлять */
  release(): void;
  stop(): void;
  readonly count: number;
  readonly small: boolean;
  readonly away: boolean;
}

export function createFocusWatch(d: FocusWatchDeps): FocusWatch {
  const { reporter, now } = d;
  const log = d.log ?? (() => undefined);
  let flags: FocusFlags = { ...NO_FOCUS_FLAGS, hidden: d.isHidden() };
  let lastTick = now();
  let quietUntil = 0;
  let holdUntil = 0;
  let stopped = false;
  // Сигналы, пришедшие в «тихие» секунды: когда секунды кончатся, сверим с настоящим состоянием страницы
  const swallowed = new Set<'hidden' | 'inactive'>();

  // Билет открыт: страница скрыта — уход идёт с этого момента, иначе «я на странице» (закроет уход, оставшийся от прошлого открытия)
  if (isAway(flags)) reporter.leave(lastTick); else reporter.arrive();

  const apply = (s: FocusSignal) => {
    const was = isAway(flags);
    flags = applyFocusSignal(flags, s);
    // Страница снова видна и фокус уже у неё: отдельное событие focus приходит не во всех приложениях
    if ((s === 'visible' || s === 'active') && d.hasFocus()) flags = applyFocusSignal(flags, 'focus');
    const away = isAway(flags);
    if (away === was) return;
    if (away) reporter.leave(now()); else reporter.back(now());
    d.onChange?.();
  };

  /** Сколько страница стояла с прошлой проверки; больше FREEZE_MS без записанного ухода — засчитываем это время уходом */
  const freeze = (): number => {
    const t = now();
    const gap = t - lastTick;
    lastTick = t;
    if (gap <= FREEZE_MS) return 0;
    log('fz', gap);
    if (!isAway(flags)) {
      // Телефон сейчас досылает события «скрыта / видна» из прошлого — это тот же уход, второй раз не считаем
      quietUntil = Math.max(quietUntil, t + QUIET_MS);
      // Сигнал связи придержан раньше, чем уход начнёт отправляться: отправка стартует прямо внутри missed
      holdUntil = t + PING_HOLD_MS;
      reporter.missed(gap);
      d.onChange?.();
    }
    return gap;
  };

  /** «Тихие» секунды кончились: если страница до сих пор скрыта или Telegram свёрнут — это был настоящий уход */
  const resync = () => {
    if (swallowed.size === 0 || now() < quietUntil) return;
    const had = new Set(swallowed);
    swallowed.clear();
    if (had.has('hidden') && d.isHidden()) apply('hidden');
    if (had.has('inactive') && d.isInactive()) apply('inactive');
  };

  return {
    signal(s) {
      if (stopped) return;
      freeze();
      const code = LOG_CODE[s];
      if ((s === 'hidden' || s === 'blur' || s === 'inactive') && now() < quietUntil) {
        if (s !== 'blur') swallowed.add(s);
        if (code) log(`x${code}`);
        return;
      }
      if (code) log(code);
      apply(s);
    },
    tick() {
      if (stopped) return 0;
      const gap = freeze();
      resync();
      return gap;
    },
    quiet() { quietUntil = Math.max(quietUntil, now() + QUIET_MS); },
    size(small) {
      if (stopped || flags.small === small) return;
      freeze();
      log(small ? 'sm' : 'fu');
      apply(small ? 'small' : 'full');
    },
    pingHeld() { return now() < holdUntil; },
    release() { holdUntil = 0; },
    stop() { stopped = true; swallowed.clear(); },
    get count() { return reporter.count; },
    get small() { return flags.small; },
    get away() { return isAway(flags); },
  };
}
