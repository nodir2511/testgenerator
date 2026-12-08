import { describe, it, expect } from 'vitest';
import { ctxSelect, splitCtx } from '../supabase/functions/_shared/exam';

// Запрос ученика к tg-exam читает запуск, свою попытку, номер варианта и (для save, focus, advance) вопросы билета
// одним запросом к базе вместо трёх: функция в Сеуле, но каждое обращение к базе — отдельный путь туда и обратно.
describe('ctxSelect', () => {
  it('попытка ученика вложена в запуск, номер варианта — в попытку', () => {
    const s = ctxSelect('code, closed_at', 'id, ticket_id', false);
    expect(s).toBe('code, closed_at, attempts:exam_attempts(id, ticket_id, ticket:tickets(ticket_number))');
  });

  it('с вопросами — вопросы билета вложены в вариант', () => {
    const s = ctxSelect('code', 'id', true);
    expect(s).toBe('code, attempts:exam_attempts(id, ticket:tickets(ticket_number, questions:ticket_questions(id, order_index, question_snapshot)))');
  });
});

describe('splitCtx', () => {
  const link = { code: 'ABC', closed_at: null };

  it('нет строки запуска — null', () => {
    expect(splitCtx(null)).toBeNull();
  });

  it('ученик ещё не входил — попытки нет, вопросов нет', () => {
    expect(splitCtx({ ...link, attempts: [] })).toEqual({ link, attempt: null, questions: null });
  });

  it('попытка с номером варианта; вопросов не просили', () => {
    const r = splitCtx({ ...link, attempts: [{ id: 'a1', ticket_id: 't1', ticket: { ticket_number: 3 } }] });
    expect(r).toEqual({ link, attempt: { id: 'a1', ticket_id: 't1', ticket: { ticket_number: 3 } }, questions: null });
  });

  it('вопросы — по order_index, id строкой; в попытке остаётся только номер варианта', () => {
    const r = splitCtx({
      ...link,
      attempts: [{
        id: 'a1', ticket_id: 't1',
        ticket: {
          ticket_number: 2,
          questions: [
            { id: 'q2', order_index: 2, question_snapshot: { type: 'test', n: 2 } },
            { id: 'q0', order_index: 0, question_snapshot: { type: 'test', n: 0 } },
            { id: 'q1', order_index: 1, question_snapshot: null },
          ],
        },
      }],
    });
    expect(r?.attempt).toEqual({ id: 'a1', ticket_id: 't1', ticket: { ticket_number: 2 } });
    expect(r?.questions).toEqual([
      { tqId: 'q0', snapshot: { type: 'test', n: 0 } },
      { tqId: 'q1', snapshot: null },
      { tqId: 'q2', snapshot: { type: 'test', n: 2 } },
    ]);
  });

  it('вариант удалён — номер null, вопросов нет', () => {
    const r = splitCtx({ ...link, attempts: [{ id: 'a1', ticket_id: 't1', ticket: null }] });
    expect(r).toEqual({ link, attempt: { id: 'a1', ticket_id: 't1', ticket: null }, questions: null });
  });

  it('пустой билет при запрошенных вопросах — пустой список', () => {
    const r = splitCtx({ ...link, attempts: [{ id: 'a1', ticket_id: 't1', ticket: { ticket_number: 1, questions: [] } }] });
    expect(r?.questions).toEqual([]);
  });
});
