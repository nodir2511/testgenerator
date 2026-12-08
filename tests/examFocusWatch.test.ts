import { describe, it, expect } from 'vitest';
import { createAwayReporter } from '../src/exam/awayReporter';
import { createFocusWatch, FREEZE_MS, PING_HOLD_MS, QUIET_MS } from '../src/exam/focusWatch';

// Страница билета глазами телефона: часы, состояние «скрыта / в фокусе / Telegram свёрнут» и то, что ушло на сервер.
const setup = (start: { hidden?: boolean } = {}) => {
  let t = 1_000_000;
  const sent: Array<[boolean, number | undefined]> = [];
  const logged: Array<[string, ...number[]]> = [];
  const page = { hidden: start.hidden === true, focus: true, inactive: false };
  let changes = 0;
  const reporter = createAwayReporter(async (away, ms) => { sent.push([away, ms]); });
  const watch = createFocusWatch({
    reporter, now: () => t,
    isHidden: () => page.hidden, hasFocus: () => page.focus, isInactive: () => page.inactive,
    log: (code, ...n) => { logged.push([code, ...n]); },
    onChange: () => { changes++; },
  });
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  return {
    watch, sent, logged, page, flush,
    get changes() { return changes; },
    /** Страница работает sec секунд: таймер срабатывает раз в секунду */
    run(sec: number) { for (let i = 0; i < sec; i++) { t += 1000; watch.tick(); } },
    /** Телефон остановил страницу на ms: часы идут, таймер молчит */
    freeze(ms: number) { t += ms; },
    pass(ms: number) { t += ms; },
  };
};

const ARRIVE: [boolean, undefined] = [false, undefined]; // при открытии билета: «я на странице»

describe('страница билета: уход и возвращение', () => {
  it('обычный уход: страница скрыта, потом видна — один уход с длительностью', async () => {
    const s = setup();
    s.run(5);
    s.page.hidden = true; s.watch.signal('hidden');
    await s.flush(); // уход успел уйти на сервер
    s.run(7); // страница скрыта, но телефон её не останавливал (Android)
    s.page.hidden = false; s.watch.signal('visible');
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 7000]]);
    expect(s.watch.count).toBe(1);
  });

  it('билет открыли, когда страница скрыта, — уход идёт с самого начала', async () => {
    const s = setup({ hidden: true });
    await s.flush();
    expect(s.sent).toEqual([[true, undefined]]);
  });

  it('страница снова видна, но фокуса у неё ещё нет — ученик пока не вернулся', async () => {
    const s = setup();
    s.page.focus = false; s.watch.signal('blur');
    s.page.hidden = true; s.watch.signal('hidden');
    s.run(3);
    s.page.hidden = false; s.watch.signal('visible'); // фокус ещё не у страницы
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined]]);
    s.page.focus = true; s.watch.signal('focus');
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 3000]]);
  });
});

describe('страница билета: телефон «заморозил» страницу (iPhone)', () => {
  it('событий об уходе не было, запоздавшие «скрыта / видна» пришли после возвращения — один уход на всё время', async () => {
    const s = setup();
    s.run(10);
    s.freeze(60_000);
    s.watch.signal('hidden'); // события из прошлого: страница на самом деле уже видна
    s.watch.signal('visible');
    s.run(5);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [false, 60_000]]);
    expect(s.watch.count).toBe(1);
  });

  it('таймер сработал раньше запоздавших событий — уход тот же, второй раз не считается', async () => {
    const s = setup();
    s.run(10);
    s.freeze(60_000);
    expect(s.watch.tick()).toBe(60_000);
    s.watch.signal('hidden');
    s.watch.signal('visible');
    s.run(5);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [false, 60_000]]);
    expect(s.watch.count).toBe(1);
  });

  it('страница успела узнать об уходе до заморозки — уход один, длительность по часам телефона', async () => {
    const s = setup();
    s.run(10);
    s.page.hidden = true; s.watch.signal('hidden');
    await s.flush(); // уход успел уйти на сервер до остановки страницы
    s.freeze(60_000);
    s.page.hidden = false; s.watch.signal('visible');
    s.run(3);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 60_000]]);
    expect(s.watch.count).toBe(1);
  });

  it(`короткая остановка (до ${FREEZE_MS / 1000} с) заморозкой не считается`, async () => {
    const s = setup();
    s.run(10);
    s.freeze(FREEZE_MS);
    expect(s.watch.tick()).toBe(0);
    s.run(3);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE]);
    expect(s.watch.count).toBe(0);
  });

  it('часы телефона перевели назад — заморозкой это не считается, и сторож продолжает работать', async () => {
    const s = setup();
    s.run(5);
    s.freeze(-3_600_000);
    expect(s.watch.tick()).toBe(0);
    s.run(3);
    s.freeze(30_000);
    expect(s.watch.tick()).toBe(30_000);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [false, 30_000]]);
  });

  it('сразу после возвращения ученик ушёл снова, а страницу не остановили — второй уход тоже засчитан', async () => {
    const s = setup();
    s.run(10);
    s.freeze(60_000);
    s.watch.tick(); // заморозка замечена, запоздавшие события ближайшие секунды не считаются
    s.pass(500);
    s.page.hidden = true; s.watch.signal('hidden'); // настоящий уход попал в эти «тихие» секунды
    s.run(20); // страница скрыта, таймер идёт
    await s.flush();
    s.page.hidden = false; s.watch.signal('visible');
    await s.flush();
    expect(s.watch.count).toBe(2);
    expect(s.sent.slice(0, 3)).toEqual([ARRIVE, [false, 60_000], [true, undefined]]);
    const back = s.sent[3];
    expect(back[0]).toBe(false);
    expect(back[1]).toBeGreaterThanOrEqual(20_000 - QUIET_MS - 1000);
  });

  it('ученик и так записан ушедшим (уменьшенное окно) — заморозка ничего не добавляет', async () => {
    const s = setup();
    s.watch.size(true);
    await s.flush();
    s.run(3);
    s.freeze(40_000);
    s.watch.tick();
    s.watch.size(false);
    await s.flush();
    expect(s.watch.count).toBe(1);
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 43_000]]);
  });

  it('в журнал сигналов попадают и события, и заморозка с длительностью', () => {
    const s = setup();
    s.run(2);
    s.freeze(20_000);
    s.watch.signal('hidden');
    s.watch.signal('visible');
    expect(s.logged).toEqual([['fz', 20_000], ['xvh'], ['vv']]);
  });
});

