import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Edit3, Flag, RotateCcw, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { notifyError } from '../lib/errors';
import { fetchReports, REPORT_SOURCE_LABEL, resolveReport, type QuestionReport, type ReportStatus } from '../lib/questionReports';
import { FormattedText } from './FormulaEditor';
import { Badge, Button, Card, EmptyState, PageHeader, SkeletonList } from './ui';
import type { Question } from '../types/database';

// «Сообщения об ошибках»: что преподаватели и ученики заметили в вопросах. Видит тот, кто правит предмет вопроса.

const FULL_SELECT = `*, chapter:chapters(name), topic:topics(name), source:sources(name), options:question_options(*), matching_items:matching_items(*)`;
const CHUNK = 100; // .in('id', …) идёт в адресе запроса: не больше ~100 id за раз

async function loadQuestions(ids: string[]): Promise<Map<string, Question>> {
  const out = new Map<string, Question>();
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) parts.push(ids.slice(i, i + CHUNK));
  const results = await Promise.all(parts.map((p) => supabase.from('questions').select(FULL_SELECT).in('id', p)));
  for (const { data, error } of results) {
    if (error) throw error;
    for (const q of (data ?? []) as Question[]) out.set(q.id, q);
  }
  return out;
}

const STATUS_LABEL: Record<ReportStatus, string> = { open: 'новое', fixed: 'исправлено', rejected: 'не ошибка' };
const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function QuestionReportsView({ onEditQuestion }: { onEditQuestion: (q: Question) => void }) {
  const [filter, setFilter] = useState<ReportStatus | 'all'>('open');
  const [busyId, setBusyId] = useState<string | null>(null);
  const qc = useQueryClient();

  const reports = useQuery({ queryKey: ['question_reports', 'list', filter], queryFn: () => fetchReports(filter) });
  const ids = useMemo(() => Array.from(new Set((reports.data ?? []).map((r) => r.question_id))), [reports.data]);
  const questions = useQuery({
    queryKey: ['question_reports', 'questions', ids],
    queryFn: () => loadQuestions(ids),
    enabled: ids.length > 0,
  });

  const setStatus = async (r: QuestionReport, status: ReportStatus) => {
    setBusyId(r.id);
    try {
      await resolveReport(r.id, status);
      await qc.invalidateQueries({ queryKey: ['question_reports'] });
    } catch (e) {
      notifyError(e, 'Не удалось изменить сообщение');
    } finally {
      setBusyId(null);
    }
  };

  const tabs: Array<[ReportStatus | 'all', string]> = [['open', 'Новые'], ['fixed', 'Исправлено'], ['rejected', 'Не ошибка'], ['all', 'Все']];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Сообщения об ошибках"
        description="Что преподаватели и ученики заметили в вопросах ваших предметов. Исправьте вопрос и отметьте сообщение."
      />
      <div role="radiogroup" aria-label="Какие сообщения показать" className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-100 text-sm">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={filter === id}
            onClick={() => setFilter(id)}
            className={`min-h-[40px] px-3 rounded-lg font-semibold ${filter === id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {reports.isLoading ? (
        <SkeletonList />
      ) : reports.isError ? (
        <EmptyState icon={Flag} title="Не удалось загрузить сообщения" description="Проверьте связь и обновите страницу." />
      ) : !reports.data?.length ? (
        <EmptyState icon={Flag} title={filter === 'open' ? 'Новых сообщений нет' : 'Сообщений нет'} description="Преподаватели сообщают об ошибке флажком у вопроса, ученики — из разбора билета." />
      ) : (
        <div className="space-y-3">
          {reports.data.map((r) => {
            const q = questions.data?.get(r.question_id);
            const busy = busyId === r.id;
            return (
              <Card key={r.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <Badge tone={r.status === 'open' ? 'warning' : r.status === 'fixed' ? 'success' : 'neutral'}>{STATUS_LABEL[r.status]}</Badge>
                  <span>{fmt(r.created_at)}</span>
                  <span>·</span>
                  <span>{r.reporter_name || 'без имени'}{r.source === 'exam' && r.exam_code ? ` (ученик, запуск ${r.exam_code})` : ''}</span>
                  <span>·</span>
                  <span>{REPORT_SOURCE_LABEL[r.source]}</span>
                </div>
                <p className="whitespace-pre-line break-words text-sm font-medium text-slate-900 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">{r.message}</p>

                {q ? (
                  <div className="rounded-xl border border-slate-200 p-3 text-sm space-y-2">
                    <div className="text-xs text-slate-500">
                      {[q.topic?.name, q.num ? `№ ${q.num}` : null, q.is_deleted ? 'удалён' : null].filter(Boolean).join(' · ')}
                    </div>
                    <div className="text-slate-900 leading-relaxed"><FormattedText text={q.content_ru || q.content || ''} /></div>
                    {q.type === 'test' && (
                      <ul className="grid gap-1 sm:grid-cols-2">
                        {[...(q.options ?? [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)).map((o, i) => (
                          <li key={o.id} className={`rounded-lg border px-2 py-1 ${o.is_correct ? 'border-success-line bg-success-soft' : 'border-slate-200'}`}>
                            <b className="text-slate-500">{'ABCDEFGH'[i]})</b> <FormattedText text={o.text_ru || o.text || ''} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.type === 'open' && q.correct_numeric_answer != null && (
                      <div className="text-success font-semibold">Ответ: {String(q.correct_numeric_answer)}</div>
                    )}
                  </div>
                ) : questions.isLoading ? null : (
                  <p className="text-sm text-slate-500">Вопрос не найден — возможно, удалён окончательно.</p>
                )}

                <div className="flex flex-wrap gap-2">
                  {q && (
                    <Button variant="secondary" size="sm" icon={Edit3} onClick={() => onEditQuestion(q)}>Править вопрос</Button>
                  )}
                  {r.status === 'open' ? (
                    <>
                      <Button variant="primary" size="sm" icon={Check} loading={busy} onClick={() => void setStatus(r, 'fixed')}>Исправлено</Button>
                      <Button variant="secondary" size="sm" icon={X} disabled={busy} onClick={() => void setStatus(r, 'rejected')}>Не ошибка</Button>
                    </>
                  ) : (
                    <Button variant="secondary" size="sm" icon={RotateCcw} loading={busy} onClick={() => void setStatus(r, 'open')}>Вернуть в новые</Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
