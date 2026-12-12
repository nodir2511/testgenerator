import { describe, expect, it } from 'vitest';
import { pickNct } from '../supabase/functions/_shared/nct';
import { familyOf } from '../supabase/functions/_shared/nctRules';

// Химия, один уровень 1: разных приёмов решения меньше, чем мест в билете, — тип повторяется только в крайнем случае.
const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const CODES = { test: ['RTYPE', 'MIX', 'VAL', 'SUBST', 'NOMEN', 'SYMBOL'], matching: ['M_SIGN', 'SUBCLASS'], open: ['ATOMCOUNT', 'EQCOEF', 'LAW'] };

function bank() {
  const out: any[] = [];
  for (let topic = 1; topic <= 21; topic++) {
    for (const [type, codes] of Object.entries(CODES)) {
      for (const code of codes) out.push({
        id: `${topic}-${type}-${code}`, type, topic_id: `t${topic}`, chapter_id: 'c1', chapter: { order_index: 1 },
        topic: { order_index: topic }, nct_type: code, nct_difficulty: 2, linked_ids: [],
      });
    }
  }
  return out;
}

describe('повтор типа решения, когда разных типов не хватает', () => {
  const p = pickNct(bank(), 4, rng(11));
  const tickets = [0, 1, 2, 3].map((t) => [0, 1, 2].flatMap((k) => p.kinds[k][t]) as any[]);

  it('билет полный: 27 заданий, все варианты из разных заданий', () => {
    expect(tickets.map((t) => t.length)).toEqual([27, 27, 27, 27]);
    expect(new Set(tickets.flat().map((q) => q.id)).size).toBe(108);
  });

  it('сначала берутся все типы, повторы — поровну', () => {
    for (const t of tickets) {
      for (const [type, codes] of Object.entries(CODES)) {
        const uses = codes.map((c) => t.filter((q) => q.type === type && familyOf(q.nct_type) === familyOf(c)).length);
        expect(Math.min(...uses)).toBeGreaterThan(0);
        expect(Math.max(...uses) - Math.min(...uses)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('повторённый тип идёт с другой темой', () => {
    for (const t of tickets) expect(new Set(t.map((q) => `${familyOf(q.nct_type)}|${q.topic_id}`)).size).toBe(t.length);
  });

  it('о повторах сказано в замечаниях', () => {
    expect(p.notes.join(' ')).toContain('повторяется тип решения');
  });
});

describe('первые темы: заданий одного типа меньше, чем вариантов', () => {
  // по одному заданию на тип: общей метки на 4 варианта не набрать
  const few = () => {
    const out: any[] = [];
    const codes = ['RTYPE', 'MIX', 'VAL', 'SUBST', 'NOMEN', 'SYMBOL', 'LAW', 'ATOMCOUNT', 'EQCOEF', 'PHENOM'];
    for (let i = 0; i < 120; i++) {
      const type = i < 72 ? 'test' : i < 84 ? 'matching' : 'open';
      out.push({
        id: `f${i}`, type, topic_id: `t${i % 3}`, chapter_id: 'c1', chapter: { order_index: 1 }, topic: { order_index: (i % 3) + 1 },
        nct_type: `${codes[i % codes.length]}_${i}`, nct_difficulty: 2, linked_ids: [],
      });
    }
    return out;
  };

  it('билет всё равно полный, а варианты из разных заданий', () => {
    const p = pickNct(few(), 4, rng(3));
    expect([0, 1, 2, 3].map((t) => [0, 1, 2].reduce((a, k) => a + p.kinds[k][t].length, 0))).toEqual([27, 27, 27, 27]);
    const ids = p.kinds.flat(2).map((q: any) => q.id);
    expect(new Set(ids).size).toBe(108);
    expect(p.notes.join(' ')).toContain('разных типов');
  });
});
