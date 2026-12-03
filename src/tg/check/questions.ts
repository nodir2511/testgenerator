// Вопросы в камере: о чём спросить учителя, прежде чем сохранить лист, и как применить его ответы (чистая логика, проверяется тестами).
import type { Answers, TicketKey } from '../../../supabase/functions/_shared/omrScore';
import { MORE_TEXT, answersFromResult, qualityWarnings, variantFromResult } from '../../lib/omr/answers';
import { collectSamples, type DigitSampleOut, type OpenHint } from '../../lib/omr/model';
import type { Picked } from '../../lib/omr/types';
import { doubtRows, setMatch, setOpen, setTest, type CellId, type Ok } from './logic';

type Hints = Array<OpenHint | null>;

/**
 * block — снимок плохой: переснять (pass — можно и «всё равно проверить»); variant — какой вариант;
 * mark — бледная отметка: есть она или нет (read — что прочитала камера); open — какое число в клетках; twin — такой лист уже сохранён.
 * Строка, где отмечены две клетки и больше, вопросом не становится: это неверный ответ (в ответах null).
 */
export type Question =
  | { kind: 'block'; id: 'block'; title: string; lines: string[]; pass: boolean }
  | { kind: 'variant'; id: 'v'; note: string; read: string | null; options: string[] }
  | { kind: 'mark'; id: CellId; part: 'test' | 'matching'; index: number; row: number; label: string; read: string }
  | { kind: 'open'; id: CellId; index: number; label: string; text: string; max: number }
  | { kind: 'twin'; id: 'twin'; text: string };

/** Вопросы по одному листу и то, что уже отвечено. at === list.length — вопросов больше нет, лист можно сохранять */
export interface Quiz {
  list: Question[];
  at: number;
  /** Вариант, по ключу которого считать балл; null — ещё не выбран */
  ticket: number | null;
  answers: Answers;
  /** Открытые ответы, которые учитель видел в вопросе: только по ним цифры идут на обучение */
  openAsked: number[];
}

/** Ответы листа так, как они уйдут в check_save: отметки + числа, прочитанные сетью (нет подсказки — пустая строка) */
export function shotAnswers(res: Ok, hints: Hints): Answers {
  const a = answersFromResult(res);
  return { ...a, open: a.open.map((_, i) => hints[i]?.text ?? '') };
}

function variantQuestion(res: Ok, keys: Record<number, TicketKey>): Question | null {
  const read = variantFromResult(res);
  if (read !== null && !res.variant.unsure && keys[read]) return null;
  const note = res.variant.answer === 'multi' ? 'На бланке отмечено несколько вариантов'
    : read === null ? 'Вариант на бланке не отмечен'
      : !keys[read] ? `На бланке отмечен вариант ${read}, ключа для него нет` : 'Вариант отмечен бледно';
  const options = Object.keys(keys).sort((a, b) => Number(a) - Number(b));
  return { kind: 'variant', id: 'v', note, read: read !== null && keys[read] ? String(read) : null, options };
}

/**
 * Что спросить по снимку. twin — уже сохранённая работа с тем же отпечатком.
 * Пустой список — лист чистый. Порядок всегда один: снимок → вариант → отметки → открытые ответы → повтор.
 */
export function buildQuiz(res: Ok, hints: Hints, keys: Record<number, TicketKey>, twin?: { n?: number; score: number; max: number } | null): Quiz {
  const list: Question[] = [];
  const answers = shotAnswers(res, hints);
  const ask = variantQuestion(res, keys);
  const quiz = (): Quiz => ({ list, at: 0, ticket: ask ? null : variantFromResult(res), answers, openAsked: [] });
  if (res.more) {
    // Какой из бланков прочитан, учитель не знает — спрашивать по нему нечего
    list.push({ kind: 'block', id: 'block', title: 'На фото несколько бланков', lines: [MORE_TEXT], pass: false });
    return quiz();
  }
  const warnings = qualityWarnings(res);
  // Лист, где ученик сам наставил двойных отметок, пересъёмка не исправит, поэтому из замечания есть второй выход — проверить как есть
  if (warnings.length) list.push({ kind: 'block', id: 'block', title: 'Снимок читается ненадёжно', lines: warnings, pass: true });
  if (ask) list.push(ask);
  for (const d of doubtRows(res, false)) {
    if (d.why !== 'unsure') continue;
    const p: Picked = d.kind === 'test' ? res.tests[d.index] : res.matching[d.index].rows[d.row];
    list.push({ kind: 'mark', id: d.id, part: d.kind, index: d.index, row: d.row, label: d.label, read: String(p.answer) });
  }
  hints.forEach((h, i) => {
    if (h?.unsure) list.push({ kind: 'open', id: `o${i}`, index: i, label: String(res.open[i].q), text: h.text, max: res.open[i].boxes.length });
  });
  if (twin) list.push({ kind: 'twin', id: 'twin', text: `Такой же лист уже сохранён (${twin.n ? `№ ${twin.n}, ` : ''}${twin.score} из ${twin.max}). Сохранить ещё один?` });
  return quiz();
}

/** Ответ на текущий вопрос: отметка — буква или цифра (null — пусто), открытый — число, вариант — его номер; у block и twin значение не важно */
export function answerQuiz(q: Quiz, value: string | null): Quiz {
  const now = q.list[q.at];
  if (!now) return q;
  const next = { ...q, at: q.at + 1 };
  switch (now.kind) {
    case 'variant': return { ...next, ticket: Number(value) };
    case 'mark': return { ...next, answers: now.part === 'test' ? setTest(q.answers, now.index, value) : setMatch(q.answers, now.index, now.row, value) };
    case 'open': return { ...next, answers: setOpen(q.answers, now.index, value ?? '', now.max), openAsked: [...q.openAsked, now.index] };
    default: return next;
  }
}

/** «вопрос 2 из 3»: считаются только вопросы об ответах листа; на замечании к снимку и на повторе — null */
export function quizProgress(q: Quiz): { n: number; of: number } | null {
  const real = (x: Question) => x.kind !== 'block' && x.kind !== 'twin';
  const now = q.list[q.at];
  if (!now || !real(now)) return null;
  return { n: q.list.slice(0, q.at + 1).filter(real).length, of: q.list.filter(real).length };
}

/** Лист так, как его исправил учитель: по нему рисуются кружки на итоговом кадре — на экране то же, что сохранено */
export function corrected(res: Ok, hints: Hints, q: Quiz): { res: Ok; hints: Hints } {
  const sure = <T extends Picked>(p: T, answer: string | number | null): T => ({ ...p, answer, unsure: false, candidates: undefined });
  return {
    res: {
      ...res,
      variant: q.ticket === null ? res.variant : sure(res.variant, q.ticket),
      // Двойная отметка остаётся как есть: на кадре она красная, в ответах — null
      tests: res.tests.map((t, i) => (t.answer === 'multi' ? t : sure(t, q.answers.tests[i]))),
      matching: res.matching.map((m, i) => ({ ...m, rows: m.rows.map((r, j) => (r.answer === 'multi' ? r : sure(r, q.answers.matching[i][j]))) })),
    },
    hints: hints.map((h, i) => (h ? { ...h, text: q.answers.open[i], unsure: false } : null)),
  };
}

/** Картинки цифр для обучения — по правилу collectSamples, но только с открытых ответов, о которых спросили учителя */
export function askedSamples(res: Ok, hints: Hints, q: Quiz): DigitSampleOut[] {
  const at = q.openAsked;
  return collectSamples(at.map((i) => res.open[i]), at.map((i) => q.answers.open[i]), at.map((i) => hints[i]));
}
