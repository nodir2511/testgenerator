import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExamApiError, apiAdvance, apiCopy, apiFocus, apiOpen, apiPing, apiSave, apiSubmit, getServerOffset, tgApp, type AwayRules } from './api';
import { EXAM_PING_MS } from '../../supabase/functions/_shared/exam';
import { COPY_EVENTS, createCopyGuard, isEditable } from './copyGuard';
import { watermarkImage, watermarkText } from './watermark';
import { createAwayReporter, type FocusSignal } from './awayReporter';
import { createFocusWatch, type FocusWatch } from './focusWatch';
import { createSignalLog, type SignalLog } from './signalLog';
import { useWindowGuard } from './useWindowGuard';
import { createKeepAwake, type WakeLockApi } from './keepAwake';
import { examErrorText, examTexts } from './i18n';
import { ExamQuestion } from './ExamQuestion';
import { isAnswered as isAnsweredQ, openCellsFor, saveOutcome, saveStatus, SAVE_WAIT_MAX_TRIES, SAVE_WAIT_RETRY_MS } from './examLogic';
import { nextOpenPos, ticketFlagged, ticketStartPos, countAnswered, formatRemaining, navIndexes, progressFraction, remainingMs, stepNav, type Answer, type Answers, type ExamQ, type Lang } from './examLogic';

const RETRY_MS = 4000;

