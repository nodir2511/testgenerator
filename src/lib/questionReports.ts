import { supabase } from './supabase';

// Сообщения об ошибках в вопросах (supabase/sql/question_reports.sql).
// Пишут: сайт — RPC report_question (банк вопросов, предпросмотр билета); ученики — tg-exam (разбор «Билетов классу»).
// Читают и закрывают те, кто правит предмет вопроса (RLS can_manage_subject).

export type ReportSource = 'bank' | 'ticket' | 'exam';
export type ReportStatus = 'open' | 'fixed' | 'rejected';

export interface QuestionReport {
  id: string;
  created_at: string;
  question_id: string;
  subject_id: string | null;
  source: ReportSource;
  message: string;
  reporter_name: string | null;
  exam_code: string | null;
  status: ReportStatus;
  resolved_at: string | null;
}

export const REPORT_SOURCE_LABEL: Record<ReportSource, string> = {
  bank: 'банк вопросов',
  ticket: 'билет',
  exam: 'разбор ученика',
};

export const REPORT_MIN = 3;
export const REPORT_MAX = 1000;

/** Текст сообщения годится к отправке (те же границы, что в базе) */
export const reportTextOk = (s: string) => {
  const n = s.trim().length;
  return n >= REPORT_MIN && n <= REPORT_MAX;
};

export async function reportQuestion(questionId: string, message: string, source: 'bank' | 'ticket'): Promise<void> {
  const { error } = await supabase.rpc('report_question', { p_question_id: questionId, p_message: message.trim(), p_source: source });
  if (error) throw error;
}

export async function fetchReports(status: ReportStatus | 'all'): Promise<QuestionReport[]> {
  let q = supabase
    .from('question_reports')
    .select('id, created_at, question_id, subject_id, source, message, reporter_name, exam_code, status, resolved_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (status !== 'all') q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as QuestionReport[];
}

/** Сколько открытых сообщений видит пользователь (для значка в меню). Сбой — просто без значка: окно ошибки тут не нужно */
export async function countOpenReports(): Promise<number> {
  const { count, error } = await supabase
    .from('question_reports')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'open');
  if (error) {
    console.warn('Не удалось узнать число сообщений об ошибках', error.message);
    return 0;
  }
  return count ?? 0;
}

export async function resolveReport(id: string, status: ReportStatus): Promise<void> {
  const { error } = await supabase.rpc('resolve_question_report', { p_id: id, p_status: status });
  if (error) throw error;
}
