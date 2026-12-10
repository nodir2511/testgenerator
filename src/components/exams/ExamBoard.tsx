import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, CalendarClock, ChevronDown, DoorClosed, DoorOpen, Loader2, Lock, Maximize2, Presentation, Send, Smartphone, Undo2 } from 'lucide-react';
import { examScreenPath } from '../../lib/examScreen';
import { ExamExcelButton } from './ExamExcelButton';
import { SessionLobby } from './SessionLobby';
import { QuestionStats } from './QuestionStats';
import { callExamTeacher, NotLinkedError, sendReview, closeExamLink, extendHomework, fetchInvites, examInvitesKey, releaseHomework, reopenAttempt, resetAttemptDevice, resetAttemptWindow, setLinkLate, EXAM_LINKS_KEY, examAttemptsKey, examAttemptsFullKey, fetchAttempts, type ExamLinkRow } from '../../lib/examLinks';
import { awayToastText, copyToastText, deviceToastText, FAST_HINT, fastFinishIds, fromLocalInput, homeworkCloseText, homeworkExtendError, homeworkStage, homeworkSummary, isHomework, lateToggleLabel, linkState, mapAttemptRow, newAwayNames, newCopyNames, newDeviceNames, pendingInvites, reviewConfirmText, reviewResultText, reviewSendState, rowAlerts, rowTone, sessionStartFor, splitAttention, toLocalInput, WIN_RESET_HINT, type AttemptRowView, type InviteRowView } from '../../lib/examView';
import { confirmAction } from '../../lib/confirm';
import { notifyError, notifyInfo, notifySuccess } from '../../lib/errors';
import { Button, inputClass } from '../ui';

const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');

const BOARD_POLL_MS = 3000;

