import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Play } from 'lucide-react';
import { EXAM_LINKS_KEY, examAttemptsKey, examTicketNumbersKey, fetchAttempts, fetchExamTicketNumbers, setAttemptVariant, startSession, type ExamLinkRow } from '../../lib/examLinks';
import { AWAY_STRICT_HINT, NO_BACK_HINT, NO_BACK_LABEL, NO_LATE_HINT, NO_LATE_LABEL, PHONE_ONLY_HINT, PHONE_ONLY_LABEL, awayStrictLabel, canStartSession, langName, startedMinutesNotice, windowNote } from '../../lib/examView';
import { AWAY_LIMIT_COUNT, AWAY_LIMIT_MS, EXAM_MAX_MINUTES, EXAM_MIN_MINUTES, EXAM_POLL_MS } from '../../../supabase/functions/_shared/exam';
import { confirmAction } from '../../lib/confirm';
import { notifyError, notifyInfo } from '../../lib/errors';
import { Button, inputClass } from '../ui';
import { InviteStudents } from './InviteStudents';

const DEFAULT_MINUTES = 30;
const MINUTE_OPTIONS = Array.from({ length: (EXAM_MAX_MINUTES - EXAM_MIN_MINUTES) / 5 + 1 }, (_, i) => EXAM_MIN_MINUTES + i * 5);

const studentsWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'ученика' : 'учеников');

