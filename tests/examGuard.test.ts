import { describe, it, expect } from 'vitest';
import { cleanDevice, cleanPlatform, cleanSignals, cleanWin, deviceCheck, isPhonePlatform, noBackQuestions, noBackVisibleIndex, sameWin, winEpochOf, burnTarget, burnedOf, OFFLINE_GAP_MS, EXAM_PING_MS, SIGNALS_PER_REQUEST } from '../supabase/functions/_shared/exam';

describe('защита билета: устройство и платформа', () => {
  it('метка устройства: 16–64 знака из букв, цифр, «-» и «_»; остальное не принимается', () => {
    expect(cleanDevice('a'.repeat(32))).toBe('a'.repeat(32));
    expect(cleanDevice('Ab_9-'.repeat(4))).toBe('Ab_9-'.repeat(4));
    expect(cleanDevice('short')).toBeNull();
    expect(cleanDevice('a'.repeat(65))).toBeNull();
    expect(cleanDevice('a'.repeat(20) + ' <x>')).toBeNull();
    expect(cleanDevice(123)).toBeNull();
    expect(cleanDevice(undefined)).toBeNull();
  });

  it('билет привязывается к первому устройству, с другого — отказ', () => {
    expect(deviceCheck(null, 'A'.repeat(16))).toBe('claim');
    expect(deviceCheck('A'.repeat(16), 'A'.repeat(16))).toBe('ok');
    expect(deviceCheck('A'.repeat(16), 'B'.repeat(16))).toBe('other');
  });

  it('страница без метки (старая версия): пока билет не привязан — пускаем, привязанный — нет', () => {
    expect(deviceCheck(null, null)).toBe('ok');
    expect(deviceCheck(undefined, null)).toBe('ok');
    expect(deviceCheck('A'.repeat(16), null)).toBe('other');
  });

  it('платформа Telegram: телефон — только android и ios', () => {
    expect(cleanPlatform('Android')).toBe('android');
    expect(cleanPlatform('tdesktop')).toBe('tdesktop');
    expect(cleanPlatform('web a')).toBeNull();
    expect(cleanPlatform('')).toBeNull();
    expect(cleanPlatform(7)).toBeNull();
    expect(isPhonePlatform('android')).toBe(true);
    expect(isPhonePlatform('ios')).toBe(true);
    expect(isPhonePlatform('android_x')).toBe(true); // Telegram X — тоже телефон
    for (const p of ['tdesktop', 'macos', 'web', 'weba', 'webk', 'unigram', 'unknown', null]) expect(isPhonePlatform(p)).toBe(false);
  });

  it('сигнал связи: порог «не на связи» — три пропущенных сигнала', () => {
    expect(OFFLINE_GAP_MS).toBe(EXAM_PING_MS * 3);
  });
});

describe('без возврата к вопросам: ученик получает только текущий вопрос', () => {
  const q = (id: string, extra: Record<string, unknown> = {}) => ({ tqId: id, snapshot: { type: 'test', content: `вопрос ${id}`, options: [{ id: 'o1', text: 'да' }], ...extra } });
  const empty = (id: string) => ({ tqId: id, snapshot: { empty: true, type: 'open' } });

  it('виден один вопрос — тот, до которого дошёл ученик; у остальных остаётся только тип', () => {
    const out = noBackQuestions([q('a'), q('b'), q('c')], 1);
    expect(out[1]).toEqual(q('b'));
    expect(out[0]).toEqual({ tqId: 'a', snapshot: { hidden: true, type: 'test' } });
    expect(out[2]).toEqual({ tqId: 'c', snapshot: { hidden: true, type: 'test' } });
    expect(JSON.stringify([out[0], out[2]])).not.toMatch(/вопрос|да/);
  });

  it('пустое место вопросом не считается: показывается первый настоящий вопрос не раньше номера', () => {
    const list = [empty('e'), q('a'), q('b')];
    expect(noBackVisibleIndex(list, 0)).toBe(1);
    const out = noBackQuestions(list, 0);
    expect(out[0]).toEqual(empty('e'));
    expect(out[1]).toEqual(q('a'));
    expect(out[2].snapshot.hidden).toBe(true);
  });

  it('номер дальше конца билета — последний настоящий вопрос; билет без вопросов — ничего', () => {
    expect(noBackVisibleIndex([q('a'), q('b'), empty('e')], 9)).toBe(1);
    expect(noBackVisibleIndex([empty('e')], 0)).toBe(-1);
    expect(noBackQuestions([empty('e')], 0)).toEqual([empty('e')]);
  });
});

