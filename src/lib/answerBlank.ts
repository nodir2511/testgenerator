import { blankFor, type Composition } from '../../supabase/functions/_shared/omrScore';
import { keyKindOf, type KeyTicket } from './answerKey';

// Бланк ответов для печати (public/blanks/*.pdf) к набору билетов: кладётся в ZIP рядом с билетами и ключами,
// если состав билета совпадает с одним из бланков проверки по фото (BLANKS в _shared/omrScore.ts).

/** Состав билета по снимкам первого варианта (пустое место тоже занимает своё место в бланке) */
export function ticketComposition(t: KeyTicket | undefined): Composition | null {
  if (!t?.questions?.length) return null;
  const c: Composition = { test: 0, matching: 0, open: 0 };
  for (const q of t.questions) {
    const type = q.question_snapshot?.type;
    if (type === 'test' || type === 'matching' || type === 'open') c[type as keyof Composition] += 1;
  }
  return c;
}

/** Файл бланка (без .pdf) и подпись — по предмету и составу; null — подходящего бланка нет */
export function answerBlankFor(subjectName: string, comp: Composition | null): { file: string; label: string } | null {
  if (!comp || !blankFor(comp)) return null;
  const kind = keyKindOf(subjectName);
  const { test, matching, open } = comp;
  const n = test + matching + open;
  if (test === 8 && matching === 2 && open === 2) return kind === 'chem' || kind === 'phys' || kind === 'math' ? { file: 'chemphys-12', label: `${n} заданий` } : null;
  if (test === 18 && matching === 2 && open === 7) {
    if (kind === 'chem') return { file: 'chem-27', label: `${n} заданий` };
    if (kind === 'phys') return { file: 'phys-27', label: `${n} заданий` };
    if (kind === 'math') return { file: 'math-27', label: `${n} заданий` };
    return null;
  }
  if (test === 20 && matching === 4 && open === 2) {
    const file = kind === 'bio' ? 'bio-26' : kind === 'taj' ? 'taj-26' : kind === 'hist' ? 'hist-26' : kind === 'law' ? 'law-26' : kind === 'eng' ? 'eng-26' : null;
    return file ? { file, label: `${n} заданий` } : null;
  }
  return null;
}

/** Бланк для архива: [] — если бланка под этот состав нет или файл не скачался */
export async function blankArchiveExtras(tickets: KeyTicket[], subjectName: string): Promise<Array<{ name: string; blob: Blob }>> {
  const blank = answerBlankFor(subjectName, ticketComposition(tickets[0]));
  if (!blank) return [];
  try {
    const res = await fetch(`/blanks/${blank.file}.pdf`);
    if (!res.ok) return [];
    return [{ name: `Бланк ответов (${blank.label}).pdf`, blob: await res.blob() }];
  } catch {
    return [];
  }
}