describe('страница билета: «тихие» секунды (переход в полный экран)', () => {
  it('короткая потеря фокуса и скрытие в эти секунды — не уход', async () => {
    const s = setup();
    s.watch.quiet();
    s.watch.signal('blur');
    s.watch.signal('hidden');
    s.watch.signal('visible');
    s.watch.signal('focus');
    s.run(5);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE]);
    expect(s.watch.count).toBe(0);
  });

  it('ученик ушёл в эти секунды и не вернулся — уход засчитывается, когда они кончились', async () => {
    const s = setup();
    s.watch.quiet();
    s.pass(300);
    s.page.hidden = true; s.watch.signal('hidden');
    await s.flush();
    expect(s.sent).toEqual([ARRIVE]);
    s.run(3);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined]]);
    expect(s.watch.count).toBe(1);
  });

  it('Telegram свернули в эти секунды и не вернули — тоже уход', async () => {
    const s = setup();
    s.watch.quiet();
    s.page.inactive = true; s.watch.signal('inactive');
    s.run(3);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined]]);
  });

  it('тихие секунды продлили (полный экран включился позже) — сверка ждёт их конца', async () => {
    const s = setup();
    s.watch.quiet();
    s.page.hidden = true; s.watch.signal('hidden');
    s.run(2);
    s.watch.quiet(); // ещё один переход
    s.page.hidden = false; s.watch.signal('visible');
    s.run(4);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE]);
  });
});

describe('страница билета: окно Telegram уменьшено', () => {
  it('уменьшили — уход; нажатие на страницу его не снимает; развернули — вернулся', async () => {
    const s = setup();
    s.run(3);
    s.watch.size(true);
    expect(s.watch.small).toBe(true);
    s.run(4);
    s.watch.signal('touch');
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined]]);
    s.run(2);
    s.watch.size(false);
    await s.flush();
    expect(s.watch.small).toBe(false);
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 6000]]);
    expect(s.watch.count).toBe(1);
  });

  it('повторное «уменьшено» без изменений ничего не шлёт', async () => {
    const s = setup();
    s.watch.size(true);
    s.watch.size(true);
    await s.flush();
    s.watch.size(false);
    s.watch.size(false);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE, [true, undefined], [false, 0]]);
  });

  it('о каждом изменении счёта и окна страница узнаёт (чтобы перерисовать предупреждение)', () => {
    const s = setup();
    const before = s.changes;
    s.watch.size(true);
    s.watch.size(false);
    expect(s.changes).toBe(before + 2);
  });
});

describe('страница билета: сигнал связи после заморозки', () => {
  it('сначала должен дойти уход: сигнал связи придержан, пока сообщение не доставлено', () => {
    const s = setup();
    s.run(5);
    expect(s.watch.pingHeld()).toBe(false);
    s.freeze(90_000);
    s.watch.tick();
    expect(s.watch.pingHeld()).toBe(true);
    s.watch.release();
    expect(s.watch.pingHeld()).toBe(false);
  });

  it('пропущенный уход начинает отправляться при уже придержанном сигнале связи: по этому признаку страница отпускает сигнал сразу после доставки', async () => {
    let t = 1_000_000;
    const heldAtSend: boolean[] = [];
    let watch: ReturnType<typeof createFocusWatch> | null = null;
    const reporter = createAwayReporter(async (away, ms) => { if (!away && ms != null) heldAtSend.push(watch?.pingHeld() === true); });
    watch = createFocusWatch({ reporter, now: () => t, isHidden: () => false, hasFocus: () => true, isInactive: () => false });
    for (let i = 0; i < 20; i++) await Promise.resolve(); // «я на странице» ушло, очередь свободна
    t += 90_000;
    watch.tick(); // сообщение о пропущенном уходе уходит сразу, в этом же вызове
    expect(heldAtSend).toEqual([true]);
  });

  it(`сообщение так и не дошло — сигнал связи возобновляется через ${PING_HOLD_MS / 1000} с`, () => {
    const s = setup();
    s.run(5);
    s.freeze(90_000);
    s.watch.tick();
    s.pass(PING_HOLD_MS - 1);
    expect(s.watch.pingHeld()).toBe(true);
    s.pass(2);
    expect(s.watch.pingHeld()).toBe(false);
  });
});

describe('страница билета: после окончания', () => {
  it('stop: сигналы и таймер больше ничего не меняют', async () => {
    const s = setup();
    s.watch.stop();
    s.page.hidden = true; s.watch.signal('hidden');
    s.freeze(60_000);
    s.watch.tick();
    s.watch.size(true);
    await s.flush();
    expect(s.sent).toEqual([ARRIVE]);
    expect(s.watch.count).toBe(0);
  });
});
