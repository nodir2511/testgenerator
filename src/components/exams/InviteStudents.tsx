import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search, Send, Users } from 'lucide-react';
import { examInvitesKey, fetchPastStudents, PAST_STUDENTS_KEY, sendInvites } from '../../lib/examLinks';
import { filterStudents, inviteResultText, pickAllCapped } from '../../lib/examView';
import { INVITE_MAX } from '../../../supabase/functions/_shared/exam';
import { notifyError, notifyInfo, notifySuccess } from '../../lib/errors';
import { Button, inputClass } from '../ui';

/**
 * Список всех, кто раньше был в запусках преподавателя (одна строка на аккаунт Telegram): поиск по имени,
 * «Отметить всех» / «Снять все», не больше INVITE_MAX отмеченных. Отмеченные хранит родитель.
 */
export const StudentPicker: React.FC<{ picked: ReadonlySet<string>; onChange: (next: Set<string>) => void }> = ({ picked, onChange }) => {
  const [query, setQuery] = useState('');
  const students = useQuery({
    queryKey: PAST_STUDENTS_KEY,
    queryFn: fetchPastStudents,
    staleTime: 60_000,
    meta: { action: 'Не удалось загрузить список учеников' },
  });

  if (students.isLoading) return <div className="flex items-center text-sm text-slate-500 min-h-[40px]"><Loader2 className="w-4 h-4 mr-2 animate-spin" />Загружаю учеников…</div>;
  const all = students.data ?? [];
  if (all.length === 0) return <p className="text-sm text-slate-500">Учеников пока нет: список появится, когда ученики пройдут ваши билеты.</p>;

  const shown = filterStudents(all, query);
  const full = picked.size >= INVITE_MAX;
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id); else if (!full) next.add(id);
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по имени"
          aria-label="Поиск ученика по имени"
          className={`${inputClass} min-h-[44px] pl-9`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <button type="button" className="text-indigo-700 font-semibold min-h-[40px]" onClick={() => onChange(pickAllCapped(picked, shown, INVITE_MAX))}>Отметить всех</button>
        <button type="button" className="text-indigo-700 font-semibold min-h-[40px]" onClick={() => onChange(new Set())}>Снять все</button>
        <span className="text-slate-500">Отмечено: {picked.size}{full ? ` (не больше ${INVITE_MAX})` : ''}</span>
      </div>
      <div className="max-h-56 overflow-y-auto space-y-0.5 rounded-lg">
        {shown.length === 0 ? (
          <p className="text-sm text-slate-500 py-2">Никого не нашли.</p>
        ) : shown.map((s) => {
          const on = picked.has(s.tgUserId);
          return (
            <label key={s.tgUserId} className={`flex items-center gap-2 text-sm min-h-[40px] px-1 rounded-lg hover:bg-slate-50 ${!on && full ? 'text-slate-400' : 'text-slate-800'}`}>
              <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={on} disabled={!on && full} onChange={() => toggle(s.tgUserId)} />
              <span className="min-w-0 font-medium break-words">{s.name}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Пригласить на этот запуск своих прошлых учеников: бот пришлёт каждому отмеченному ссылку личным сообщением.
 * Список свёрнут, пока преподаватель не нажал кнопку (лишних запросов нет).
 */
export const InviteStudents: React.FC<{ code: string; label?: string }> = ({ code, label = 'Пригласить учеников' }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const send = useMutation({
    mutationFn: () => sendInvites(code, [...picked]),
    onSuccess: (r) => {
      (r.failed > 0 ? notifyInfo : notifySuccess)(inviteResultText(r.sent, r.failed));
      setPicked(new Set());
      queryClient.invalidateQueries({ queryKey: examInvitesKey(code) });
    },
    onError: (e) => notifyError(e, 'Не удалось отправить приглашения'),
  });

  if (!open) {
    return <Button variant="secondary" size="sm" icon={Users} className="w-full sm:w-auto" onClick={() => setOpen(true)}>{label}</Button>;
  }

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2 w-full">
      <div className="text-sm font-semibold text-slate-900">{label}</div>
      <StudentPicker picked={picked} onChange={setPicked} />
      <Button variant="primary" size="sm" icon={Send} className="w-full sm:w-auto" loading={send.isPending} disabled={picked.size === 0} onClick={() => send.mutate()}>
        Отправить ссылку в Telegram: {picked.size}
      </Button>
      <p className="text-xs text-slate-500">Бот напишет каждому отмеченному ученику лично. Сообщение не дойдёт тому, кто остановил бота.</p>
    </div>
  );
};