describe('окно и сигналы страницы билета: что сервер принимает от телефона', () => {
  const WIN = { w: 384, h: 800, sw: 384, sh: 854, dpr: 2.81, a: 0, fs: 1, s: 0, mw: 384, mh: 800 };

  it('замер окна: только числа в разумных пределах, лишние поля отбрасываются', () => {
    expect(cleanWin({ ...WIN, extra: 'x', html: '<b>' })).toEqual(WIN);
    expect(cleanWin({ w: 270.6, h: 500, sw: 1e9, sh: -5, dpr: 99, a: 45, fs: 7, s: true, mw: '384', mh: null }))
      .toEqual({ w: 271, h: 500, sw: 20000, sh: 0, dpr: 10, a: -1, fs: 1, s: 1, mw: 0, mh: 0 });
  });
  it('замер без размеров окна и не-объект не принимаются', () => {
    expect(cleanWin(null)).toBeNull();
    expect(cleanWin('384x800')).toBeNull();
    expect(cleanWin([384, 800])).toBeNull();
    expect(cleanWin({ w: 384 })).toBeNull();
    expect(cleanWin({ w: 0, h: 800 })).toBeNull();
    expect(cleanWin({ w: 'a', h: 800 })).toBeNull();
  });
  it('тот же замер, что уже записан (порядок полей в базе другой), — писать не нужно', () => {
    const stored = { s: 0, a: 0, h: 800, w: 384, fs: 1, mh: 800, mw: 384, sh: 854, sw: 384, dpr: 2.81 };
    expect(sameWin(stored, WIN)).toBe(true);
    expect(sameWin(stored, { ...WIN, s: 1 })).toBe(false);
    expect(sameWin(stored, { ...WIN, w: 270 })).toBe(false);
    expect(sameWin(null, WIN)).toBe(false);
    expect(sameWin('мусор', WIN)).toBe(false);
  });
  it('замер помнит номер замера (e): по нему сервер отбрасывает снимок, сделанный до сброса преподавателем', () => {
    expect(winEpochOf({ ...WIN, e: 2 })).toBe(2);
    expect(winEpochOf({ ...WIN, e: 1.9 })).toBe(1);
    // страница без номера, мусор и отрицательное число — нулевой замер
    expect(winEpochOf(WIN)).toBe(0);
    expect(winEpochOf({ ...WIN, e: -3 })).toBe(0);
    expect(winEpochOf({ ...WIN, e: '2' })).toBe(0);
    expect(winEpochOf({ ...WIN, e: Infinity })).toBe(0);
    expect(winEpochOf(null)).toBe(0);
    expect(winEpochOf('мусор')).toBe(0);
    // в попытку номер не пишется: там он не нужен
    expect(cleanWin({ ...WIN, e: 2 })).toEqual(WIN);
  });

  it('журнал сигналов: запись — время, короткое имя и числа; остальное отбрасывается', () => {
    expect(cleanSignals([[1765200000123.4, 'vh'], [1765200000500, 'rs', 384.4, 800], [1, 'fz', 60000]]))
      .toEqual([[1765200000123, 'vh'], [1765200000500, 'rs', 384, 800], [1, 'fz', 60000]]);
    expect(cleanSignals([
      ['сейчас', 'vh'], [1, 'drop table'], [1, 'VH'], [1], [1, 'rs', '384'], [1, 'rs', NaN], [1, 'toolongcode'],
      [1, 'rs', 1, 2, 3, 4, 5, 6, 7], { t: 1, c: 'vh' }, null, [2, 'ok'],
    ])).toEqual([[2, 'ok']]);
  });
  it('журнал сигналов: не массив — пусто; за один запрос — не больше предела', () => {
    expect(cleanSignals(undefined)).toEqual([]);
    expect(cleanSignals('vh')).toEqual([]);
    expect(cleanSignals({ length: 3 })).toEqual([]);
    const many = Array.from({ length: SIGNALS_PER_REQUEST + 50 }, (_, i) => [i, 'fo']);
    expect(cleanSignals(many)).toHaveLength(SIGNALS_PER_REQUEST);
    expect(cleanSignals([[1, 'rs', 1e300, -1e300]])).toEqual([[1, 'rs', 1e13, -1e13]]);
  });
});

describe('tg-exam: каждое действие ученика внесено в список разрешённых', () => {
  it('у каждого case в studentAction есть запись в STUDENT_ACTIONS (иначе сервер отвечает «Неизвестное действие»)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../supabase/functions/tg-exam/index.ts', import.meta.url), 'utf8');
    const from = src.indexOf('async function studentAction(');
    const body = src.slice(from, src.indexOf("return json({ error: 'Неизвестное действие' }, 400);", from));
    const cases = [...body.matchAll(/^\s{4}case '([a-z_]+)':/gm)].map((m) => m[1]);
    const allowed = new Set([...src.match(/const STUDENT_ACTIONS = new Set\(\[([^\]]+)\]\)/)![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
    expect(cases).toContain('ping');
    expect(cases.filter((c) => !allowed.has(c))).toEqual([]);
  });
});

describe('выход сжигает вопрос (правило о выходах включено)', () => {
  const ids = ['t1', 't2', 't3'];
  it('сгоревший вопрос — тот, что был на экране, если этот запрос засчитал новый выход', () => {
    expect(burnTarget({ strict: true, before: 0, after: 1, tq: 't2', ids, burned: [] })).toBe('t2');
  });
  it('без правила о выходах, без нового выхода, с чужим или уже сгоревшим вопросом — ничего не сгорает', () => {
    expect(burnTarget({ strict: false, before: 0, after: 1, tq: 't2', ids, burned: [] })).toBeNull();
    expect(burnTarget({ strict: true, before: 1, after: 1, tq: 't2', ids, burned: [] })).toBeNull(); // это возвращение
    expect(burnTarget({ strict: true, before: 0, after: 1, tq: 'x9', ids, burned: [] })).toBeNull();
    expect(burnTarget({ strict: true, before: 0, after: 1, tq: 't2', ids, burned: ['t2'] })).toBeNull();
    expect(burnTarget({ strict: true, before: 0, after: 1, tq: undefined, ids, burned: [] })).toBeNull();
    expect(burnTarget({ strict: true, before: 0, after: 1, tq: 7, ids, burned: [] })).toBeNull();
  });
  it('список сгоревших из базы — только строки, без мусора', () => {
    expect(burnedOf(['t1', 't2'])).toEqual(['t1', 't2']);
    expect(burnedOf(['t1', 5, null, 't1'])).toEqual(['t1']);
    expect(burnedOf(null)).toEqual([]);
    expect(burnedOf({ t1: true })).toEqual([]);
  });
});
