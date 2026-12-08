// Экран не гаснет, пока ученик проходит билет (Screen Wake Lock). Без React и браузера: телефон передаётся снаружи.

export interface WakeSentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', cb: () => void): void;
}
export interface WakeLockApi { request(type: 'screen'): Promise<WakeSentinel> }

export interface KeepAwake {
  /** Взять удержание экрана, если его сейчас нет. Вызывать в начале билета, при возвращении на страницу и при нажатии */
  refresh(): void;
  /** Билет закончен: отпустить экран и больше не удерживать */
  stop(): void;
  /** Экран сейчас удержан */
  readonly active: boolean;
}

/**
 * Телефон сам снимает удержание, когда страницу сворачивают, и не выдаёт его скрытой странице — поэтому после
 * возвращения его берут заново. Отказ (нет такой возможности, режим экономии заряда) билету не мешает: экран
 * просто гаснет как обычно, а следующая попытка — при следующем вызове refresh.
 */
export function createKeepAwake(api: WakeLockApi | undefined, isVisible: () => boolean): KeepAwake {
  let sentinel: WakeSentinel | null = null;
  let pending = false;
  let stopped = false;

  const release = (s: WakeSentinel) => { void s.release().catch(() => undefined); };

  return {
    refresh() {
      if (stopped || !api || sentinel || pending || !isVisible()) return;
      pending = true;
      api.request('screen').then((s) => {
        pending = false;
        if (stopped) { release(s); return; }
        sentinel = s;
        s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
      }, () => { pending = false; });
    },
    stop() {
      stopped = true;
      const s = sentinel;
      sentinel = null;
      if (s) release(s);
    },
    get active() { return sentinel !== null; },
  };
}
