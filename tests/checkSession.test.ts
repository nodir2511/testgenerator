import { describe, expect, it } from 'vitest';
import { ALIKE_HINT, SESSION_START, footText, judge, savePayload, savedTitle, step, stillText, twinOf, unsaved, type SessionEvent } from '../src/tg/check/session';

const shot = { n: 5, ticket: 2, print: 'P5' };
const run = (...e: SessionEvent[]) => e.reduce(step, SESSION_START);
const savedState = run({ type: 'shoot' }, { type: 'clean', shot, expect: 17 }, { type: 'saved', id: 'a', score: 17, max: 20 });
const none = { type: 'probe', seen: 'none' } as const, same = { type: 'probe', seen: 'same' } as const, other = { type: 'probe', seen: 'other' } as const;
const asking = run({ type: 'shoot' }, { type: 'ask', print: 'P6' });

describe('съёмка в камере: состояния', () => {
  it('чистый лист: читаю → сохраняю → результат с баллом сервера', () => {
    const saving = run({ type: 'shoot' }, { type: 'clean', shot, expect: 17 });
    expect(stillText(saving)).toEqual({ tone: 'busy', title: 'Сохраняю…', sub: '№ 5 · вариант 2', locked: true, buttons: [] });
    expect(savedState).toMatchObject({ phase: 'result', saved: { id: 'a', n: 5, ticket: 2, score: 17, max: 20 }, keyChanged: false, lastPrint: 'P5' });
    expect(stillText(savedState)).toEqual({ tone: 'ok', title: '17 из 20', sub: '№ 5 · вариант 2', locked: false, buttons: ['undo'] });
  });

  it('пока кадр живой или читается, панели нет', () => {
    expect(stillText(SESSION_START)).toBeNull();
    expect(stillText(run({ type: 'shoot' }))).toBeNull();
    expect(footText(SESSION_START)).toBeNull();
  });

  it('сервер посчитал другой балл — об этом сказано', () => {
    const s = run({ type: 'shoot' }, { type: 'clean', shot, expect: 17 }, { type: 'saved', id: 'a', score: 15, max: 20 });
    expect(stillText(s)).toMatchObject({ tone: 'warn', title: '15 из 20' });
    expect(stillText(s)!.sub).toContain('ключ на сервере изменился');
  });

  it('лист с вопросами: кадр замер, пока учитель не ответит; касание, пробы и кнопка съёмки не действуют', () => {
    expect(asking).toMatchObject({ phase: 'ask', shot: { ticket: null, print: 'P6' }, lastPrint: 'P6', last: null });
    expect(stillText(asking)).toBeNull(); // панель вопроса рисует хозяин камеры
    for (const e of [{ type: 'tap' }, none, other, { type: 'shoot' }, { type: 'saved', id: 'z', score: 1, max: 20 }] as SessionEvent[]) expect(step(asking, e)).toBe(asking);
  });

  it('ответы даны: сохраняю по выбранному варианту → результат', () => {
    const saving = step(asking, { type: 'answered', n: 6, ticket: 2, expect: 17 });
    expect(stillText(saving)).toMatchObject({ title: 'Сохраняю…', sub: '№ 6 · вариант 2', locked: true });
    const done = step(saving, { type: 'saved', id: 'b', score: 17, max: 20 });
    expect(done).toMatchObject({ phase: 'result', saved: { id: 'b', n: 6, ticket: 2, score: 17 }, keyChanged: false });
    expect(stillText(done)).toMatchObject({ title: '17 из 20', buttons: ['undo'] });
    expect(step(SESSION_START, { type: 'answered', n: 6, ticket: 2, expect: 17 })).toBe(SESSION_START);
  });

  it('кадр с итогом стоит, пока листа нет в кадре: учитель отмечает на нём ошибки', () => {
    const away = [none, none, none, none, none].reduce(step, savedState);
    expect(away.phase).toBe('result');
    expect(stillText(away)).toEqual(stillText(savedState));
    expect(step(away, none)).toBe(away); // лишних перерисовок нет
    expect(step(savedState, same)).toBe(savedState);
    expect([none, same, none, none].reduce(step, savedState).phase).toBe('result'); // лист вернули под камеру и снова убрали
    const asked = step(step(asking, { type: 'answered', n: 6, ticket: 2, expect: 17 }), { type: 'saved', id: 'b', score: 17, max: 20 });
    expect([none, none, none].reduce(step, asked).phase).toBe('result');
    expect([same, none, none].reduce(step, asked).phase).toBe('result');
    expect([none, other, other].reduce(step, asked)).toMatchObject({ phase: 'aim', arm: 1 });
    expect(step(asked, { type: 'tap' }).phase).toBe('aim');
  });

  it('«Переснять» в вопросе: снимок выброшен, автоснимок взведён заново', () => {
    expect(step(asking, { type: 'retake' })).toMatchObject({ phase: 'aim', shot: null, lastPrint: '', arm: 1 });
  });

  it('«Не сохранять» на повторе: лист ещё лежит — сам он снова не снимется', () => {
    const s = step(asking, { type: 'skip' });
    expect(s).toMatchObject({ phase: 'aim', shot: null, lastPrint: 'P6', arm: 0 });
    expect(judge({ auto: true, print: 'P6', lastPrint: s.lastPrint, questions: 1 })).toBe('ignore');
    expect(step(savedState, { type: 'skip' })).toBe(savedState);
  });

  it('кадр отмирает по двум пробам подряд с другим листом и по касанию', () => {
    expect(step(savedState, other).phase).toBe('result'); // одна проба не в счёт
    expect([other, other].reduce(step, savedState)).toMatchObject({ phase: 'aim', shot: null, arm: 1 });
    expect([none, none, none, other, other].reduce(step, savedState)).toMatchObject({ phase: 'aim', arm: 1 }); // лист унесли, потом положили следующий
    // Не подряд: лист заслонили рукой или проба разошлась со снимком
    expect([other, none, other].reduce(step, savedState).phase).toBe('result');
    expect([other, same, other].reduce(step, savedState).phase).toBe('result');
    const tapped = step(savedState, { type: 'tap' });
    expect(tapped).toMatchObject({ phase: 'aim', shot: null, arm: 0 });
    expect(footText(tapped)).toEqual({ text: '№ 5: 17 из 20', id: 'a' });
  });

  it('лист убрали и положили похожий: кадр стоит, но подсказка говорит, как снять другую работу', () => {
    const back = [none, none, same].reduce(step, savedState);
    expect(back.phase).toBe('result');
    expect(stillText(back)).toMatchObject({ title: '17 из 20', hint: ALIKE_HINT });
    expect(step(back, same)).toBe(back);
    // Одна проба без листа — не «убрали»: лист просто дрогнул
    expect(stillText([none, same].reduce(step, savedState))!.hint).toBeUndefined();
    // Похожий лист убрали — подсказка прежняя
    expect(stillText([none, none].reduce(step, back))!.hint).toBeUndefined();
    // Следующая работа начинается без подсказки
    const next = [{ type: 'shoot' }, { type: 'clean', shot: { n: 6, ticket: 2, print: 'P6' }, expect: 3 }, { type: 'saved', id: 'b', score: 3, max: 20 }] as SessionEvent[];
    expect(stillText(next.reduce(step, back))!.hint).toBeUndefined();
  });

  it('строка о прошлой работе живёт, пока не принят следующий лист', () => {
    const next = step(step(savedState, { type: 'tap' }), { type: 'shoot' });
    expect(footText(next)).toEqual({ text: '№ 5: 17 из 20', id: 'a' });
    expect(footText(step(next, { type: 'unread' }))).not.toBeNull();
    expect(step(next, { type: 'clean', shot: { n: 6, ticket: 1, print: 'P6' }, expect: 3 }).last).toBeNull();
    expect(step(next, { type: 'ask', print: 'P6' }).last).toBeNull();
  });

  it('сохранение не удалось: повторить или переснять; закрывать нельзя молча', () => {
    const f = run({ type: 'shoot' }, { type: 'clean', shot, expect: 17 }, { type: 'saveFailed', note: 'Нет связи' });
    expect(stillText(f)).toEqual({ tone: 'error', title: 'Не удалось сохранить', sub: 'Нет связи', locked: true, buttons: ['retry', 'retake'] });
    expect(unsaved(f)).toBe(true);
    expect(unsaved(savedState)).toBe(false);
    expect(step(f, { type: 'retry' }).phase).toBe('saving');
    expect(step(f, { type: 'retake' })).toMatchObject({ phase: 'aim', lastPrint: '', arm: 1 });
    expect(step(f, { type: 'tap' })).toBe(f);
    expect(step(f, { type: 'probe', seen: 'none' })).toBe(f);
    expect(step(f, { type: 'shoot' })).toBe(f);
  });

  it('лишние события не меняют состояние', () => {
    const late = { type: 'saved', id: 'z', score: 1, max: 20 } as const;
    expect(step(SESSION_START, late)).toBe(SESSION_START); // камеру закрыли
    expect(step(savedState, late)).toBe(savedState); // ответ пришёл второй раз
    const reading = step(savedState, { type: 'shoot' });
    expect(step(reading, late)).toBe(reading); // уже снимают следующий лист
    expect(step(reading, { type: 'shoot' })).toBe(reading); // двойное нажатие
    expect(step(savedState, { type: 'closed' })).toMatchObject({ phase: 'aim', last: null, lastPrint: '', shot: null });
  });

  it('отмена: работа уходит с кадра, тот же лист можно снять заново', () => {
    const s = step(savedState, { type: 'undone', id: 'a' });
    expect(s).toMatchObject({ phase: 'aim', saved: null, last: null, lastPrint: '' });
    expect(step(savedState, { type: 'undone', id: 'другая' })).toBe(savedState);
    expect(judge({ auto: true, print: 'P5', lastPrint: s.lastPrint, questions: 0 })).toBe('clean');
    // Отмена из строки под живым кадром
    const aim = step(savedState, { type: 'tap' });
    expect(footText(step(aim, { type: 'undone', id: 'a' }))).toBeNull();
  });
});