/** Экран билета: все вопросы подряд, сверху таймер, счётчик и «Сдать». Каждый ответ сразу уходит на сервер. */
export function ExamTicket({ code, lang, subject, deadline, questions: initialQuestions, initialAnswers, away, noBack = false, startPos = 0, studentName, winEpoch = 0, burned: initialBurned, flagged = false, onFinished, onAwayClosed }: {
  code: string; lang: Lang; subject: string; deadline: string; questions: ExamQ[]; initialAnswers: Answers;
  /** Правило о выходах: включено ли и сколько уже израсходовано (нет — старый сервер, правила нет) */
  away?: AwayRules;
  /** Без возврата к вопросам (галочка преподавателя); startPos — номер вопроса, до которого ученик уже дошёл */
  noBack?: boolean; startPos?: number;
  /** Имя ученика для водяного знака поверх билета */
  studentName?: string;
  /** Номер замера окна с сервера: вырос — замеры начинаются заново (преподаватель вернул ученика в билет или сбросил замер) */
  winEpoch?: number;
  /** Вопросы, сгоревшие при выходе из билета (ответ на них не меняется) */
  burned?: string[];
  /** Нарушение уже было (по данным сервера): шапка билета красная с самого начала */
  flagged?: boolean;
  onFinished: (r: { score: number | null; max: number | null; pending?: boolean }) => void;
  /** Правило о выходах закрыло билет: наверху перечитают состояние и покажут итог */
  onAwayClosed: () => void;
}) {
  const t = examTexts(lang); // весь интерфейс билета и предупреждения — на языке, который выбрал ученик
  const tRef = useRef(t);
  tRef.current = t;
  // «Без возврата»: сервер присылает только текущий вопрос (у остальных snapshot.hidden), следующий приходит в ответе
  // на «Далее» — поэтому список вопросов живёт в состоянии и дополняется по ходу билета
  const [questions, setQuestions] = useState<ExamQ[]>(initialQuestions);
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set()); // последняя отправка не удалась (красное)
  const [saved, setSaved] = useState<Set<string>>(new Set()); // сервер подтвердил запись (зелёное)
  const flag = (set: 'failed' | 'saved', tqId: string, on: boolean) => {
    (set === 'failed' ? setFailed : setSaved)((prev) => {
      if (prev.has(tqId) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(tqId); else next.delete(tqId);
      return next;
    });
  };
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(Date.now());
  const nav = useMemo(() => navIndexes(questions), [questions]);
  const [pos, setPos] = useState(() => ticketStartPos(questions, initialAnswers, new Set(initialBurned ?? []), noBack, startPos));
  const [skipWarn, setSkipWarn] = useState(false); // «без возврата»: предупредили, что вопрос останется без ответа
  // Правило о выходах: каждый выход сжигает вопрос, который был на экране, — ответ на него больше не меняется
  const [burned, setBurned] = useState<ReadonlySet<string>>(() => new Set(initialBurned ?? []));
  const [movedFrom, setMovedFrom] = useState<number | null>(null); // номер сгоревшего вопроса, с которого ушли
  const curQRef = useRef<string | undefined>(undefined); // вопрос на экране: его запоминает уход

  const answersRef = useRef(answers);
  const burnedRef = useRef(burned);
  burnedRef.current = burned;
  const unsavedRef = useRef(unsaved);
  const ver = useRef<Record<string, number>>({});
  const flying = useRef(new Map<string, Promise<void>>()); // сохранения в полёте: сдача ждёт их
  const submittingRef = useRef(false);
  const doneRef = useRef(false);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const onAwayClosedRef = useRef(onAwayClosed);
  onAwayClosedRef.current = onAwayClosed;

  // Срок задаёт сервер; остаток считаем по часам сервера (смещение обновляется с каждым ответом)
  const offset = getServerOffset();
  const left = remainingMs(deadline, offset ?? 0, now);
  const { answered, total } = useMemo(() => countAnswered(questions, answers), [questions, answers]);

  // Набор неотправленных ведём синхронно в ref (его читает сдача), в state — для показа
  const markUnsaved = (tqId: string, on: boolean) => {
    if (unsavedRef.current.has(tqId) === on) return;
    const next = new Set(unsavedRef.current);
    if (on) next.add(tqId); else next.delete(tqId);
    unsavedRef.current = next;
    setUnsaved(next);
  };

  const finish = useCallback(async (auto: boolean) => {
    if (submittingRef.current || doneRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setNotice('');
    try {
      // Сдача идёт после сохранений: сначала ждём те, что в полёте (не дольше 3 с), потом досылаем неотправленные
      const settle = (ps: Promise<unknown>[]) => Promise.race([Promise.allSettled(ps), new Promise((r) => setTimeout(r, 3000))]);
      timers.current.forEach(clearTimeout); // отложенные отправки заменяет досылка ниже
      timers.current.clear();
      await settle([...flying.current.values()]);
      const rest = Object.keys(ver.current).filter((id) => unsavedRef.current.has(id) && !flying.current.has(id));
      await settle(rest.map((id) => apiSave(code, id, answersRef.current[id] ?? null).catch(() => undefined)));
      const r = await apiSubmit(code);
      doneRef.current = true;
      onFinishedRef.current(r);
    } catch (e) {
      setNotice(e instanceof ExamApiError ? examErrorText(e, lang) : tRef.current.submitFailed);
      if (auto) setConfirm(false);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [code, lang]);

  const send = useCallback((tqId: string): Promise<void> => {
    if (flying.current.has(tqId) || doneRef.current) return flying.current.get(tqId) ?? Promise.resolve();
    const p = (async () => {
      try {
        let waits = 0;
        for (;;) {
          const v = ver.current[tqId] ?? 0;
          const r = await apiSave(code, tqId, answersRef.current[tqId] ?? null);
          const out = saveOutcome(r);
          if (out === 'finish') { void finish(true); return; } // срок вышел или запуск закрыт — сдаём то, что сохранено
          // Часы сервера на границе старта ещё «до начала»: ответ не записан — повторяем, не сдаём
          if (out === 'retry') {
            if (++waits > SAVE_WAIT_MAX_TRIES || doneRef.current) { flag('failed', tqId, true); return; } // остаётся «не сохранено», повтор по таймеру
            await new Promise((res) => setTimeout(res, SAVE_WAIT_RETRY_MS));
            continue;
          }
          if (out === 'keep') { flag('failed', tqId, true); return; } // остаётся «не сохранено»
          flag('failed', tqId, false);
          if ((ver.current[tqId] ?? 0) === v) { markUnsaved(tqId, false); flag('saved', tqId, true); setNotice(''); return; }
        }
      } catch (e) {
        if (e instanceof ExamApiError && e.status === 401) setNotice(tRef.current.sessionExpired);
        else if (e instanceof ExamApiError && !e.retryable) { markUnsaved(tqId, false); setNotice(examErrorText(e, lang)); }
        // сеть: остаётся «не сохранено», повтор по таймеру
        else flag('failed', tqId, true);
      } finally {
        flying.current.delete(tqId);
      }
      })();
    flying.current.set(tqId, p);
    return p;
  }, [code, lang, finish]);

  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => { const m = timers.current; return () => m.forEach(clearTimeout); }, []);

  // deferred — набор числа: ответ учитывается сразу, на сервер уходит после паузы (или по blur)
  const onAnswer = (tqId: string, a: Answer, deferred = false) => {
    if (burnedRef.current.has(tqId)) return; // вопрос сгорел: ответ не меняется
    const next = { ...answersRef.current, [tqId]: a };
    answersRef.current = next;
    setAnswers(next);
    ver.current[tqId] = (ver.current[tqId] ?? 0) + 1;
    markUnsaved(tqId, true);
    flag('saved', tqId, false);
    flag('failed', tqId, false);
    clearTimeout(timers.current.get(tqId));
    timers.current.delete(tqId);
    if (deferred) timers.current.set(tqId, setTimeout(() => { timers.current.delete(tqId); void send(tqId); }, 700));
    else void send(tqId);
  };

  // Таймер
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  // Авто-сдача только когда по часам сервера время вышло. Времени сервера нет — сначала спрашиваем сервер (open), он же сдаёт просроченную попытку.
  const expired = left <= 0;
  useEffect(() => {
    if (!expired) return;
    const tick = async () => {
      if (getServerOffset() !== null) { void finish(true); return; }
      try {
        const v = await apiOpen(code);
        if (v.state === 'finished' && !doneRef.current) { doneRef.current = true; onFinishedRef.current(v.attempt); }
      } catch { /* повторим по таймеру */ }
    };
    void tick();
    const t = setInterval(() => void tick(), RETRY_MS);
    return () => clearInterval(t);
  }, [expired, finish, code]);

  // Повтор неотправленных ответов
  useEffect(() => {
    if (unsaved.size === 0) return;
    const t = setInterval(() => { for (const id of unsavedRef.current) void send(id); }, RETRY_MS);
    return () => clearInterval(t);
  }, [unsaved.size, send]);

  // Экран не гаснет, пока идёт билет: иначе погасший экран засчитался бы как уход. Телефон снимает удержание сам, когда
  // страницу сворачивают, — после возвращения и при нажатии берём его заново. Где такой возможности нет, ничего не меняется
  useEffect(() => {
    const keep = createKeepAwake((navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock, () => document.visibilityState === 'visible');
    const refresh = () => keep.refresh();
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pointerdown', refresh, true);
    return () => {
      keep.stop();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pointerdown', refresh, true);
    };
  }, []);

  // Журнал сигналов телефона (что сообщает страница: скрыта, без фокуса, размер окна, «заморозка»): уходит на сервер
  // вместе с сигналом связи. На уходы и баллы не влияет — по нему видно, что на самом деле сообщает каждый телефон
  const logRef = useRef<SignalLog | null>(null);
  if (!logRef.current) logRef.current = createSignalLog();
  const log = logRef.current;

  // Уход со страницы: свернули Telegram, другое окно или приложение поверх, телефон «заморозил» страницу в фоне
  // (focusWatch) или окно Telegram уменьшили (ниже). Сообщаем серверу, преподаватель видит это в таблице.
  // Здесь же сигнал связи — раз в 15 с и сразу после возвращения: сервер считает разрывы между сигналами, долгий
  // разрыв без записанного ухода — «не на связи» (нет интернета или страницу закрыли); ошибки не важны
  const [awayCount, setAwayCount] = useState(0);
  const [awayInfo, setAwayInfo] = useState<AwayRules | undefined>(away); // счётчики правила — с сервера
  const [epoch, setEpoch] = useState(winEpoch); // номер замера окна: преподаватель может сбросить замер посреди билета
  const watchRef = useRef<FocusWatch | null>(null);
  useEffect(() => {
    const tg = tgApp();
    // Сторож создаётся ниже, а первое сообщение серверу уходит уже во время его создания — поэтому через переменную
    let watch: FocusWatch | null = null;
    const ping = () => {
      if (!watch || doneRef.current || document.visibilityState !== 'visible') return;
      watch.tick();
      // Страницу только что «разморозили»: сначала до сервера должен дойти пропущенный уход, иначе тот же разрыв
      // он посчитает ещё и как «нет связи»
      if (watch.pingHeld()) return;
      const batch = log.take();
      apiPing(code, batch).then(
        (r) => { if (typeof r.winEpoch === 'number') setEpoch(r.winEpoch); },
        () => { log.restore(batch); log.add('pf'); },
      );
    };
    const report = async (isAway: boolean, ms?: number, q?: string) => {
      const held = watch?.pingHeld() === true;
      const r = await apiFocus(code, isAway, ms, q);
      if (r.away) setAwayInfo(r.away);
      const got = r.burned;
      if (got?.some((id) => !burnedRef.current.has(id))) setBurned((prev) => new Set([...prev, ...got]));
      // Третий выход или больше допустимого времени вне страницы: сервер закрыл билет — дальше ничего не шлём
      if (r.closed && !doneRef.current) { doneRef.current = true; onAwayClosedRef.current(); }
      // Пропущенный уход дошёл — сигнал связи больше не ждёт
      if (held && !isAway && ms != null) { watch?.release(); ping(); }
      return r;
    };
    const reporter = createAwayReporter(report, {
      isRetryable: (e) => !(e instanceof ExamApiError) || e.retryable,
      question: () => curQRef.current, // вопрос на экране в момент ухода — при правиле о выходах он сгорит
    });
    log.add('st', document.hidden ? 1 : 0, document.hasFocus() ? 1 : 0, tg?.isActive === false ? 0 : 1);
    const w = createFocusWatch({
      reporter, now: Date.now,
      isHidden: () => document.hidden,
      hasFocus: () => document.hasFocus(),
      isInactive: () => tg?.isActive === false,
      log: (c, ...n) => log.add(c, ...n),
      onChange: () => setAwayCount(reporter.count),
    });
    watch = w;
    watchRef.current = w;

    const on = (sig: Exclude<FocusSignal, 'small' | 'full'>) => () => w.signal(sig);
    const onVisibility = () => { w.signal(document.hidden ? 'hidden' : 'visible'); ping(); };
    const onHidden = on('hidden'), onBlur = on('blur'), onFocus = on('focus'), onTouch = on('touch');
    const onInactive = on('inactive'), onActive = on('active');
    // Раз в секунду: заметить «заморозку» (между срабатываниями прошло намного больше секунды) и записать в журнал
    // то, о чём телефон событием не сообщил (фокус и «Telegram на экране» читаем сами)
    let hadFocus = document.hasFocus();
    let wasActive = tg?.isActive;
    const second = () => {
      w.tick();
      const f = document.hasFocus();
      if (f !== hadFocus) { hadFocus = f; log.add('hf', f ? 1 : 0); }
      const act = tg?.isActive;
      if (act !== wasActive) { wasActive = act; if (typeof act === 'boolean') log.add('ia', act ? 1 : 0); }
    };
    ping();
    const pingTimer = setInterval(ping, EXAM_PING_MS);
    const secondTimer = setInterval(second, 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHidden);
    window.addEventListener('pageshow', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pointerdown', onTouch, true);
    window.addEventListener('keydown', onTouch, true);
    tg?.onEvent?.('deactivated', onInactive);
    tg?.onEvent?.('activated', onActive);
    return () => {
      w.stop();
      reporter.stop();
      watch = null;
      watchRef.current = null;
      clearInterval(pingTimer);
      clearInterval(secondTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHidden);
      window.removeEventListener('pageshow', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pointerdown', onTouch, true);
      window.removeEventListener('keydown', onTouch, true);
      tg?.offEvent?.('deactivated', onInactive);
      tg?.offEvent?.('activated', onActive);
    };
  }, [code, log]);

  // Окно Telegram стало меньше, чем было на этом же телефоне (плавающее окно, экран пополам): страница при этом
  // «видна» и «в фокусе», других сигналов телефон не даёт. Это уход, и билет закрыт заставкой, пока окно не развернут
  const winSmall = useWindowGuard(code, epoch, (m) => log.add('rs', m.w, m.h, m.angle ?? -1));
  useEffect(() => { watchRef.current?.size(winSmall); }, [winSmall]);

  // Полный экран на время билета (Telegram 8.0+; на компьютере и в старых версиях просто не включится), подтверждение
  // при закрытии и без жеста «смахнуть вниз» — меньше случайных выходов. При переходе в полный экран страница может
  // на миг потерять фокус: первые секунды такие сигналы уходом не считаем (watch.quiet)
  const enterFullscreen = useCallback(() => {
    const tg = tgApp();
    try {
      tg?.expand();
      if (tg?.isVersionAtLeast?.('8.0') === true) { watchRef.current?.quiet(); tg.requestFullscreen?.(); }
    } catch { /* в этой версии Telegram метода нет */ }
  }, []);
  useEffect(() => {
    const tg = tgApp();
    const modern = (v: string) => { try { return tg?.isVersionAtLeast?.(v) === true; } catch { return false; } };
    const safe = (fn: (() => void) | undefined) => { try { fn?.call(tg); } catch { /* в этой версии Telegram метода нет */ } };
    const onFullscreen = () => { watchRef.current?.quiet(); log.add('fs', tg?.isFullscreen ? 1 : 0); };
    const fs = modern('8.0');
    if (fs) { enterFullscreen(); tg?.onEvent?.('fullscreenChanged', onFullscreen); }
    if (modern('6.2')) safe(tg?.enableClosingConfirmation);
    if (modern('7.7')) safe(tg?.disableVerticalSwipes);
    return () => {
      if (fs) { tg?.offEvent?.('fullscreenChanged', onFullscreen); if (tg?.isFullscreen) safe(tg?.exitFullscreen); }
      if (modern('6.2')) safe(tg?.disableClosingConfirmation);
      if (modern('7.7')) safe(tg?.enableVerticalSwipes);
    };
  }, [enterFullscreen, log]);

  // Запрет копирования: выделение отключено стилями (.exam-nocopy), а копирование, вырезание, перетаскивание и меню
  // по долгому нажатию отменяются; каждая попытка уходит на сервер. Снимок экрана страница запретить не может
  const [copyCount, setCopyCount] = useState(0);
  useEffect(() => {
    const guard = createCopyGuard(() => { void apiCopy(code).catch(() => undefined); });
    const onCopy = (e: Event) => {
      if (isEditable(e.target as HTMLElement | null)) return; // в клетках ответа меню и выделение нужны ученику
      e.preventDefault();
      if (doneRef.current) return;
      if (guard.hit()) setCopyCount(guard.count);
    };
    const onDrag = (e: Event) => e.preventDefault();
    for (const ev of COPY_EVENTS) document.addEventListener(ev, onCopy, true);
    document.addEventListener('dragstart', onDrag, true);
    return () => {
      for (const ev of COPY_EVENTS) document.removeEventListener(ev, onCopy, true);
      document.removeEventListener('dragstart', onDrag, true);
    };
  }, [code]);

  useEffect(() => {
    document.getElementById(`strip-${pos}`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    window.scrollTo({ top: 0 });
  }, [pos]);

  useEffect(() => { setSkipWarn(false); }, [pos]);

  // Вопрос на экране сгорел (ученик выходил из билета) — переходим к следующему несгоревшему и говорим, какой закрыт.
  // Только когда список сгоревших изменился: открыть сгоревший вопрос самому (полоса номеров) можно — посмотреть ответ
  const latest = useRef({ pos, nav, questions });
  latest.current = { pos, nav, questions };
  const seenBurned = useRef(burned);
  useEffect(() => {
    if (seenBurned.current === burned) return;
    seenBurned.current = burned;
    const { pos: p, nav: n, questions: qs } = latest.current;
    const cur = qs[n[p]];
    if (!cur || !burned.has(cur.tqId)) return;
    const next = nextOpenPos(n, qs, burned, p, noBack);
    if (next === p) return;
    setMovedFrom(p + 1);
    if (!noBack) { setPos(next); return; }
    void loadQuestionRef.current(n[next]).then((ok) => { if (ok) setPos(next); });
  }, [burned, noBack]);
  // Ученик сам перешёл к другому вопросу — сообщение о сгоревшем больше не нужно
  const goTo = (p: number) => { setMovedFrom(null); setPos(p); };

  // «Далее». Без возврата к вопросам: сначала дожидаемся сохранения ответа (потом сервер его уже не примет),
  // о вопросе без ответа предупреждаем один раз, затем сообщаем серверу новый номер вопроса
  const goNext = async () => {
    if (pos >= nav.length - 1) { setConfirm(true); return; }
    const nextPos = stepNav(nav.length, pos, 1);
    if (!noBack) { goTo(nextPos); return; }
    const cur = questions[nav[pos]];
    if (timers.current.has(cur.tqId)) { clearTimeout(timers.current.get(cur.tqId)); timers.current.delete(cur.tqId); void send(cur.tqId); }
    if (unsavedRef.current.has(cur.tqId)) {
      await Promise.race([flying.current.get(cur.tqId) ?? send(cur.tqId), new Promise((r) => setTimeout(r, 3000))]);
      if (unsavedRef.current.has(cur.tqId)) { setNotice(tRef.current.noBackUnsaved); return; }
    }
    // Сгоревший вопрос без ответа — предупреждать не о чем: ответить на него уже нельзя
    if (!isAnsweredQ(cur.snapshot.type, answersRef.current[cur.tqId]) && !skipWarn && !burned.has(cur.tqId)) { setSkipWarn(true); return; }
    // Следующего вопроса на телефоне ещё нет: его отдаёт сервер вместе с новым номером
    if (await loadQuestion(nav[nextPos])) goTo(nextPos);
  };

  // «Без возврата»: получить с сервера вопрос с номером index (и сообщить, что ученик до него дошёл)
  const loading = useRef(false);
  const loadQuestion = async (index: number): Promise<boolean> => {
    if (loading.current) return false;
    loading.current = true;
    try {
      const r = await apiAdvance(code, index);
      const got = r.question;
      if (!got || r.index === undefined) { setNotice(tRef.current.noBackNextFailed); return false; }
      setQuestions((prev) => prev.map((x, i) => (i === r.index ? got : x)));
      setNotice('');
      return r.index === index;
    } catch (e) {
      setNotice(e instanceof ExamApiError && !e.retryable ? examErrorText(e, lang) : tRef.current.noBackNextFailed);
      return false;
    } finally { loading.current = false; }
  };
  const loadQuestionRef = useRef(loadQuestion);
  loadQuestionRef.current = loadQuestion;

  const qi = nav[pos];
  const q = qi === undefined ? undefined : questions[qi];
  curQRef.current = q?.tqId;
  const qBurned = q ? burned.has(q.tqId) : false;
  // Шапка краснеет после первого нарушения и остаётся красной до конца: преподаватель видит это издалека
  const barFlagged = ticketFlagged({ flagged, away: awayCount, copies: copyCount, burned: burned.size });
  const last = pos >= nav.length - 1;
  const unanswered = total - answered;
  return (
    <div className="exam-app exam-nocopy" style={{ paddingBottom: 100 }}>
      <div className={`exam-bar${barFlagged ? ' flagged' : ''}`} style={{ flexWrap: 'wrap' }}>
        <span className={`timer${left < 60_000 ? ' low' : ''}`}>{formatRemaining(left)}</span>
        <span className="count">
          {t.progress(pos + 1, total, answered)}
          {unsaved.size > 0 && (failed.size > 0
            ? <span className="unsaved"> · {t.unsavedCount(failed.size)}</span>
            : <span className="saving"> · {t.saving}</span>)}
        </span>
        <div className="exam-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}>
          <div style={{ width: `${Math.round(progressFraction(answered, total) * 100)}%` }} />
        </div>
        <div className="exam-strip">
          {nav.map((idx, p) => (
            <button
              key={questions[idx].tqId} id={`strip-${p}`} type="button" aria-label={t.questionAria(p + 1)}
              className={`${p === pos ? 'cur ' : ''}${isAnsweredQ(questions[idx].snapshot.type, answers[questions[idx].tqId]) ? 'done ' : ''}${burned.has(questions[idx].tqId) ? 'burned' : ''}`}
              disabled={noBack && p !== pos} onClick={() => goTo(p)}
            >{p + 1}</button>
          ))}
        </div>
      </div>

      {notice && <div className="exam-card lost">{notice}</div>}
      {movedFrom !== null && !qBurned && <div className="exam-card lost" role="status">{t.burnedMoved(movedFrom)}</div>}
      {awayInfo?.strict ? (
        <div className={`exam-card exam-rule${awayInfo.count > 0 || awayInfo.ms > 0 ? ' lost' : ''}`} role="status">
          <b>{t.awayRule(awayInfo.maxCount, Math.round(awayInfo.maxMs / 1000))}</b>
          <div className="hint">{t.awayUsed(awayInfo.count, awayInfo.maxCount, Math.min(Math.round(awayInfo.maxMs / 1000), Math.ceil(awayInfo.ms / 1000)), Math.round(awayInfo.maxMs / 1000))}</div>
        </div>
      ) : awayCount > 0 && (
        <div className="exam-card lost" role="status">
          {t.away(awayCount)}
        </div>
      )}
      {copyCount > 0 && <div className="exam-card lost" role="status">{t.copyBlocked(copyCount)}</div>}
      {noBack && <div className={`exam-card exam-rule${skipWarn ? ' lost' : ''}`} role="status">{skipWarn ? t.noBackSkip : t.noBackRule}</div>}

      {q && q.snapshot?.hidden === true ? (
        <div className="exam-card lost" role="status">
          <div>{t.questionMissing}</div>
          <button type="button" className="exam-btn small" style={{ marginTop: 10 }} onClick={() => void loadQuestion(qi)}>{t.loadQuestion}</button>
        </div>
      ) : q && (
        <div className={qBurned ? 'exam-burned' : undefined}>
          {qBurned && <div className="exam-card lost" role="status">{t.burnedHere}</div>}
          <ExamQuestion
            key={q.tqId} snap={q.snapshot} n={pos + 1} lang={lang} prevPassageId={null}
            answer={answers[q.tqId]} saveState={saveStatus(q.tqId, unsaved, failed, saved)} onAnswer={(a, d) => onAnswer(q.tqId, a, d)}
            onEnter={() => void goNext()}
            openCells={openCellsFor(subject)} aiNotice
          />
        </div>
      )}

      <div className="exam-nav">
        {!noBack && <button type="button" className="exam-btn ghost" disabled={pos === 0} onClick={() => goTo(stepNav(nav.length, pos, -1))}>{t.back}</button>}
        <button type="button" className={noBack ? 'exam-btn full' : 'exam-btn'} disabled={submitting} onClick={() => void goNext()}>{last ? t.submit : t.next}</button>
      </div>

      {/* Имя ученика поверх билета: снимок экрана показывает, чей он */}
      <div className="exam-wm" aria-hidden="true" style={{ backgroundImage: watermarkImage(watermarkText(studentName, code)) }} />

      {/* Окно Telegram уменьшено: билет закрыт сплошной заставкой, пока его не развернут (в это время идёт уход) */}
      {winSmall && (
        <div className="exam-block" role="alertdialog" aria-modal="true" aria-label={t.winSmallTitle}>
          <b>{t.winSmallTitle}</b>
          <div className="hint">{t.winSmallText}</div>
          <button type="button" className="exam-btn" onClick={enterFullscreen}>{t.winSmallButton}</button>
        </div>
      )}

      {confirm && (
        <div className="exam-modal" onClick={() => !submitting && setConfirm(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <b style={{ fontSize: 18 }}>{t.confirmTitle(unanswered)}</b>
            <div className="hint">{t.confirmHint(answered, total, unanswered)}</div>
            {notice && <div style={{ color: 'var(--bad)' }}>{notice}</div>}
            <button type="button" className="exam-btn" disabled={submitting} onClick={() => void finish(false)}>{submitting ? t.submitting : t.confirmYes}</button>
            <button type="button" className="exam-btn ghost" disabled={submitting} onClick={() => setConfirm(false)}>{t.confirmBack}</button>
          </div>
        </div>
      )}
    </div>
  );
}
