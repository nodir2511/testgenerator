import { describe, it, expect } from 'vitest';
import {
  createWindowGuard, growMax, guardApplies, isSmall, loadWinMax, orientKey, saveWinMax, winSnapshot,
  WIN_SETTLE_MS, type WinMax, type WinSample,
} from '../src/exam/windowGuard';

const P = (w: number, h: number): WinSample => ({ w, h, angle: 0 }); // телефон держат вертикально
const L = (w: number, h: number): WinSample => ({ w, h, angle: 90 }); // горизонтально
const KP = orientKey(P(384, 800));
const KL = orientKey(L(800, 384));

describe('окно Telegram: ориентация', () => {
  it('определяется поворотом телефона, а не формой окна: широкое плавающее окно на вертикальном телефоне — та же ориентация', () => {
    expect(orientKey(P(300, 250))).toBe(KP);
    expect(orientKey({ w: 384, h: 800, angle: 180 })).toBe(KP);
    expect(orientKey({ w: 800, h: 384, angle: 270 })).toBe(KL);
    expect(KL).not.toBe(KP);
  });
  it('телефон не сообщает поворот — по форме окна, иначе поворот выглядел бы уменьшением', () => {
    const tall = orientKey({ w: 384, h: 800, angle: null });
    const wide = orientKey({ w: 800, h: 384, angle: null });
    expect(tall).not.toBe(wide);
    expect([KP, KL]).not.toContain(tall);
    expect([KP, KL]).not.toContain(wide);
  });
});

describe('окно Telegram: сравнение с наибольшим размером', () => {
  const max = growMax({}, P(384, 800));
  it('плавающее окно: стало уже — уменьшено', () => {
    expect(isSmall(max, P(270, 500))).toBe(true);
    expect(isSmall(max, P(300, 250))).toBe(true); // широкое и низкое — тоже
  });
  it('экран пополам: ширина та же, высота намного меньше — уменьшено', () => {
    expect(isSmall(max, P(384, 400))).toBe(true);
    expect(isSmall(max, P(384, 560))).toBe(true);
  });
  it('выход из полного экрана Telegram (минус шапка и строка состояния) — не уменьшение', () => {
    expect(isSmall(max, P(384, 700))).toBe(false);
    expect(isSmall(max, P(384, 660))).toBe(false);
  });
  it('несколько точек разницы по ширине — не уменьшение', () => {
    expect(isSmall(max, P(370, 800))).toBe(false);
    expect(isSmall(max, P(384, 800))).toBe(false);
  });
  it('горизонтально шапка Telegram отнимает большую долю высоты — это тоже не уменьшение', () => {
    const m = growMax({}, L(800, 384));
    expect(isSmall(m, L(800, 300))).toBe(false);
    expect(isSmall(m, L(800, 200))).toBe(true);
    expect(isSmall(m, L(400, 384))).toBe(true); // экран пополам слева и справа
  });
  it('для ориентации, в которой окно ещё не видели, сравнивать не с чем', () => {
    expect(isSmall(max, L(300, 200))).toBe(false);
    expect(isSmall({}, P(100, 100))).toBe(false);
  });
});

describe('окно Telegram: наибольший размер', () => {
  it('только растёт, и у каждой ориентации он свой', () => {
    let m: WinMax = growMax({}, P(384, 720));
    m = growMax(m, P(384, 800)); // включился полный экран
    m = growMax(m, P(270, 500));
    m = growMax(m, L(800, 360));
    expect(m).toEqual({ [KP]: [384, 800], [KL]: [800, 360] });
  });
  it('ничего не выросло — возвращается тот же объект (не нужно сохранять заново)', () => {
    const m = growMax({}, P(384, 800));
    expect(growMax(m, P(384, 700))).toBe(m);
    expect(growMax(m, P(384, 800))).toBe(m);
  });
  it('кадр поворота «угол уже новый, окно ещё старой формы» наибольшим не становится', () => {
    const m = growMax({}, P(384, 800));
    expect(growMax(m, L(384, 800))).toBe(m); // горизонтально, а окно ещё высокое
    expect(growMax(m, P(800, 384))).toBe(m); // вертикально, а окно ещё широкое
  });
  it('нулевой и крошечный размер (страница ещё не размечена) не учитывается', () => {
    expect(growMax({}, P(0, 0))).toEqual({});
    expect(growMax({}, P(50, 80))).toEqual({});
    expect(isSmall(growMax({}, P(384, 800)), P(0, 0))).toBe(false);
  });
});

