import { describe, expect, it } from 'vitest';
import { canEditDailyKey, dailyGroups, dailyKeys, dailyStats, keyOfSnapshots, withKey } from '../supabase/functions/_shared/dailyTests';
import type { Answers, TicketKey } from '../supabase/functions/_shared/omrScore';

let uid = 0;
// порядок в массиве нарочно перемешан: верный вариант определяется по order_index
const test = (correctIdx: number | null) => {
  const ids = [0, 1, 2, 3].map(() => `o${++uid}`);
  const options = [3, 1, 0, 2].map((oi) => ({ id: ids[oi], order_index: oi, is_correct: oi === correctIdx }));
  return { type: 'test', options };
};
const matching = (rightOrder: Array<number | null>) => {
  const right = [0, 1, 2, 3, 4].map((i) => ({ id: `r${++uid}`, side: 'right', order_index: i }));
  const left = rightOrder.map((r, i) => ({ id: `l${++uid}`, side: 'left', order_index: i, correct_match_id: r === null ? null : right[r].id }));
  return { type: 'matching', matching_items: [...right.reverse(), ...left] };
};
const open = (n: number | null) => ({ type: 'open', correct_numeric_answer: n });
const ticket = () => [...Array.from({ length: 8 }, (_, i) => test(i % 4)), matching([0, 1, 2, 3]), matching([3, 2, 1, 0]), open(5), open(12.5)];

describe('keyOfSnapshots', () => {
  it('состав 8/2/2 и буква по order_index', () => {
    const r = keyOfSnapshots(ticket());
    expect(r.comp).toEqual({ test: 8, matching: 2, open: 2 });
    expect(r.key.tests.slice(0, 4)).toEqual(['A', 'B', 'C', 'D']);
    expect(r.key.matching[1]).toEqual(['4', '3', '2', '1']);
    expect(r.key.open).toEqual(['5', '12,5']);
  });
});

describe('dailyKeys', () => {
  const mk = (variants: number, mod?: (v: number, s: any[]) => any[]) =>
    Array.from({ length: variants }, (_, v) => v + 1).flatMap((variant) => {
      const s = mod ? mod(variant, ticket()) : ticket();
      return s.map((snapshot, position) => ({ variant, position, snapshot }));
    });
  it('4 варианта', () => {
    const r = dailyKeys(mk(4).reverse());
    expect(Object.keys(r.keys).map(Number)).toEqual([1, 2, 3, 4]);
    expect(r.comp).toEqual({ test: 8, matching: 2, open: 2 });
  });
  it('разные составы бросают', () => {
    expect(() => dailyKeys(mk(2, (v, s) => (v === 2 ? s.slice(1) : s)))).toThrow('Варианты теста разного состава');
  });
  it('нарушенный порядок мест бросает', () => {
    expect(() => dailyKeys(mk(2, (v, s) => (v === 2 ? [...s.slice(-1), ...s.slice(0, -1)] : s))))
      .toThrow('Порядок мест в варианте 2: сначала тесты, затем соответствия, затем открытые');
  });
});

describe('withKey', () => {
  it('ключ сохраняется, структура и вход не меняются', () => {
    const snaps = ticket();
    const before = JSON.stringify(snaps);
    const key: TicketKey = { tests: ['D', 'C', 'B', 'A', 'A', 'A', 'B', null], matching: [['2', '1', null, '4'], ['1', '2', '3', '4']], open: ['7', null] };
    const out = withKey(snaps, key);
    expect(JSON.stringify(snaps)).toBe(before);
    expect(keyOfSnapshots(out).key).toEqual(key);
    out.forEach((s, i) => {
      expect(s.key_edited).toBe(true);
      expect((s.options || []).map((o: any) => [o.id, o.order_index])).toEqual((snaps[i].options || []).map((o: any) => [o.id, o.order_index]));
      expect((s.matching_items || []).map((o: any) => [o.id, o.order_index])).toEqual((snaps[i].matching_items || []).map((o: any) => [o.id, o.order_index]));
    });
  });
  it('null в тесте — ни одного верного', () => {
    const out = withKey([test(2)], { tests: [null], matching: [], open: [] });
    expect(out[0].options.some((o: any) => o.is_correct)).toBe(false);
    expect(keyOfSnapshots(out).key.tests).toEqual([null]);
  });
});

describe('canEditDailyKey', () => {
  it('роли', () => {
    expect(canEditDailyKey({ role: 'admin' }, 's1', null)).toBe(true);
    expect(canEditDailyKey({ role: 'subject_admin' }, 's1', ['s1'])).toBe(true);
    expect(canEditDailyKey({ role: 'subject_admin' }, 's2', ['s1'])).toBe(false);
    expect(canEditDailyKey({ role: 'subject_admin' }, 's1', null)).toBe(false);
    expect(canEditDailyKey({ role: 'subject_teacher' }, 's1', ['s1'])).toBe(false);
    expect(canEditDailyKey({ role: 'user' }, 's1', ['s1'])).toBe(false);
  });
});

