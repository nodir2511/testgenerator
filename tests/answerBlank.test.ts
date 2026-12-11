import { describe, expect, it } from 'vitest';
import { answerBlankFor, ticketComposition } from '../src/lib/answerBlank';

const ticket = (test: number, matching: number, open: number) => ({
  ticket_number: 1,
  questions: [
    ...Array.from({ length: test }, () => ({ question_snapshot: { type: 'test' } })),
    ...Array.from({ length: matching }, () => ({ question_snapshot: { type: 'matching' } })),
    ...Array.from({ length: open }, () => ({ question_snapshot: { type: 'open', empty: true } })),
  ],
});

describe('бланк ответов к набору', () => {
  it('состав считается по первому варианту, пустое место тоже считается', () => {
    expect(ticketComposition(ticket(20, 4, 2))).toEqual({ test: 20, matching: 4, open: 2 });
    expect(ticketComposition(undefined)).toBeNull();
  });
  it('бланк подбирается по предмету и составу', () => {
    expect(answerBlankFor('Химия', { test: 18, matching: 2, open: 7 })?.file).toBe('chem-27');
    expect(answerBlankFor('Математика', { test: 18, matching: 2, open: 7 })?.file).toBe('math-27');
    expect(answerBlankFor('Физика', { test: 18, matching: 2, open: 7 })?.file).toBe('phys-27');
    expect(answerBlankFor('Физика', { test: 8, matching: 2, open: 2 })?.file).toBe('chemphys-12');
    expect(answerBlankFor('Математика', { test: 8, matching: 2, open: 2 })?.file).toBe('chemphys-12');
    expect(answerBlankFor('Биология', { test: 20, matching: 4, open: 2 })?.file).toBe('bio-26');
    expect(answerBlankFor('Забони англисӣ', { test: 20, matching: 4, open: 2 })?.file).toBe('eng-26');
    expect(answerBlankFor('Забони тоҷикӣ', { test: 20, matching: 4, open: 2 })?.file).toBe('taj-26');
  });
  it('нестандартный состав или чужой предмет — без бланка', () => {
    expect(answerBlankFor('Химия', { test: 10, matching: 0, open: 0 })).toBeNull();
    expect(answerBlankFor('Биология', { test: 8, matching: 2, open: 2 })).toBeNull();
    expect(answerBlankFor('Химия', { test: 20, matching: 4, open: 2 })).toBeNull();
  });
});
