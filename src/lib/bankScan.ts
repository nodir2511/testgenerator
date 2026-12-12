import { supabase } from './supabase';
import { fetchAllPages } from './fetchAllPages';
import { questionIssues, ISSUE_LABELS, type IssueCode } from './questionIssues';
import { contentChecks, checkInputFromBank, CHECK_LABELS, plainText, type CheckCode } from './questionChecks';
import type { DupDoc } from './duplicates';

// Загрузка вопросов предмета и проверка качества (только для главного админа, раздел «Качество банка»).

export interface BankQ {
  id: string;
  type: string;
  num?: number | null;
  content: string;
  content_ru?: string | null;
  content_tg?: string | null;
  image_url?: string | null;
  correct_numeric_answer?: number | null;
  /** Вопрос к тексту (английский): пустое условие у пропусков — норма */
  passage_id?: string | null;
  /** Связанные вопросы: с ними этот вопрос не попадает в один билет */
  linked_ids?: string[] | null;
  chapter?: { name: string } | null;
  topic?: { name: string } | null;
  options?: Array<{ id: string; text: string; text_ru?: string | null; text_tg?: string | null; image_url?: string | null; is_correct?: boolean }> | null;
  matching_items?: Array<{ id: string; side: 'left' | 'right'; text: string; text_ru?: string | null; text_tg?: string | null; image_url?: string | null; correct_match_id?: string | null }> | null;
}

const SELECT = `
  id, type, num, content, content_ru, content_tg, image_url, correct_numeric_answer, linked_ids, passage_id,
  chapter:chapters(name), topic:topics(name),
  options:question_options(*), matching_items:matching_items(*)`;

/** Вопросы предмета; с `chapterId` — только этой главы */
export async function loadBankQuestions(subjectId: string, chapterId?: string | null): Promise<BankQ[]> {
  const { data, error } = await fetchAllPages<BankQ>(() => {
    const q = supabase.from('questions').select(SELECT).eq('subject_id', subjectId).eq('is_deleted', false);
    return chapterId ? q.eq('chapter_id', chapterId) : q;
  });
  if (error) throw error;
  return data ?? [];
}

/** Вопрос банка → документ для поиска дублей: русский и таджикский тексты считаются отдельно */
export function bankDupDoc(q: BankQ): DupDoc {
  type T = { text: string; text_ru?: string | null; text_tg?: string | null };
  const lang = (pick: (o: T) => string | null | undefined) => {
    const options = [...(q.options ?? []), ...(q.matching_items ?? [])].map(pick).filter((t): t is string => !!t);
    let answer: string[] | null = null;
    if (q.type === 'test') {
      const ok = (q.options ?? []).filter((o) => o.is_correct).map(pick).filter((t): t is string => !!t);
      answer = ok.length ? ok : null;
    } else if (q.type === 'matching') {
      const items = q.matching_items ?? [];
      const right = new Map(items.filter((m) => m.side === 'right').map((m) => [m.id, pick(m) ?? '']));
      const pairs = items.filter((m) => m.side === 'left' && m.correct_match_id && right.has(m.correct_match_id))
        .map((m) => `${pick(m) ?? ''}=${right.get(m.correct_match_id!)}`);
      answer = pairs.length ? pairs : null;
    }
    return { options, answer };
  };
  const variants = [{ content: q.content, ...lang((o) => o.text) }];
  if (q.content_ru && q.content_ru !== q.content) variants.push({ content: q.content_ru, ...lang((o) => o.text_ru || o.text) });
  if (q.content_tg && q.content_tg !== q.content) variants.push({ content: q.content_tg, ...lang((o) => o.text_tg || o.text) });
  return { id: q.id, variants, group: q.passage_id ?? null, answer: q.type === 'open' && q.correct_numeric_answer != null ? String(q.correct_numeric_answer) : null };
}

export type AnyIssue = IssueCode | CheckCode;
export const ANY_LABELS: Record<AnyIssue, string> = { ...ISSUE_LABELS, ...CHECK_LABELS };

export function bankIssues(q: BankQ): AnyIssue[] {
  return [...questionIssues(q), ...contentChecks(checkInputFromBank(q))];
}

export const snippet = (s: string | null | undefined, n = 140) => {
  const t = plainText(s);
  return t.length > n ? `${t.slice(0, n)}…` : t || '(без текста)';
};

/** Ответы вопроса для показа рядом с текстом: варианты теста с отметкой верного, пары соответствия, число открытого */
export interface AnswerView {
  options?: Array<{ text: string; correct: boolean }>;
  pairs?: Array<{ left: string; right: string }>;
  answer?: string;
}
const cut = (s: string | null | undefined) => { const t = s ?? ''; return t.length > 160 ? `${t.slice(0, 160)}…` : t; };
export function answerView(q: BankQ): AnswerView {
  if (q.type === 'test') {
    const opts = [...(q.options ?? [])].sort((a, b) => ((a as { order_index?: number }).order_index ?? 0) - ((b as { order_index?: number }).order_index ?? 0));
    return { options: opts.map((o) => ({ text: cut(o.text || o.text_ru || o.text_tg) || (o.image_url ? '(картинка)' : ''), correct: !!o.is_correct })) };
  }
  if (q.type === 'matching') {
    const items = q.matching_items ?? [];
    const label = (m: { text: string; text_ru?: string | null; text_tg?: string | null; image_url?: string | null }) => cut(m.text || m.text_ru || m.text_tg) || (m.image_url ? '(картинка)' : '');
    const right = new Map(items.filter((m) => m.side === 'right').map((m) => [m.id, label(m)]));
    return { pairs: items.filter((m) => m.side === 'left').map((m) => ({ left: label(m), right: (m.correct_match_id && right.get(m.correct_match_id)) || '—' })) };
  }
  return { answer: q.correct_numeric_answer != null ? String(q.correct_numeric_answer) : '—' };
}