describe('окно Telegram: сторож размера', () => {
  const settle = (g: ReturnType<typeof createWindowGuard>, s: WinSample, at: number) => { g.sample(s, at); return g.sample(s, at + WIN_SETTLE_MS); };

  it('размер должен устояться: промежуточные кадры (анимация полного экрана) ничего не меняют', () => {
    const g = createWindowGuard();
    expect(g.sample(P(384, 720), 0)).toBe(false);
    expect(g.sample(P(384, 760), 300)).toBe(false);
    expect(g.sample(P(384, 800), 600)).toBe(false);
    expect(g.sample(P(384, 800), 600 + WIN_SETTLE_MS - 1)).toBe(false);
    expect(g.max).toEqual({});
    expect(g.sample(P(384, 800), 600 + WIN_SETTLE_MS)).toBe(true);
    expect(g.max).toEqual({ [KP]: [384, 800] });
    expect(g.small).toBe(false);
  });

  it('true — только когда устоявшийся размер изменился', () => {
    const g = createWindowGuard();
    expect(settle(g, P(384, 800), 0)).toBe(true);
    expect(g.sample(P(384, 800), 5000)).toBe(false);
    expect(g.sample(P(384, 800), 9000)).toBe(false);
    expect(settle(g, P(384, 700), 10_000)).toBe(true);
    expect(g.size).toEqual({ w: 384, h: 700, angle: 0 });
  });

  it('плавающее окно: после устоявшегося замера — «уменьшено»; развернули — снова нет', () => {
    const g = createWindowGuard();
    settle(g, P(384, 800), 0);
    expect(g.sample(P(270, 500), 5000)).toBe(false); // ещё не устоялось
    expect(g.small).toBe(false);
    expect(g.sample(P(270, 500), 5000 + WIN_SETTLE_MS)).toBe(true);
    expect(g.small).toBe(true);
    expect(g.max).toEqual({ [KP]: [384, 800] });
    expect(settle(g, P(384, 800), 20_000)).toBe(true);
    expect(g.small).toBe(false);
  });

  it('поворот телефона туда и обратно — не уменьшение, даже если угол меняется раньше размера', () => {
    const g = createWindowGuard();
    settle(g, P(384, 800), 0);
    g.sample(L(384, 800), 5000); // угол уже новый, окно ещё прежнее
    g.sample(L(800, 384), 5200);
    g.sample(L(800, 384), 5200 + WIN_SETTLE_MS);
    expect(g.small).toBe(false);
    expect(g.max[KL]).toEqual([800, 384]);
    g.sample(P(800, 384), 9000);
    g.sample(P(384, 800), 9200);
    g.sample(P(384, 800), 9200 + WIN_SETTLE_MS);
    expect(g.small).toBe(false);
    expect(g.max).toEqual({ [KP]: [384, 800], [KL]: [800, 384] });
  });

  it('в зале окно было во весь экран, билет открыт в уменьшенном — «уменьшено» с первого устоявшегося замера', () => {
    const lobby = createWindowGuard();
    settle(lobby, P(384, 720), 0);
    const ticket = createWindowGuard(lobby.max);
    expect(settle(ticket, P(270, 480), 0)).toBe(true);
    expect(ticket.small).toBe(true);
  });

  it('окно уменьшили ещё до входа — сравнивать не с чем (для этого у преподавателя отметка «окно меньше экрана»)', () => {
    const g = createWindowGuard();
    settle(g, P(270, 480), 0);
    expect(g.small).toBe(false);
  });
});

describe('окно Telegram: складной телефон (правило то действует, то нет)', () => {
  // settle: два одинаковых замера с промежутком больше WIN_SETTLE_MS
  const settle = (g: ReturnType<typeof createWindowGuard>, s: WinSample, t: number, applies: boolean) => { g.sample(s, t, applies); return g.sample(s, t + 1000, applies); };

  it('билет открыли на раскрытом телефоне: большой экран наибольшим не становится — после складывания окно не «уменьшено»', () => {
    const g = createWindowGuard();
    expect(settle(g, P(800, 900), 0, false)).toBe(true);
    expect(g.small).toBe(false);
    expect(g.max).toEqual({});
    expect(settle(g, P(384, 850), 5000, true)).toBe(true);
    expect(g.small).toBe(false);
    expect(g.max).toEqual({ [KP]: [384, 850] });
  });

  it('сложен → раскрыт → сложен: размер внешнего экрана помнится, раскрытие его не портит', () => {
    const g = createWindowGuard();
    settle(g, P(384, 850), 0, true);
    settle(g, P(800, 900), 5000, false);
    expect(g.small).toBe(false);
    settle(g, P(384, 850), 10_000, true);
    expect(g.small).toBe(false);
    expect(g.max).toEqual({ [KP]: [384, 850] });
  });

  it('на внешнем экране плавающее окно замечается, как на обычном телефоне', () => {
    const g = createWindowGuard();
    settle(g, P(384, 850), 0, true);
    settle(g, P(800, 900), 5000, false);
    settle(g, P(270, 500), 10_000, true);
    expect(g.small).toBe(true);
  });

  it('пока правило не действует, уменьшенное окно «уменьшенным» не считается; начало действовать при том же размере — считается', () => {
    const g = createWindowGuard({ [KP]: [384, 850] });
    expect(settle(g, P(270, 500), 0, false)).toBe(true);
    expect(g.small).toBe(false);
    expect(g.sample(P(270, 500), 5000, true)).toBe(true); // размер тот же и давно устоялся, изменилось только «действует»
    expect(g.small).toBe(true);
  });
});

