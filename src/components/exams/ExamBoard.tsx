import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, DoorClosed, DoorOpen, Loader2, Lock, Presentation, Send, Smartphone, Undo2 } from 'lucide-react';
import { examScreenPath } from '../../lib/examScreen';
import { ExamExcelButton } from './ExamExcelButton';
import { SessionLobby } from './SessionLobby';
import { QuestionStats } from './QuestionStats';
import { callExamTeacher, NotLinkedError, sendReview, closeExamLink, reopenAttempt, resetAttemptDevice, setLinkLate, EXAM_LINKS_KEY, examAttemptsKey, examAttemptsFullKey, fetchAttempts, type ExamLinkRow } from '../../lib/examLinks';
import { awayToastText, copyToastText, deviceToastText, lateToggleLabel, linkState, mapAttemptRow, newAwayNames, newCopyNames, newDeviceNames, reviewConfirmText, reviewResultText, reviewSendState } from '../../lib/examView';
import { confirmAction } from '../../lib/confirm';
import { notifyError, notifyInfo, notifySuccess } from '../../lib/errors';
import { Button } from '../ui';

const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');

const BOARD_POLL_MS = 3000;

/** Таблица попыток одного запуска; пока запуск открыт, обновляется каждые 3 секунды (так же быстро видно, кто ушёл со страницы билета) */
export const ExamBoard: React.FC<{ link: ExamLinkRow }> = ({ link }) => {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [showStats, setShowStats] = useState(false);

  const state = linkState(link, now);
  const waiting = state === 'waiting';
  const open = state === 'open' || waiting;
  const { data, isLoading } = useQuery({
    queryKey: examAttemptsKey(link.code),
    queryFn: () => fetchAttempts(link.code),
    // В ожидании список опрашивает SessionLobby (каждые 3 с)
    refetchInterval: waiting ? false : open ? BOARD_POLL_MS : false,
    enabled: !waiting,
    meta: { action: 'Не удалось загрузить попытки учеников' },
  });
  useEffect(() => { setNow(Date.now()); }, [data]);

  const rows = (data ?? []).map((a) => mapAttemptRow(a, now, link));

  // Остаток времени у идущих пересчитывается без запроса к базе; пока кто-то не на странице — каждую секунду (идёт счёт «0:14»)
  const someoneAway = rows.some((r) => r.awayNow || r.offlineNow);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), someoneAway ? 1000 : 15_000);
    return () => clearInterval(t);
  }, [someoneAway]);

  // Предупреждение, как только у кого-то вырос счётчик уходов со страницы билета (первый опрос — только запоминаем)
  const awaySeen = useRef<Map<string, number> | null>(null);
  const copySeen = useRef<Map<string, number> | null>(null);
  const deviceSeen = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!data) return;
    const names = open ? newAwayNames(awaySeen.current, data) : [];
    if (names.length) notifyInfo(awayToastText(names));
    awaySeen.current = new Map(data.map((a) => [a.id, a.away_count ?? 0]));
    const copied = open ? newCopyNames(copySeen.current, data) : [];
    if (copied.length) notifyInfo(copyToastText(copied));
    copySeen.current = new Map(data.map((a) => [a.id, a.copy_count ?? 0]));
    const devices = open ? newDeviceNames(deviceSeen.current, data) : [];
    if (devices.length) notifyInfo(deviceToastText(devices));
    deviceSeen.current = new Map(data.map((a) => [a.id, a.device_conflicts ?? 0]));
  }, [data, open]);

  // Вернуть в билет ученика, которого закрыло правило о выходах (ложное срабатывание)
  const reopen = useMutation({
    mutationFn: (attemptId: string) => reopenAttempt(attemptId),
    onSuccess: () => {
      notifySuccess('Ученик возвращён в билет');
      queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
      queryClient.invalidateQueries({ queryKey: examAttemptsFullKey(link.code) });
    },
    onError: (e) => notifyError(e, 'Не удалось вернуть в билет'),
  });

  // Разрешить ученику другое устройство (телефон сломался, пересел): билет привяжется к следующему открывшему
  const resetDevice = useMutation({
    mutationFn: (attemptId: string) => resetAttemptDevice(attemptId),
    onSuccess: () => {
      notifySuccess('Вход с другого устройства разрешён: пусть ученик откроет билет ещё раз');
      queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
    },
    onError: (e) => notifyError(e, 'Не удалось разрешить другое устройство'),
  });

  // Вход опоздавших: закрыть после начала или впустить снова
  const noLate = link.no_late === true;
  const late = useMutation({
    mutationFn: () => setLinkLate(link.code, !noLate),
    onSuccess: () => {
      notifySuccess(noLate ? 'Опоздавшие снова могут войти' : 'Вход опоздавшим закрыт');
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
    },
    onError: (e) => notifyError(e, 'Не удалось изменить вход опоздавших'),
  });

  const close = useMutation({
    mutationFn: async () => {
      await closeExamLink(link.code);
      // Итог в Telegram — приятное дополнение: если не вышло, запуск всё равно закрыт
      try {
        await callExamTeacher('notify_closed', link.code);
      } catch (e) {
        // Telegram не привязан: итог слать некуда, это не ошибка закрытия
        if (e instanceof NotLinkedError) return;
        notifyInfo(`Запуск закрыт, но итог в Telegram не отправлен: ${(e as Error).message}`);
      }
    },
    onSuccess: () => {
      notifySuccess('Запуск закрыт');
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
      queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
      queryClient.invalidateQueries({ queryKey: examAttemptsFullKey(link.code) });
    },
    onError: (e) => notifyError(e, 'Не удалось закрыть запуск'),
  });

  const finishedCount = rows.filter((r) => r.status === 'finished').length;
  const review = reviewSendState(link, finishedCount, now);

  const send = useMutation({
    mutationFn: () => sendReview(link.code),
    onSuccess: ({ sent, failed }) => {
      (failed > 0 ? notifyInfo : notifySuccess)(reviewResultText(sent, failed));
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
    },
    onError: (e) => notifyError(e, 'Не удалось отправить разбор'),
  });

  // Быстрый двойной щелчок не должен открыть два окна подтверждения (и отправить разбор дважды)
  const busyAction = useRef(false);
  const guarded = (fn: () => Promise<void>) => async () => {
    if (busyAction.current) return;
    busyAction.current = true;
    try { await fn(); } finally { busyAction.current = false; }
  };

  const onSendReview = guarded(async () => {
    if (!(await confirmAction({
      title: review.again ? 'Отправить разбор ещё раз?' : 'Отправить разбор ученикам?',
      message: reviewConfirmText(finishedCount, review.again),
      confirmLabel: 'Отправить',
      cancelLabel: 'Отмена',
    }))) return;
    send.mutate();
  });

  const onClose = guarded(async () => {
    if (!(await confirmAction({
      title: 'Закрыть запуск?',
      message: 'Новые ученики больше не смогут начать билет, а работы тех, кто не успел сдать, будут засчитаны по сохранённым ответам. Если Telegram привязан, итог придёт вам туда.',
      confirmLabel: 'Закрыть запуск',
      cancelLabel: 'Оставить открытым',
      tone: 'danger',
    }))) return;
    close.mutate();
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{waiting ? 'Ждём учеников: начните, когда все придут.' : open ? 'Таблица обновляется сама.' : 'Запуск закрыт.'}</p>
        <div className="flex items-center gap-2">
          {open && (
            <Button
              variant="secondary" size="sm" icon={Presentation} title="Откроется в новой вкладке: QR-код, список вошедших, таймер и кто ушёл со страницы"
              onClick={() => window.open(examScreenPath(link.code), '_blank', 'noopener')}
            >На экран</Button>
          )}
          {state === 'open' && (
            <Button
              variant="secondary" size="sm" icon={noLate ? DoorOpen : DoorClosed} loading={late.isPending}
              title={noLate ? 'Сейчас новые ученики войти не могут' : 'Сейчас опоздавшие могут войти и получить остаток времени'}
              onClick={() => late.mutate()}
            >{lateToggleLabel(noLate)}</Button>
          )}
          <Button variant="secondary" size="sm" icon={BarChart3} onClick={() => setShowStats((v) => !v)}>{showStats ? 'Скрыть разбор' : 'Разбор по вопросам'}</Button>
          <ExamExcelButton link={link} />
          <Button variant="secondary" size="sm" icon={Send} loading={send.isPending} disabled={!review.enabled} title={review.hint || undefined} onClick={onSendReview}>Отправить разбор ученикам</Button>
          {open && <Button variant="danger-soft" size="sm" icon={Lock} loading={close.isPending} onClick={onClose}>Закрыть</Button>}
        </div>
      </div>
      {!review.enabled && review.hint && !isLoading && <p className="text-xs text-slate-500">{review.hint}</p>}
      {showStats && <QuestionStats code={link.code} batchId={link.batch_id} sessionStartAt={link.session_start_at} />}

      {waiting ? (
        <SessionLobby link={link} />
      ) : isLoading ? (
        <div className="flex items-center text-sm text-slate-500 py-4"><Loader2 className="w-4 h-4 mr-2 animate-spin" />Загружаю…</div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500 py-4">Пока никто не начал. Ученики появятся здесь, как только откроют ссылку и нажмут «Войти в билет».</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-2 py-2 font-semibold">Имя</th>
                <th className="px-2 py-2 font-semibold">Аккаунт</th>
                <th className="px-2 py-2 font-semibold">Вариант</th>
                <th className="px-2 py-2 font-semibold">Уходил</th>
                <th className="px-2 py-2 font-semibold" title="Попытки скопировать текст билета: копирование, вырезание, меню по долгому нажатию">Копировал</th>
                <th className="px-2 py-2 font-semibold" title="Страница билета подаёт сигнал раз в 15 секунд. Долгий разрыв без ухода со страницы — нет интернета или билет закрыли">Связь</th>
                <th className="px-2 py-2 font-semibold" title="Билет привязан к устройству, на котором его открыли первым">Устройство</th>
                <th className="px-2 py-2 font-semibold">Баллы</th>
                <th className="px-2 py-2 font-semibold">Сдал</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-2 py-2.5 font-semibold text-slate-900">{r.name}</td>
                  <td className="px-2 py-2.5 text-slate-600">{r.account}</td>
                  <td className="px-2 py-2.5 text-slate-700">{r.variant}</td>
                  <td className={r.awayNow ? 'px-2 py-2.5 font-semibold text-rose-700' : r.away ? 'px-2 py-2.5 text-amber-700' : 'px-2 py-2.5 text-slate-400'}>{r.away || '—'}
                    {r.canReopen && (
                      <Button variant="secondary" size="sm" icon={Undo2} className="ml-2" loading={reopen.isPending && reopen.variables === r.id} disabled={reopen.isPending} title="Ответы сохранятся, счёт выходов для правила начнётся заново" onClick={() => reopen.mutate(r.id)}>Вернуть в билет</Button>
                    )}
                  </td>
                  <td className={r.copy ? 'px-2 py-2.5 text-amber-700' : 'px-2 py-2.5 text-slate-400'}>{r.copy || '—'}</td>
                  <td className={r.offlineNow ? 'px-2 py-2.5 font-semibold text-rose-700' : r.offline ? 'px-2 py-2.5 text-amber-700' : 'px-2 py-2.5 text-slate-400'}>{r.offline || '—'}</td>
                  <td className={r.device ? 'px-2 py-2.5 text-amber-700' : 'px-2 py-2.5 text-slate-400'}>{r.device || '—'}
                    {r.canResetDevice && (
                      <Button variant="secondary" size="sm" icon={Smartphone} className="ml-2" loading={resetDevice.isPending && resetDevice.variables === r.id} disabled={resetDevice.isPending} title="Привязка к прежнему устройству снимется: билет привяжется к тому, с которого ученик откроет его следующим. Ответы сохранятся" onClick={() => resetDevice.mutate(r.id)}>Разрешить</Button>
                    )}
                  </td>
                  {r.status === 'finished' ? (
                    <>
                      <td className="px-2 py-2.5 font-semibold text-slate-900 whitespace-nowrap">{r.score}</td>
                      <td className="px-2 py-2.5 text-slate-600 whitespace-nowrap">{fmtTime(r.finishedAt)}</td>
                    </>
                  ) : (
                    <td colSpan={2} className={r.status === 'running' ? 'px-2 py-2.5 text-indigo-700' : r.status === 'not_started' ? 'px-2 py-2.5 text-slate-500' : 'px-2 py-2.5 text-amber-700'}>{r.note}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