describe('съёмка в камере: что делать со снимком', () => {
  it('тот же лист автоснимком — ничего; есть вопросы — спросить; иначе сохранить', () => {
    expect(judge({ auto: true, print: 'P5', lastPrint: 'P5', questions: 1 })).toBe('ignore');
    expect(judge({ auto: false, print: 'P5', lastPrint: 'P5', questions: 1 })).toBe('ask'); // кнопкой — значит, учитель хочет снять именно его
    expect(judge({ auto: true, print: 'P8', lastPrint: 'P7', questions: 2 })).toBe('ask');
    expect(judge({ auto: true, print: 'P8', lastPrint: 'P7', questions: 0 })).toBe('clean');
  });

  it('повтор ищется среди всех работ съёмки, а не только у предыдущей', () => {
    const prior = [{ print: 'P5', n: 5, score: 17, max: 20 }, { print: 'P6', n: 6, score: 3, max: 20 }, { n: 7, score: 1, max: 20 }];
    expect(twinOf(prior, 'P5')).toBe(prior[0]);
    expect(twinOf(prior, 'P9')).toBeNull();
    expect(twinOf(prior, '')).toBeNull();
  });

  it('тело запроса: без имени; ключ уходит только у своего ключа', () => {
    const comp = { test: 18, matching: 2, open: 7 }, answers = { tests: ['A'], matching: [], open: [] }, key = { tests: ['A'], matching: [], open: [] };
    expect(savePayload({ kind: 'set', batchId: 'b1', comp, keys: { 2: key } }, 'chem', 2, answers)).toEqual({ batchId: 'b1', ticketNumber: 2, comp, layout: 'chem', student: '', answers });
    expect(savePayload({ kind: 'custom', comp, keys: { 2: key } }, 'chem', 2, answers)).toMatchObject({ key, ticketNumber: 2, student: '' });
    expect(savePayload({ kind: 'set', batchId: 'b1', comp, keys: { 2: key } }, 'chem', 2, answers, 'Каримов')).toMatchObject({ student: 'Каримов' });
    // Ежедневный тест: ключ сервер берёт из теста, у работы — тест и съёмка
    expect(savePayload({ kind: 'daily', dailyTestId: 't', sessionId: 's', comp, keys: { 2: key } }, 'chemphys', 2, answers)).toEqual({ dailyTestId: 't', sessionId: 's', ticketNumber: 2, comp, layout: 'chemphys', student: '', answers });
  });

  it('название работы в итоге', () => {
    expect(savedTitle({ student: 'Каримов', n: 5 })).toBe('Каримов');
    expect(savedTitle({ student: '', n: 5 })).toBe('№ 5');
    expect(savedTitle({ student: '' })).toBe('Без имени');
  });
});
