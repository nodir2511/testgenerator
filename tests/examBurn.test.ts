import { describe, expect, it } from 'vitest';
import { nextOpenPos, ticketFlagged, type ExamQ } from '../src/exam/examLogic';

const q = (id: string): ExamQ => ({ tqId: id, snapshot: { type: 'test' } } as ExamQ);
const questions = ['a', 'b', 'c', 'd'].map(q);
const nav = [0, 1, 2, 3];

describe('сгоревший вопрос: куда перейти дальше', () => {
  it('к следующему несгоревшему вопросу', () => {
    expect(nextOpenPos(nav, questions, new Set(['b']), 1, false)).toBe(2);
    expect(nextOpenPos(nav, questions, new Set(['b', 'c']), 1, false)).toBe(3);
  });
  it('впереди всё сгорело — к первому несгоревшему с начала', () => {
    expect(nextOpenPos(nav, questions, new Set(['d']), 3, false)).toBe(0);
    expect(nextOpenPos(nav, questions, new Set(['a', 'c', 'd']), 3, false)).toBe(1);
  });
  it('без возврата к вопросам — только вперёд; впереди ничего — остаёмся', () => {
    expect(nextOpenPos(nav, questions, new Set(['b']), 1, true)).toBe(2);
    expect(nextOpenPos(nav, questions, new Set(['d']), 3, true)).toBe(3);
  });
  it('сгорело всё — остаёмся на месте', () => {
    expect(nextOpenPos(nav, questions, new Set(['a', 'b', 'c', 'd']), 2, false)).toBe(2);
  });
});

describe('шапка билета краснеет после нарушения', () => {
  it('ни выходов, ни копирования, ни сгоревших вопросов — обычная шапка', () => {
    expect(ticketFlagged({ flagged: false, away: 0, copies: 0, burned: 0 })).toBe(false);
  });
  it('любое нарушение — красная, в том числе записанное сервером до перезахода', () => {
    expect(ticketFlagged({ flagged: true, away: 0, copies: 0, burned: 0 })).toBe(true);
    expect(ticketFlagged({ flagged: false, away: 1, copies: 0, burned: 0 })).toBe(true);
    expect(ticketFlagged({ flagged: false, away: 0, copies: 2, burned: 0 })).toBe(true);
    expect(ticketFlagged({ flagged: false, away: 0, copies: 0, burned: 1 })).toBe(true);
  });
});

describe('перезаход в билет со сгоревшими вопросами', () => {
  it('открывается первый несгоревший вопрос без ответа, а не сгоревший', async () => {
    const { ticketStartPos } = await import('../src/exam/examLogic');
    expect(ticketStartPos(questions, {}, new Set(['a']), false, 0)).toBe(1);
    expect(ticketStartPos(questions, { b: 'x' } as never, new Set(['a']), false, 0)).toBe(2);
    expect(ticketStartPos(questions, {}, new Set(), false, 0)).toBe(0);
  });
  it('без возврата к вопросам — с того места, до которого ученик дошёл (сервер)', async () => {
    const { ticketStartPos } = await import('../src/exam/examLogic');
    expect(ticketStartPos(questions, {}, new Set(['a']), true, 2)).toBe(2);
  });
});
