import { describe, expect, it } from 'vitest';
import { buildLinks, planNctTopicRemoval, sameTypeElsewhere, strictCandidates, type PoolQ, type Slot } from '../src/lib/questionSwap';

const q = (id: string, topic: string, nct_type: string | null, extra: Partial<PoolQ> = {}): PoolQ => ({
  id, type: 'test', topic_id: topic, nct_type, nct_difficulty: 2, chapter: { order_index: 1 }, topic: { order_index: 1 }, ...extra,
} as PoolQ);
const slot = (tqId: string, ticket: number, order: number, topicId: string, nctType: string, extra: Partial<Slot> = {}): Slot => ({
  tqId, ticketId: `T${ticket}`, ticketNumber: ticket, orderIndex: order, questionId: `q-${tqId}`, type: 'test', topicId, nctType, ...extra,
});
const ids = (l: PoolQ[]) => l.map((x) => x.id);

describe('замена в билете химии по строгим правилам', () => {
  const slots = [slot('a', 1, 1, 'A', 'RTYPE'), slot('b', 1, 2, 'B', 'MOL'), slot('c', 1, 3, 'C', 'CALC1'), slot('d', 1, 4, 'D', 'EQ')];
  const run = (pool: PoolQ[], at = slots[0], scope: Set<string> | null = null) => strictCandidates(pool, slots, at, buildLinks(pool), scope);

  it('тип решения и тема не повторяют билет; тот же тип места — первым', () => {
    const got = run([q('other', 'E', 'OXCLASS'), q('same', 'F', 'RTYPE'), q('fam', 'G', 'GASMASS'), q('topic', 'B', 'BOND'), q('untyped', 'H', null)]);
    expect(ids(got.cands)).toEqual(['same', 'other']);
    expect(got.repeatsTopic).toBe(false);
  });

  it('свободных тем не осталось — тема повторяется, тип всё равно нет', () => {
    const got = run([q('topic', 'B', 'BOND'), q('fam', 'G', 'GASMASS')]);
    expect(ids(got.cands)).toEqual(['topic']);
    expect(got.repeatsTopic).toBe(true);
  });

  it('новых типов не осталось — предлагаются повторы, и об этом сказано', () => {
    const got = run([q('again', 'G', 'EQ'), q('topic', 'B', 'EQ')]);
    expect(ids(got.cands)).toEqual(['again']);
    expect(got.repeatsType).toBe(true);
    expect(run([q('new', 'E', 'BOND'), q('again', 'G', 'EQ')]).repeatsType).toBe(false);
  });

  it('только темы набора', () => {
    expect(ids(run([q('in', 'E', 'BOND'), q('out', 'F', 'RTYPE')], slots[0], new Set(['A', 'E'])).cands)).toEqual(['in']);
  });

  it('третья расчётная в тесты не идёт, а на место расчётной — идёт', () => {
    const pool = [q('calc', 'E', 'NPART'), q('plain', 'F', 'BOND')];
    expect(ids(run(pool).cands)).toEqual(['plain']);
    expect(ids(run(pool, slots[2]).cands)).toContain('calc');
  });

  it('в открытые не идут лёгкие', () => {
    const open = slot('o', 1, 5, 'O', 'EQ', { type: 'open' });
    const pool = [q('easy', 'E', 'BOND', { type: 'open', nct_difficulty: 1 }), q('hard', 'F', 'SO', { type: 'open', nct_difficulty: 3 })];
    expect(ids(strictCandidates(pool, [...slots, open], open, buildLinks(pool), null).cands)).toEqual(['hard']);
  });

  it('в остальных вариантах тот же тип ставится только там, где он не повторяет билет', () => {
    const all = [slot('a1', 1, 1, 'A', 'RTYPE'), slot('a2', 2, 1, 'A', 'RTYPE'), slot('x2', 2, 2, 'B', 'BOND'), slot('a3', 3, 1, 'A', 'RTYPE')];
    const pool = [q('n1', 'E', 'BOND'), q('n2', 'F', 'BOND'), q('n3', 'G', 'BOND')];
    const r = sameTypeElsewhere(all, all[0], pool[0], pool, null, buildLinks(pool), false, true);
    expect(r.changes.map((c) => c.slot.tqId)).toEqual(['a3']);
    expect(r.missing).toEqual([2]);
  });

  it('убрать тему: замены не повторяют типы и темы билета', () => {
    const all = [slot('a', 1, 1, 'A', 'RTYPE'), slot('b', 1, 2, 'A', 'BOND'), slot('c', 1, 3, 'C', 'MOL'), slot('d', 1, 4, 'D', 'SO'), slot('e', 1, 5, 'E', 'EQ')];
    const pool = [q('r1', 'C', 'RTYPE'), q('r2', 'D', 'RTYPE'), q('b1', 'D', 'BOND'), q('b2', 'E', 'BOND'), q('mol', 'E', 'GASMASS')];
    const plan = planNctTopicRemoval(all, 'A', pool, () => 'basic', () => false, ['C', 'D', 'E']);
    const got = plan.changes.map((c) => c.question!);
    expect(got.map((x) => x.nct_type)).toEqual(['RTYPE', 'BOND']);
    expect(new Set(got.map((x) => x.topic_id)).size).toBe(2);
  });
});
