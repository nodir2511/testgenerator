import { describe, expect, it } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';
import { processGray } from '../src/lib/omr/process';
import { answersFromResult } from '../src/lib/omr/answers';
import type { OpenHint } from '../src/lib/omr/model';
import { answerQuiz, askedSamples, buildQuiz, corrected, quizProgress, shotAnswers, type Quiz } from '../src/tg/check/questions';
import { liveMarks } from '../src/tg/check/liveMarks';
import { scoreAnswers, type TicketKey } from '../supabase/functions/_shared/omrScore';
import { LETTERS, type Ok } from '../src/tg/check/logic';
import { render } from './omrRender';

// Та же заготовка, что в checkLiveMarks.test.ts: лист читается без сомнений и без замечаний к снимку
const L = OMR_LAYOUTS.chem;
const { img, truth } = render(L, 11, 3, { glyphs: true });
const res: Ok = processGray(img, ['chem']).res!;
const variant = truth.variant!;
const rightKey = (): TicketKey => ({
  tests: truth.tests.map((t) => t ?? 'A'),
  matching: truth.matching.map((r) => r.map((x) => String(x ?? 1))),
  open: truth.openText.map((t) => t || '1'),
});
const copy = (r: Ok): Ok => ({ ...r, tests: r.tests.map((t) => ({ ...t })), matching: r.matching.map((m) => ({ ...m, rows: m.rows.map((x) => ({ ...x })) })), variant: { ...r.variant } });
const marked = truth.tests.findIndex((t) => t !== null);
const hint = (text: string, unsure = false): OpenHint => ({ text, unsure, digits: [...text].map((d) => ({ digit: Number(d), unsure })) });
const hints = truth.openText.map((t) => (t ? hint(t) : null));
const keys = { [variant]: rightKey() };
const firstOpen = hints.findIndex((h) => h);
const unsureOpen = hints.map((x, i) => (i === firstOpen ? hint(x!.text, true) : x));
const kinds = (q: Quiz) => q.list.map((x) => x.kind);
const all = (q: Quiz, ...values: Array<string | null>) => values.reduce(answerQuiz, q);