describe('окно Telegram: где действует правило', () => {
  it('на телефоне: Telegram для Android и iPhone, экран размером с телефон', () => {
    expect(guardApplies('android', 384, 854)).toBe(true);
    expect(guardApplies('android_x', 360, 800)).toBe(true);
    expect(guardApplies('ios', 390, 844)).toBe(true);
    expect(guardApplies('ios', 844, 390)).toBe(true);
  });
  it('планшет, раскрытый складной телефон и компьютер — нет: там мини-приложение и так занимает часть экрана', () => {
    expect(guardApplies('ios', 820, 1180)).toBe(false);
    expect(guardApplies('android', 800, 1280)).toBe(false);
    expect(guardApplies('android', 1080, 2400)).toBe(false); // экран в физических точках — тоже не берёмся судить
    expect(guardApplies('tdesktop', 384, 800)).toBe(false);
    expect(guardApplies('weba', 1440, 900)).toBe(false);
    expect(guardApplies(undefined, 384, 800)).toBe(false);
  });
  it('размер экрана неизвестен — не действует', () => {
    expect(guardApplies('android', 0, 0)).toBe(false);
    expect(guardApplies('android', NaN, 800)).toBe(false);
  });
});

describe('окно Telegram: память между перезагрузками страницы', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, raw: m };
  };
  const full = growMax({}, P(384, 800));

  it('наибольший размер переживает перезагрузку: открыть страницу заново в уменьшенном окне не поможет', () => {
    const st = memory();
    saveWinMax(st, 'ABC234', 0, full);
    expect(loadWinMax(st, 'ABC234', 0)).toEqual(full);
  });
  it('другой билет начинается с чистого листа', () => {
    const st = memory();
    saveWinMax(st, 'ABC234', 0, full);
    expect(loadWinMax(st, 'XYZ789', 0)).toEqual({});
  });
  it('преподаватель вернул ученика в билет (счёт возвращений вырос) — замеры начинаются заново', () => {
    const st = memory();
    saveWinMax(st, 'ABC234', 0, full);
    expect(loadWinMax(st, 'ABC234', 3)).toEqual({});
  });
  it('мусор в хранилище и закрытое хранилище — пусто, без ошибок', () => {
    const st = memory();
    st.raw.set('exam-win', '{не json');
    expect(loadWinMax(st, 'ABC234', 0)).toEqual({});
    st.raw.set('exam-win', JSON.stringify({ c: 'ABC234', e: 0, m: { p: ['x', 5], l: [100000, 5], z: [384, 800] } }));
    expect(loadWinMax(st, 'ABC234', 0)).toEqual({ z: [384, 800] });
    const closed = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadWinMax(closed, 'ABC234', 0)).toEqual({});
    expect(() => saveWinMax(closed, 'ABC234', 0, full)).not.toThrow();
    expect(loadWinMax(undefined, 'ABC234', 0)).toEqual({});
  });
});

describe('окно Telegram: замер для сервера', () => {
  const full = growMax({}, P(384, 800));
  it('размеры окна и экрана, поворот, полный экран, «уменьшено» и наибольший размер этой ориентации — целыми числами', () => {
    expect(winSnapshot({ w: 270.4, h: 500, angle: 0 }, { sw: 384, sh: 854, dpr: 2.8125, fullscreen: true }, full, true))
      .toEqual({ w: 270, h: 500, sw: 384, sh: 854, dpr: 2.81, a: 0, fs: 1, s: 1, mw: 384, mh: 800, e: 0 });
  });
  it('поворот неизвестен — −1; наибольшего размера ещё нет — нули', () => {
    expect(winSnapshot({ w: 384, h: 800, angle: null }, { sw: 384, sh: 854, dpr: 3, fullscreen: false }, {}, false))
      .toEqual({ w: 384, h: 800, sw: 384, sh: 854, dpr: 3, a: -1, fs: 0, s: 0, mw: 0, mh: 0, e: 0 });
  });
  it('несёт номер замера: по нему сервер отличает снимок, сделанный до сброса преподавателем', () => {
    expect(winSnapshot(P(384, 800), { sw: 384, sh: 854, dpr: 3, fullscreen: false }, full, false, 3).e).toBe(3);
    expect(winSnapshot(P(384, 800), { sw: 384, sh: 854, dpr: 3, fullscreen: false }, full, false).e).toBe(0);
  });
});