/** Зал ожидания для преподавателя: кто пришёл, вариант каждого (можно сменить), время и «Начать». Пока старта нет, список обновляется каждые 3 секунды */
export const SessionLobby: React.FC<{ link: ExamLinkRow }> = ({ link }) => {
  const queryClient = useQueryClient();
  const [minutes, setMinutes] = useState(DEFAULT_MINUTES);
  const [awayStrict, setAwayStrict] = useState(true); // правило о выходах включено, пока преподаватель его не снял
  const [noBack, setNoBack] = useState(false); // без возврата к вопросам — по выбору преподавателя
  const [phoneOnly, setPhoneOnly] = useState(false); // только с телефона — по выбору преподавателя
  const [noLate, setNoLate] = useState(false); // после начала не пускать — по выбору преподавателя

  const { data, isLoading } = useQuery({
    queryKey: examAttemptsKey(link.code),
    queryFn: () => fetchAttempts(link.code),
    refetchInterval: EXAM_POLL_MS,
    meta: { action: 'Не удалось загрузить список учеников' },
  });
  const { data: tickets } = useQuery({
    queryKey: examTicketNumbersKey(link.batch_id),
    queryFn: () => fetchExamTicketNumbers(link.batch_id),
    meta: { action: 'Не удалось загрузить билеты набора' },
  });
  const attempts = data ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
  };

  const change = useMutation({
    mutationFn: (v: { attemptId: string; ticketId: string }) => setAttemptVariant(v.attemptId, v.ticketId),
    onSuccess: refresh,
    onError: (e) => { notifyError(e, 'Не удалось сменить вариант'); refresh(); },
  });

  const start = useMutation({
    mutationFn: () => startSession(link.code, minutes, { awayStrict, noBack, phoneOnly, noLate }),
    onSuccess: (started) => {
      // Сессию уже запустили раньше (другая вкладка, двойное нажатие) — время прежнее
      const notice = startedMinutesNotice(minutes, started?.duration_min);
      if (notice) notifyInfo(notice);
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
      refresh();
    },
    onError: (e) => notifyError(e, 'Не удалось начать'),
  });

  // Двойной щелчок не должен открыть два окна подтверждения
  const busy = useRef(false);
  const onStart = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!(await confirmAction({
        title: `Начать для ${attempts.length} ${studentsWord(attempts.length)}?`,
        message: `Время: ${minutes} минут. ${awayStrict ? `Билет ученика закроется после ${AWAY_LIMIT_COUNT} выходов или ${AWAY_LIMIT_MS / 1000} секунд вне страницы. ` : 'Выходы со страницы только записываются. '}${noBack ? 'Вернуться к прошлому вопросу ученик не сможет. ' : ''}${phoneOnly ? 'Билет откроется только на телефоне. ' : ''}${noLate ? 'Кто не вошёл до начала, в билет не попадёт. ' : ''}Через несколько секунд у учеников пойдёт отсчёт 3-2-1. Начать?`,
        confirmLabel: 'Начать',
        cancelLabel: 'Отмена',
      }))) return;
      start.mutate();
    } finally { busy.current = false; }
  };

  const canStart = canStartSession(link, attempts.length, Date.now());
  const WINDOW_HINT = 'Окно Telegram у ученика меньше экрана телефона: попросите развернуть его до начала';
  // Выбор варианта — один и тот же в карточке (телефон) и в таблице
  const variantSelect = (a: (typeof attempts)[number]) => (
    <select
      aria-label={`Вариант: ${a.student_name}`}
      className={`${inputClass} min-h-[40px] py-1.5 w-24`}
      value={a.ticket_id ?? ''}
      disabled={!tickets || change.isPending}
      onChange={(e) => change.mutate({ attemptId: a.id, ticketId: e.target.value })}
    >
      {/* Пока билеты не загрузились или билета нет в списке — показываем текущий номер */}
      {!(tickets ?? []).some((t) => t.id === a.ticket_id) && <option value={a.ticket_id ?? ''}>{a.ticket?.ticket_number ?? '—'}</option>}
      {(tickets ?? []).map((t) => <option key={t.id} value={t.id}>{t.ticket_number}</option>)}
    </select>
  );

  return (
    <div className="space-y-3">
      <InviteStudents code={link.code} />
      <p className="text-sm text-slate-600">Пришло: <span className="font-semibold text-slate-900">{attempts.length}</span>. Список обновляется сам; {noLate ? 'после начала вход будет закрыт.' : 'опоздавшие смогут зайти и после начала.'}</p>

      {isLoading ? (
        <div className="flex items-center text-sm text-slate-500 py-4"><Loader2 className="w-4 h-4 mr-2 animate-spin" />Загружаю…</div>
      ) : attempts.length === 0 ? (
        <p className="text-sm text-slate-500 py-4">Пока никого нет. Ученики появятся здесь, как только откроют ссылку и введут имя.</p>
      ) : (
        <>
        {/* Телефон: карточки */}
        <ul className="md:hidden rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {attempts.map((a) => {
            const win = windowNote(a.client_info, a.platform);
            const account = a.tg_username ? `@${a.tg_username}` : (a.tg_name ?? '');
            return (
              <li key={a.id} className="relative pl-4 pr-3 py-2.5 flex items-center gap-3">
                {win && <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-amber-400" />}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 break-words">{a.student_name}</div>
                  <div className="text-sm text-slate-500 truncate">{[account, langName(a.lang)].filter(Boolean).join(' · ')}</div>
                  {win && <div className="text-sm text-amber-700">{win}</div>}
                </div>
                <label className="shrink-0 flex items-center gap-2 text-sm text-slate-600">вариант {variantSelect(a)}</label>
              </li>
            );
          })}
        </ul>
        <div className="hidden md:block overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-2 py-2 font-semibold">Имя</th>
                <th className="px-2 py-2 font-semibold">Аккаунт</th>
                <th className="px-2 py-2 font-semibold">Язык</th>
                <th className="px-2 py-2 font-semibold">Вариант</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => {
                const win = windowNote(a.client_info, a.platform);
                return (
                  <tr key={a.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-2 py-2.5 font-semibold text-slate-900">{a.student_name}
                      {win && <div className="text-xs font-normal text-amber-700" title={WINDOW_HINT}>{win}</div>}
                    </td>
                    <td className="px-2 py-2.5 text-slate-600">{a.tg_username ? `@${a.tg_username}` : (a.tg_name ?? '')}</td>
                    <td className="px-2 py-2.5 text-slate-600">{langName(a.lang)}</td>
                    <td className="px-2 py-2.5">{variantSelect(a)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      <div className="flex flex-col gap-1 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Время
          <select className={`${inputClass} min-h-[40px] py-1.5 w-28`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {MINUTE_OPTIONS.map((m) => <option key={m} value={m}>{m} мин</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 min-h-[40px]" title={AWAY_STRICT_HINT}>
          <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={awayStrict} onChange={(e) => setAwayStrict(e.target.checked)} />
          {awayStrictLabel(AWAY_LIMIT_COUNT, AWAY_LIMIT_MS)}
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 min-h-[40px]" title={NO_BACK_HINT}>
          <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={noBack} onChange={(e) => setNoBack(e.target.checked)} />
          {NO_BACK_LABEL}
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 min-h-[40px]" title={PHONE_ONLY_HINT}>
          <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={phoneOnly} onChange={(e) => setPhoneOnly(e.target.checked)} />
          {PHONE_ONLY_LABEL}
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 min-h-[40px]" title={NO_LATE_HINT}>
          <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={noLate} onChange={(e) => setNoLate(e.target.checked)} />
          {NO_LATE_LABEL}
        </label>
        <Button variant="primary" size="sm" icon={Play} className="w-full mt-1 sm:w-auto sm:mt-0" loading={start.isPending} disabled={!canStart} onClick={onStart} title={canStart ? undefined : 'Начать можно, когда придёт хотя бы один ученик'}>
          Начать для {attempts.length} {studentsWord(attempts.length)}
        </Button>
      </div>
    </div>
  );
};