describe('вопросы в камере: что спросить у учителя', () => {
  it('чистый лист — вопросов нет, вариант и ответы готовы к сохранению', () => {
    expect(firstOpen).toBeGreaterThanOrEqual(0);
    const q = buildQuiz(res, hints, keys);
    expect(q.list).toEqual([]);
    expect(q.ticket).toBe(variant);
    expect(q.answers).toEqual(shotAnswers(res, hints));
    expect(quizProgress(q)).toBeNull();
  });

  it('для варианта нет ключа — выбрать из тех, для которых ключ есть', () => {
    const q = buildQuiz(res, hints, { [variant + 1]: rightKey(), [variant + 2]: rightKey() });
    expect(q.ticket).toBeNull();
    expect(q.list).toEqual([{ kind: 'variant', id: 'v', note: `На бланке отмечен вариант ${variant}, ключа для него нет`, read: null, options: [String(variant + 1), String(variant + 2)] }]);
    const a = answerQuiz(q, String(variant + 2));
    expect(a.ticket).toBe(variant + 2);
    expect(a.at).toBe(1);
  });

  it('вариант: не отмечен, отмечено несколько, отмечен бледно', () => {
    const ask = (v: Partial<Ok['variant']>) => { const r = copy(res); r.variant = { ...r.variant, ...v }; return buildQuiz(r, hints, keys); };
    expect(ask({ answer: null }).list[0]).toMatchObject({ kind: 'variant', note: 'Вариант на бланке не отмечен', read: null });
    expect(ask({ answer: 'multi' }).list[0]).toMatchObject({ kind: 'variant', note: 'На бланке отмечено несколько вариантов', read: null });
    const pale = ask({ unsure: true });
    expect(pale.list[0]).toMatchObject({ kind: 'variant', note: 'Вариант отмечен бледно', read: String(variant), options: [String(variant)] });
    expect(pale.ticket).toBeNull();
  });

  it('бледная отметка: камера называет прочитанную букву', () => {
    const r = copy(res);
    r.tests[marked].unsure = true;
    const q = buildQuiz(r, hints, keys);
    const letter = String(res.tests[marked].answer);
    expect(q.list).toEqual([{ kind: 'mark', id: `t${marked}`, part: 'test', index: marked, row: 0, label: String(res.tests[marked].q), read: letter }]);
    expect(q.answers.tests[marked]).toBe(letter);
    expect(answerQuiz(q, null).answers.tests[marked]).toBeNull();
    expect(answerQuiz(q, letter).answers.tests[marked]).toBe(letter);
  });

  it('в строке отмечены две клетки и больше — ответ неверный, учителя об этом не спрашивают', () => {
    const r = copy(res);
    r.tests[marked] = { ...r.tests[marked], answer: 'multi', candidates: ['A', 'C'] };
    r.matching[0].rows[1] = { ...r.matching[0].rows[1], answer: 'multi', candidates: [2, 5] };
    const q = buildQuiz(r, hints, keys);
    expect(q.list).toEqual([]); // лист сохраняется сам
    expect(q.answers.tests[marked]).toBeNull();
    expect(q.answers.matching[0][1]).toBeNull();
    const s = scoreAnswers(rightKey(), q.answers);
    expect(s.tests[marked]).toBe(false);
    expect(s.matching[0][1]).toBe(false);
  });

  it('бледная отметка в соответствии — вопрос о своей строке', () => {
    const i = truth.matching.findIndex((m) => m.some((x) => x !== null)), row = truth.matching[i].findIndex((x) => x !== null);
    const r = copy(res);
    r.matching[i].rows[row].unsure = true;
    const q = buildQuiz(r, hints, keys);
    expect(q.list).toEqual([{ kind: 'mark', id: `m${i}.${row}`, part: 'matching', index: i, row, label: `${res.matching[i].q}${LETTERS[row]}`, read: String(truth.matching[i][row]) }]);
    expect(answerQuiz(q, '5').answers.matching[i][row]).toBe('5');
  });

  it('цифра с сомнением: один вопрос на открытый ответ, в ответе только цифры по числу клеток', () => {
    const q = buildQuiz(res, unsureOpen, keys);
    const max = res.open[firstOpen].boxes.length;
    expect(q.list).toEqual([{ kind: 'open', id: `o${firstOpen}`, index: firstOpen, label: String(res.open[firstOpen].q), text: hints[firstOpen]!.text, max }]);
    const a = answerQuiz(q, ' 5x7 ');
    expect(a.answers.open[firstOpen]).toBe('57'.slice(0, max));
    expect(a.openAsked).toEqual([firstOpen]);
    expect(answerQuiz(q, '').answers.open[firstOpen]).toBe('');
  });

  it('порядок: вариант → отметки → открытые → повтор; счётчик считает только вопросы об ответах', () => {
    const r = copy(res);
    r.variant.unsure = true;
    r.tests[marked].unsure = true;
    const q = buildQuiz(r, unsureOpen, keys, { n: 5, score: 17, max: 20 });
    expect(kinds(q)).toEqual(['variant', 'mark', 'open', 'twin']);
    expect(q.list[3]).toEqual({ kind: 'twin', id: 'twin', text: 'Такой же лист уже сохранён (№ 5, 17 из 20). Сохранить ещё один?' });
    expect(quizProgress(q)).toEqual({ n: 1, of: 3 });
    expect(quizProgress(all(q, String(variant), null))).toEqual({ n: 3, of: 3 });
    expect(quizProgress(all(q, String(variant), null, '1'))).toBeNull(); // повтор — не вопрос об ответе
    const end = all(q, String(variant), null, '1', 'save');
    expect(end.at).toBe(4);
    expect(answerQuiz(end, 'x')).toBe(end);
  });

  it('повтор чистого листа — один вопрос; без номера текст короче', () => {
    expect(kinds(buildQuiz(res, hints, keys, { n: 5, score: 17, max: 20 }))).toEqual(['twin']);
    expect(buildQuiz(res, hints, keys, { score: 17, max: 20 }).list[0]).toMatchObject({ text: 'Такой же лист уже сохранён (17 из 20). Сохранить ещё один?' });
  });

  it('несколько бланков в кадре — только переснять', () => {
    const r = copy(res);
    r.tests[marked].unsure = true;
    const q = buildQuiz({ ...r, more: true }, hints, keys);
    expect(q.list).toHaveLength(1);
    expect(q.list[0]).toMatchObject({ kind: 'block', title: 'На фото несколько бланков', pass: false });
  });

  it('снимок читается ненадёжно — переснять или всё равно проверить; исчёрканный лист не остаётся без выхода', () => {
    const far = buildQuiz({ ...res, quality: { ...res.quality, pxPerMm: 3 } }, hints, keys);
    expect(far.list).toHaveLength(1);
    expect(far.list[0]).toMatchObject({ kind: 'block', title: 'Снимок читается ненадёжно', pass: true });
    expect((far.list[0] as { lines: string[] }).lines[0]).toContain('слишком далеко');
    expect(answerQuiz(far, 'pass').at).toBe(1);
    // Ученик сам отметил по два кружка в трёх строках: переснимать бесполезно
    const r = copy(res);
    for (const i of [0, 1, 2]) r.tests[i] = { ...r.tests[i], answer: 'multi', candidates: undefined };
    const messy = buildQuiz(r, hints, keys);
    expect(kinds(messy)).toEqual(['block']); // сами двойные отметки — просто неверные ответы
    expect(messy.list[0]).toMatchObject({ pass: true });
    expect(quizProgress(messy)).toBeNull();
    expect(answerQuiz(messy, 'pass').at).toBe(1);
  });
});