describe('dailyStats', () => {
  const snaps = [test(0), test(0), test(1), matching([0, 1, 2, 3]), open(5)];
  const items = (variant: number, qids: Array<string | null>) => snaps.map((snapshot, position) => ({ variant, position, question_id: qids[position], snapshot }));
  const ans = (tests: Array<string | null>, m: Array<string | null> = [null, null, null, null], o = ''): Answers => ({ tests, matching: [m], open: [o] });
  const check = (ticket: number, a: Answers, okT: boolean[], okM = [false, false, false, false], okO = false) =>
    ({ ticket, answers: a, ok: { tests: okT, matching: [okM], open: [okO] } });

  it('ошибки по месту, пустые не считаются', () => {
    const rows = dailyStats([
      check(1, ans(['A', 'B', 'B']), [true, false, true]),
      check(1, ans(['A', 'C', 'B']), [true, false, true]),
      check(1, ans(['A', 'C', null]), [true, false, false]),
    ], items(1, ['q1', 'q2', 'q3', 'q4', 'q5']));
    const p2 = rows.find((r) => r.questionId === 'q2')!;
    expect(p2).toMatchObject({ answered: 3, wrong: 3, topWrong: 'C', noKey: false });
    expect(rows.find((r) => r.questionId === 'q3')!.answered).toBe(2);
    expect(rows[0].questionId).toBe('q2');
  });
  it('один question_id в двух вариантах — одна строка', () => {
    const rows = dailyStats([], [...items(1, ['a', 'b', 'c', 'd', 'e']), ...items(2, ['x', 'b', 'y', 'z', 'w'])]);
    expect(rows.find((r) => r.questionId === 'b')!.variants).toEqual([1, 2]);
    expect(rows.filter((r) => r.questionId === 'b')).toHaveLength(1);
  });
  it('место без ключа — noKey и в конце', () => {
    const s = [test(null), test(0)];
    const its = s.map((snapshot, position) => ({ variant: 1, position, question_id: `k${position}`, snapshot }));
    const a: Answers = { tests: ['A', 'B'], matching: [], open: [] };
    const rows = dailyStats([{ ticket: 1, answers: a, ok: { tests: [false, false], matching: [], open: [] } }], its);
    expect(rows[rows.length - 1]).toMatchObject({ questionId: 'k0', noKey: true, wrong: 0 });
    expect(rows[0]).toMatchObject({ questionId: 'k1', wrong: 1 });
  });
  it('открытый: «07» и «7» — один неверный ответ', () => {
    const its = [open(5)].map((snapshot, position) => ({ variant: 1, position, question_id: 'o1', snapshot }));
    const mkc = (o: string) => ({ ticket: 1, answers: { tests: [], matching: [], open: [o] } as Answers, ok: { tests: [], matching: [], open: [false] } });
    const rows = dailyStats([mkc('07'), mkc('7'), mkc('9')], its);
    expect(rows[0]).toMatchObject({ answered: 3, wrong: 3, topWrong: '7' });
  });
  it('соответствие и открытый', () => {
    const rows = dailyStats([
      check(1, ans(['A', 'B', 'B'], ['1', null, '3', '4'], '7'), [true, true, true], [true, false, true, true], false),
    ], items(1, ['q1', 'q2', 'q3', 'q4', 'q5']));
    expect(rows.find((r) => r.questionId === 'q4')).toMatchObject({ answered: 1, wrong: 1, topWrong: '1·34' });
    expect(rows.find((r) => r.questionId === 'q5')).toMatchObject({ answered: 1, wrong: 1, topWrong: '7' });
  });
});

describe('dailyGroups: каталог предмета', () => {
  const comp = { test: 8, matching: 2, open: 2 };
  const row = (id: string, group_kind: 'intensive' | 'standard', slot: string | null, section: string, title: string, order_index: number) =>
    ({ id, group_kind, slot, section, title, order_index, comp });

  it('у интенсива с временем — шаг «время группы»; время по порядку, без времени — последним', () => {
    const g = dailyGroups([
      row('a', 'intensive', '19:00', 'Уровень 1', 'Темы 1–2', 1),
      row('b', 'intensive', '14:00', 'Уровень 1', 'Темы 1–2', 1),
      row('c', 'intensive', null, 'Уровень 1', 'Темы 3–4', 3),
      row('d', 'standard', null, 'Уровень 1', 'Тема 1', 1),
    ]);
    expect(g.map((x) => x.kind)).toEqual(['intensive', 'standard']);
    expect(g[0].slots.map((x) => x.slot)).toEqual(['14:00', '19:00', null]);
    expect(g[0].slots[0].sections).toEqual([{ name: 'Уровень 1', tests: [{ id: 'b', title: 'Темы 1–2', comp }] }]);
    expect(g[1].slots).toEqual([{ slot: null, sections: [{ name: 'Уровень 1', tests: [{ id: 'd', title: 'Тема 1', comp }] }] }]);
  });

  it('без времени (химия, физика) — одна ветка без времени, разделы и тесты по order_index', () => {
    const g = dailyGroups([
      row('x', 'intensive', null, 'Уровень 2', 'Тема 11', 11),
      row('y', 'intensive', null, 'Уровень 1', 'Темы 6–7', 6),
      row('z', 'intensive', null, 'Уровень 1', 'Темы 1–5', 1),
    ]);
    expect(g).toHaveLength(1);
    expect(g[0].slots).toHaveLength(1);
    expect(g[0].slots[0].slot).toBeNull();
    expect(g[0].slots[0].sections.map((s) => [s.name, s.tests.map((t) => t.id)])).toEqual([['Уровень 1', ['z', 'y']], ['Уровень 2', ['x']]]);
  });

  it('пустая строка времени считается «без времени»', () => {
    expect(dailyGroups([row('a', 'intensive', '  ', 'У', 'Т', 1)])[0].slots[0].slot).toBeNull();
  });
});