/** Таблица попыток одного запуска; пока запуск открыт, обновляется каждые 3 секунды (так же быстро видно, кто ушёл со страницы билета) */
export const ExamBoard: React.FC<{ link: ExamLinkRow }> = ({ link }) => {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [showStats, setShowStats] = useState(false);
  // На телефоне кнопки запуска свёрнуты в одну строку «Действия с запуском»: первым на экране идёт список учеников
  const [showActions, setShowActions] = useState(false);

  const state = linkState(link, now);
  const waiting = state === 'waiting';
  const open = state === 'open' || waiting;
  // Домашка: без зала ожидания и «На экран»; срок, приглашённые без попытки, «Продлить срок» и «Закрыть досрочно»
  const hw = isHomework(link);
  const stage = hw ? homeworkStage(link, now) : null;
  const { data, isLoading } = useQuery({
    queryKey: examAttemptsKey(link.code),
    queryFn: () => fetchAttempts(link.code),
    // В ожидании список опрашивает SessionLobby (каждые 3 с)
    refetchInterval: waiting ? false : open ? BOARD_POLL_MS : false,
    enabled: !waiting,
    meta: { action: 'Не удалось загрузить попытки учеников' },
  });
  useEffect(() => { setNow(Date.now()); }, [data]);

  // Приглашённые и записавшиеся на домашку: те, кто ещё не начал, — отдельными строками
  const invites = useQuery({
    queryKey: examInvitesKey(link.code),
    queryFn: () => fetchInvites(link.code),
    enabled: hw,
    refetchInterval: hw && open ? 10_000 : false,
    meta: { action: 'Не удалось загрузить приглашённых' },
  });

  // Кто сдал подозрительно быстро — считается по всем попыткам запуска сразу
  const fromAt = sessionStartFor(link);
  const fast = useMemo(() => fastFinishIds(data ?? [], fromAt), [data, fromAt]);
  const rows = (data ?? []).map((a) => mapAttemptRow(a, now, link, fast));
  const pending: InviteRowView[] = hw ? pendingInvites(invites.data ?? [], data ?? []) : [];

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

  // Сбросить замер окна: страница ученика ошибочно считает окно уменьшенным и закрыла билет заставкой
  const resetWindow = useMutation({
    mutationFn: (attemptId: string) => resetAttemptWindow(attemptId),
    onSuccess: () => {
      notifySuccess('Замер окна сброшен: билет откроется у ученика в течение 15 секунд');
      queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
    },
    onError: (e) => notifyError(e, 'Не удалось сбросить замер окна'),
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
      // Домашка: итоги (баллы и разбор ученикам, итог преподавателю) выдаёт сервер сразу после закрытия
      if (hw) {
        try {
          await releaseHomework(link.code);
        } catch (e) {
          notifyInfo(`Домашка закрыта, но итоги пока не отправлены: ${(e as Error).message}. Бот отправит их сам в течение минуты.`);
        }
        return;
      }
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
      notifySuccess(hw ? 'Домашка закрыта' : 'Запуск закрыт');
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
      queryClient.invalidateQueries({ queryKey: examAttemptsKey(link.code) });
      queryClient.invalidateQueries({ queryKey: examAttemptsFullKey(link.code) });
    },
    onError: (e) => notifyError(e, 'Не удалось закрыть запуск'),
  });

  // «Продлить срок»: новый конец позже нынешнего, не дальше 24 часов от начала
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendTo, setExtendTo] = useState('');
  const extendDate = fromLocalInput(extendTo);
  const extendError = extendOpen ? homeworkExtendError(link, extendDate ?? new Date(NaN), now) : null;
  const extend = useMutation({
    mutationFn: () => extendHomework(link.code, extendDate!),
    onSuccess: (l) => {
      notifySuccess(`Срок продлён до ${new Date(l.starts_until ?? extendDate!).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`);
      setExtendOpen(false);
      queryClient.invalidateQueries({ queryKey: EXAM_LINKS_KEY });
    },
    onError: (e) => notifyError(e, 'Не удалось продлить срок'),
  });
  const openExtend = () => {
    const base = Math.max(link.starts_until ? Date.parse(link.starts_until) : now, now);
    setExtendTo(toLocalInput(base + 3_600_000));
    setExtendOpen(true);
  };

  const finishedCount = rows.filter((r) => r.status === 'finished').length;
  const runningCount = rows.filter((r) => r.status === 'running').length;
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
    if (hw) {
      if (!(await confirmAction({
        title: 'Закрыть домашку досрочно?',
        message: homeworkCloseText(runningCount),
        confirmLabel: 'Закрыть досрочно',
        cancelLabel: 'Оставить открытой',
        tone: 'danger',
      }))) return;
      close.mutate();
      return;
    }
    if (!(await confirmAction({
      title: 'Закрыть запуск?',
      message: 'Новые ученики больше не смогут начать билет, а работы тех, кто не успел сдать, будут засчитаны по сохранённым ответам. Если Telegram привязан, итог придёт вам туда.',
      confirmLabel: 'Закрыть запуск',
      cancelLabel: 'Оставить открытым',
      tone: 'danger',
    }))) return;
    close.mutate();
  });

  // Кнопки одного ученика — одни и те же в карточке (телефон, wide: во всю ширину и с полной подписью) и в таблице
  const reopenBtn = (r: AttemptRowView, wide = false) => r.canReopen && (
    <Button variant="secondary" size="sm" icon={Undo2} className={wide ? 'w-full' : undefined} loading={reopen.isPending && reopen.variables === r.id} disabled={reopen.isPending} title="Ответы сохранятся, счёт выходов для правила начнётся заново" onClick={() => reopen.mutate(r.id)}>Вернуть в билет</Button>
  );
  const deviceBtn = (r: AttemptRowView, wide = false) => r.canResetDevice && (
    <Button variant="secondary" size="sm" icon={Smartphone} className={wide ? 'w-full' : undefined} loading={resetDevice.isPending && resetDevice.variables === r.id} disabled={resetDevice.isPending} title="Привязка к прежнему устройству снимется: билет привяжется к тому, с которого ученик откроет его следующим. Ответы сохранятся" onClick={() => resetDevice.mutate(r.id)}>{wide ? 'Разрешить другое устройство' : 'Разрешить'}</Button>
  );
  const windowBtn = (r: AttemptRowView, wide = false) => r.canResetWindow && (
    <Button variant="secondary" size="sm" icon={Maximize2} className={wide ? 'w-full' : undefined} loading={resetWindow.isPending && resetWindow.variables === r.id} disabled={resetWindow.isPending} title={WIN_RESET_HINT} onClick={() => resetWindow.mutate(r.id)}>{wide ? 'Сбросить замер окна' : 'Сбросить замер'}</Button>
  );

  // Карточка ученика для телефона: имя, состояние и только те замечания, которые есть
  const card = (r: AttemptRowView) => {
    const tone = rowTone(r);
    const alerts = rowAlerts(r);
    return (
      <li key={r.id} className={`relative pl-4 pr-3 py-3 ${tone === 'now' ? 'bg-rose-50' : ''}`}>
        {/* Полоска слева — отдельным элементом: цвет рамки у строк списка перебивает разделитель divide-* */}
        {tone !== 'calm' && <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${tone === 'now' ? 'bg-rose-500' : 'bg-amber-400'}`} />}
        <div className="flex items-baseline justify-between gap-3">
          <div className="min-w-0 font-semibold text-slate-900 break-words">{r.name}</div>
          {r.variant && <div className="shrink-0 text-sm text-slate-600">вариант {r.variant}</div>}
        </div>
        {r.account && <div className="text-sm text-slate-500 truncate">{r.account}</div>}
        <div className="mt-1 text-sm">
          {r.status === 'finished' ? (
            <span className="text-slate-600">
              <span className="font-semibold text-slate-900">{r.score}</span>
              {r.finishedAt && ` · ${fmtTime(r.finishedAt)}`}{r.took && ` · ${r.took}`}
              {r.fast && <span className="ml-2 font-semibold text-amber-700">быстро</span>}
            </span>
          ) : (
            <span className={r.status === 'running' ? 'text-indigo-700' : r.status === 'not_started' ? 'text-slate-500' : 'text-amber-700'}>{r.note}</span>
          )}
        </div>
        {alerts.length > 0 && (
          <dl className="mt-1.5 space-y-0.5 text-sm">
            {alerts.map((a) => (
              <div key={a.key} className="flex gap-2">
                <dt className="shrink-0 w-24 text-slate-500">{a.label}</dt>
                <dd className={a.now ? 'min-w-0 font-semibold text-rose-700' : 'min-w-0 text-amber-700'}>{a.text}</dd>
              </div>
            ))}
          </dl>
        )}
        {(r.canReopen || r.canResetDevice || r.canResetWindow) && (
          <div className="mt-2 space-y-2">
            {reopenBtn(r, true)}
            {deviceBtn(r, true)}
            {windowBtn(r, true)}
            {r.canResetWindow && <p className="text-xs text-slate-500">Сбрасывайте, когда окно у ученика уже на весь экран, а билет всё ещё закрыт заставкой.</p>}
          </div>
        )}
      </li>
    );
  };
  // На телефоне те, кто прямо сейчас не в билете, идут первыми: не нужно листать весь класс
  const attention = splitAttention(rows);

  // Приглашённый или записавшийся без попытки: только имя и состояние, без баллов
  const inviteCard = (r: InviteRowView) => (
    <li key={`inv-${r.id}`} className="px-3 py-3">
      <div className="font-semibold text-slate-900 break-words">{r.name}</div>
      <div className="mt-1 text-sm text-slate-500">{r.note}</div>
    </li>
  );

  const boardNote = !hw
    ? (waiting ? 'Ждём учеников: начните, когда все придут.' : open ? 'Список обновляется сам.' : 'Запуск закрыт.')
    : stage === 'scheduled' ? 'Срок ещё не начался: ученики могут открыть ссылку и записаться заранее.'
    : stage === 'open' ? 'Ученики начинают билет сами. Список обновляется сам.'
    : stage === 'finishing' ? 'Начать уже нельзя: ждём, пока допишут начавшие. Баллы и разбор уйдут ученикам сами.'
    : link.results_sent_at ? 'Домашка закончена: баллы и разбор отправлены ученикам.' : 'Домашка закрыта.';

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0 space-y-0.5">
          {hw && (
            <p className="text-sm font-semibold text-slate-900">
              {homeworkSummary(link, { started: rows.length, finished: finishedCount, notStarted: pending.length })}
            </p>
          )}
          <p className="text-sm text-slate-600">{boardNote}</p>
        </div>
        <Button variant="secondary" size="sm" className="w-full sm:hidden" aria-expanded={showActions} onClick={() => setShowActions((v) => !v)}>
          Действия с запуском<ChevronDown className={`w-4 h-4 transition-transform ${showActions ? 'rotate-180' : ''}`} />
        </Button>
        <div className={`${showActions ? 'flex' : 'hidden'} flex-col gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center`}>
          {open && !hw && (
            <Button
              variant="secondary" size="sm" icon={Presentation} title="Откроется в новой вкладке: QR-код, список вошедших, таймер и кто ушёл со страницы"
              onClick={() => window.open(examScreenPath(link.code), '_blank', 'noopener')}
            >На экран</Button>
          )}
          {state === 'open' && !hw && (
            <Button
              variant="secondary" size="sm" icon={noLate ? DoorOpen : DoorClosed} loading={late.isPending}
              title={noLate ? 'Сейчас новые ученики войти не могут' : 'Сейчас опоздавшие могут войти и получить остаток времени'}
              onClick={() => late.mutate()}
            >{lateToggleLabel(noLate)}</Button>
          )}
          <Button variant="secondary" size="sm" icon={BarChart3} onClick={() => setShowStats((v) => !v)}>{showStats ? 'Скрыть разбор' : 'Разбор по вопросам'}</Button>
          <ExamExcelButton link={link} />
          {/* Домашке разбор не нужен: баллы и разбор уходят ученикам сами, когда закончат все */}
          {!hw && <Button variant="secondary" size="sm" icon={Send} loading={send.isPending} disabled={!review.enabled} title={review.hint || undefined} onClick={onSendReview}>Отправить разбор ученикам</Button>}
          {hw && state === 'open' && <Button variant="secondary" size="sm" icon={CalendarClock} onClick={() => (extendOpen ? setExtendOpen(false) : openExtend())}>Продлить срок</Button>}
          {open && <Button variant="danger-soft" size="sm" icon={Lock} loading={close.isPending} onClick={onClose}>{hw ? 'Закрыть досрочно' : 'Закрыть'}</Button>}
        </div>
      </div>
      {!hw && !review.enabled && review.hint && !isLoading && <p className={`text-xs text-slate-500 ${showActions ? '' : 'hidden sm:block'}`}>{review.hint}</p>}
      {hw && extendOpen && state === 'open' && (
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <label className="block text-sm text-slate-700">
            <span className="block mb-1 font-medium">Новый конец срока</span>
            <input type="datetime-local" className={`${inputClass} min-h-[44px] sm:max-w-xs`} value={extendTo} onChange={(e) => setExtendTo(e.target.value)} />
          </label>
          {extendError && <p role="alert" className="text-sm font-medium text-rose-700">{extendError}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" size="sm" className="w-full sm:w-auto" loading={extend.isPending} disabled={!!extendError} onClick={() => extend.mutate()}>Сохранить</Button>
            <Button variant="ghost" size="sm" className="w-full sm:w-auto" onClick={() => setExtendOpen(false)}>Отмена</Button>
          </div>
        </div>
      )}
      {showStats && <QuestionStats code={link.code} batchId={link.batch_id} sessionStartAt={fromAt} />}

      {waiting ? (
        <SessionLobby link={link} />
      ) : isLoading ? (
        <div className="flex items-center text-sm text-slate-500 py-4"><Loader2 className="w-4 h-4 mr-2 animate-spin" />Загружаю…</div>
      ) : rows.length === 0 && pending.length === 0 ? (
        <p className="text-sm text-slate-500 py-4">
          {hw ? 'Пока никто не начал. Ученики появятся здесь, как только запишутся или начнут билет.' : 'Пока никто не начал. Ученики появятся здесь, как только откроют ссылку и нажмут «Войти в билет».'}
        </p>
      ) : (
        <>
        {/* Телефон и планшет: карточки (таблице из девяти столбцов нужна ширина от 900 px). Сначала те, кто сейчас не в билете */}
        <div className="lg:hidden space-y-2">
          {attention.now.length > 0 && (
            <>
              <div className="text-sm font-semibold text-rose-700">Сейчас не в билете: {attention.now.length}</div>
              <ul className="rounded-lg border border-rose-200 divide-y divide-rose-200 overflow-hidden">{attention.now.map(card)}</ul>
              {attention.rest.length > 0 && <div className="pt-1 text-sm font-semibold text-slate-600">Остальные: {attention.rest.length}</div>}
            </>
          )}
          {attention.rest.length > 0 && <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">{attention.rest.map(card)}</ul>}
          {pending.length > 0 && (
            <>
              <div className="pt-1 text-sm font-semibold text-slate-600">Не начинали: {pending.length}</div>
              <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">{pending.map(inviteCard)}</ul>
            </>
          )}
        </div>
        <div className="hidden lg:block overflow-x-auto -mx-1.5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-1.5 py-2 font-semibold">Имя</th>
                <th className="px-1.5 py-2 font-semibold">Аккаунт</th>
                <th className="px-1.5 py-2 font-semibold">Вариант</th>
                <th className="px-1.5 py-2 font-semibold">Уходил</th>
                <th className="px-1.5 py-2 font-semibold" title="Попытки скопировать текст билета: копирование, вырезание, меню по долгому нажатию">Копировал</th>
                <th className="px-1.5 py-2 font-semibold" title="Страница билета подаёт сигнал раз в 15 секунд. Долгий разрыв без ухода со страницы — нет интернета или билет закрыли">Связь</th>
                <th className="px-1.5 py-2 font-semibold" title="Билет привязан к устройству, на котором его открыли первым. Здесь же отметка, если окно Telegram у ученика уменьшено или меньше экрана телефона">Устройство</th>
                <th className="px-1.5 py-2 font-semibold">Баллы</th>
                <th className="px-1.5 py-2 font-semibold" title="Когда сдал и сколько писал билет">Сдал</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-1.5 py-2.5 font-semibold text-slate-900">{r.name}</td>
                  <td className="px-1.5 py-2.5 text-slate-600">{r.account}</td>
                  <td className="px-1.5 py-2.5 text-slate-700">{r.variant}</td>
                  <td className={r.awayNow ? 'px-1.5 py-2.5 font-semibold text-rose-700' : r.away ? 'px-1.5 py-2.5 text-amber-700' : 'px-1.5 py-2.5 text-slate-400'}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span>{r.away || '—'}</span>{reopenBtn(r)}</div>
                  </td>
                  <td className={r.copy ? 'px-1.5 py-2.5 text-amber-700' : 'px-1.5 py-2.5 text-slate-400'}>{r.copy || '—'}</td>
                  <td className={r.offlineNow ? 'px-1.5 py-2.5 font-semibold text-rose-700' : r.offline ? 'px-1.5 py-2.5 text-amber-700' : 'px-1.5 py-2.5 text-slate-400'}>{r.offline || '—'}</td>
                  <td className={r.device ? 'px-1.5 py-2.5 text-amber-700' : 'px-1.5 py-2.5 text-slate-400'}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span>{r.device || '—'}</span>{deviceBtn(r)}{windowBtn(r)}</div>
                  </td>
                  {r.status === 'finished' ? (
                    <>
                      <td className="px-1.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">{r.score}</td>
                      {/* Время и срок — одной строкой; отметка «быстро» на узком экране уходит под них и не раздвигает таблицу */}
                      <td className="px-1.5 py-2.5 text-slate-600">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="whitespace-nowrap">{fmtTime(r.finishedAt)}{r.took && <span className="text-slate-500"> · {r.took}</span>}</span>
                          {r.fast && <span className="whitespace-nowrap font-semibold text-amber-700" title={FAST_HINT}>быстро</span>}
                        </div>
                      </td>
                    </>
                  ) : (
                    <td colSpan={2} className={r.status === 'running' ? 'px-1.5 py-2.5 text-indigo-700 whitespace-nowrap' : r.status === 'not_started' ? 'px-1.5 py-2.5 text-slate-500' : 'px-1.5 py-2.5 text-amber-700'}>{r.note}</td>
                  )}
                </tr>
              ))}
              {pending.map((r) => (
                <tr key={`inv-${r.id}`} className="border-b border-slate-100 last:border-0">
                  <td className="px-1.5 py-2.5 font-semibold text-slate-900">{r.name}</td>
                  <td colSpan={8} className="px-1.5 py-2.5 text-slate-500">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
};