describe('вопросы в камере: что сохранить и показать', () => {
  it('лист так, как его исправил учитель: сомнений на кадре не остаётся', () => {
    const r = copy(res);
    r.variant.unsure = true;
    r.tests[marked].unsure = true;
    const q = all(buildQuiz(r, unsureOpen, keys), String(variant), null, '7');
    const fixed = corrected(r, unsureOpen, q);
    expect(fixed.res.variant).toMatchObject({ answer: variant, unsure: false });
    expect(fixed.res.tests[marked]).toMatchObject({ answer: null, unsure: false });
    expect(fixed.hints[firstOpen]).toMatchObject({ text: '7', unsure: false });
    expect(answersFromResult(fixed.res).tests).toEqual(q.answers.tests);
    expect(answersFromResult(fixed.res).matching).toEqual(q.answers.matching);
    const view = liveMarks(fixed.res, L, keys, fixed.hints);
    expect(view.counts.warn).toBe(0);
    expect(view.marks.some((m) => m.id === `t${marked}`)).toBe(false);
    // Двойная отметка остаётся на кадре — красной: учитель видит, за что снят балл
    const two = copy(res);
    const pick = truth.tests.findIndex((t, i) => t !== null && i !== marked);
    two.tests[pick] = { ...two.tests[pick], answer: 'multi', candidates: ['A', 'C'] };
    const kept = corrected(two, hints, buildQuiz(two, hints, keys));
    expect(liveMarks(kept.res, L, keys, kept.hints).marks.filter((m) => m.id === `t${pick}`).map((m) => m.tone)).toEqual(['bad', 'bad']);
    expect(r.tests[marked].unsure).toBe(true); // исходный лист не тронут
  });

  it('картинки цифр на обучение — только по открытым ответам, о которых спросили', () => {
    const cells = res.open[firstOpen].boxes.filter((b) => b.hasDigit).length;
    const q = buildQuiz(res, unsureOpen, keys);
    const other = '9'.repeat(cells) === hints[firstOpen]!.text ? '8'.repeat(cells) : '9'.repeat(cells);
    // Учитель исправил число — берём все его клетки; остальные открытые ответы он не видел
    expect(askedSamples(res, unsureOpen, answerQuiz(q, other))).toHaveLength(cells);
    // Подтвердил «с сомнением» как есть — такие клетки не берём (правило collectSamples)
    expect(askedSamples(res, unsureOpen, answerQuiz(q, hints[firstOpen]!.text))).toHaveLength(0);
    expect(askedSamples(res, hints, buildQuiz(res, hints, keys))).toEqual([]);
  });

  it('ответы для сохранения: отметки со снимка, числа — из подсказок', () => {
    const a = shotAnswers(res, hints);
    expect(a.tests).toEqual(answersFromResult(res).tests);
    expect(a.matching).toEqual(answersFromResult(res).matching);
    expect(a.open).toEqual(hints.map((h) => h?.text ?? ''));
  });
});
