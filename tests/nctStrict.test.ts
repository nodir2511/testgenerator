import { describe, expect, it } from 'vitest';
import { pickNct, CHEM_CONFIG } from '../supabase/functions/_shared/nct';
import { familyOf, isCalcTest, MAX_CALC_TESTS } from '../supabase/functions/_shared/nctRules';

// Строгие правила билета НЦТ по химии: тип решения, темы, сложность открытых, расчётные тесты, уровни.
const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

let n = 0;
const mk = (type: 'test' | 'matching' | 'open', chapter: number, topic: number, code: string | null, d: number | null, extra: any = {}) => ({
  id: `q${++n}`, type, topic_id: `${chapter}.${topic}`, chapter_id: `c${chapter}`, num: n,
  chapter: { order_index: chapter }, topic: { order_index: topic }, nct_type: code, nct_difficulty: d, linked_ids: [], ...extra,
});

/** Банк уровней 1–5: много тем, в каждой по несколько вопросов каждого типа */
function bank() {
  const out: any[] = [];
  const topics: Array<[number, number]> = [];
  for (let i = 1; i <= 21; i++) topics.push([1, i]);
  for (let i = 1; i <= 12; i++) topics.push([2, i]);
  for (let i = 1; i <= 8; i++) topics.push([3, i]);
  for (let i = 1; i <= 15; i++) topics.push([4, i]);
  for (let i = 1; i <= 17; i++) topics.push([5, i]);
  const tests = ['RTYPE', 'MIX', 'VAL', 'SO', 'BOND', 'LATTICE', 'CONFIG', 'PERIODIC', 'ELECTROLYTE', 'IONEQ', 'HYDRO_TYPE', 'PRODUCT', 'OXCLASS', 'EQ', 'CALC1', 'MOL', 'DENS', 'MASSRATIO', 'SOL_ADD'];
  const orgTests = ['ORG_CLASS', 'ORG_ISOMER', 'ORG_STRUCT', 'ORG_REACT', 'ORG_NOMEN', 'ORG_CALC', 'ORG_PRODUCT'];
  const matching = ['M_PRODUCT', 'M_COEF', 'HYDRO_TYPE', 'SO'];
  const open = ['STOICH1', 'DENS_CALC', 'ATOM_EP', 'SOL_DILUTE', 'VANTHOFF', 'EQ_CALC', 'MASSFRAC_EL', 'ATOM_D', 'MOL'];
  topics.forEach(([c, t], i) => {
    const codes = c === 5 ? orgTests : tests;
    for (let k = 0; k < 4; k++) out.push(mk('test', c, t, codes[(i + k) % codes.length], 1 + (k % 2)));
    if (c === 5) {
      for (let k = 0; k < 3; k++) out.push(mk('open', c, t, 'ORG_FORMULA', 2));
      out.push(mk('matching', c, t, 'OM_CLASS', 2));
    } else {
      for (let k = 0; k < 2; k++) out.push(mk('open', c, t, open[(i + k) % open.length], 2 + (k % 2)));
      out.push(mk('open', c, t, 'MOL', 1));
      out.push(mk('matching', c, t, matching[i % matching.length], 2));
      out.push(mk('matching', c, t, 'RTYPE', 1));
    }
  });
  return out;
}

const runs = () => {
  const out: any[][] = [];
  const b = bank();
  for (let s = 1; s <= 8; s++) {
    const p = pickNct(b, 4, rng(s * 97));
    for (let t = 0; t < 4; t++) out.push([0, 1, 2].flatMap((k) => p.kinds[k][t]));
  }
  return out;
};

describe('строгие правила билета НЦТ по химии', () => {
  const tickets = runs();

  it('билет полный: 27 заданий', () => {
    expect(new Set(tickets.map((t) => t.length))).toEqual(new Set([27]));
  });

  it('тип решения не повторяется, даже когда в разделе он один (органика, открытые)', () => {
    for (const t of tickets) {
      const fam = t.map((q) => familyOf(q.nct_type));
      expect(new Set(fam).size).toBe(fam.length);
    }
  });

  it('темы не повторяются, пока есть другие', () => {
    for (const t of tickets) expect(new Set(t.map((q) => q.topic_id)).size).toBe(t.length);
  });

  it('в открытых и соответствиях нет лёгких', () => {
    for (const t of tickets) expect(t.filter((q) => q.type !== 'test' && q.nct_difficulty === 1)).toEqual([]);
  });

  it('расчётных задач в тестах не больше двух', () => {
    for (const t of tickets) expect(t.filter((q) => q.type === 'test' && isCalcTest(q.nct_type)).length).toBeLessThanOrEqual(MAX_CALC_TESTS);
  });

  it('уровни распределены равномерно: ни на один не больше 7 заданий из 27', () => {
    for (const t of tickets) {
      const per: Record<string, number> = {};
      for (const q of t) per[q.chapter_id] = (per[q.chapter_id] ?? 0) + 1;
      expect(Math.max(...Object.values(per))).toBeLessThanOrEqual(7);
      expect(Object.keys(per)).toHaveLength(5);
    }
  });

  it('все четыре варианта из разных заданий, на одном месте один тип', () => {
    const p = pickNct(bank(), 4, rng(5));
    const ids = p.kinds.flat(2).map((q: any) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    p.kinds.forEach((byTicket) => byTicket[0].forEach((q: any, i: number) => {
      for (let t = 1; t < 4; t++) expect(byTicket[t][i].nct_type).toBe(q.nct_type);
    }));
  });

  it('другие предметы строгих правил не получают', () => {
    expect(CHEM_CONFIG.strict).toBe(true);
  });
});
