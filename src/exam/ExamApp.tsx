import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EXAM_POLL_MS } from '../../supabase/functions/_shared/exam';
import { ExamApiError, apiOpen, apiRegister, apiReport, apiReview, apiStart, isBlockedError, waitTelegram, type OpenResponse, type SubmitResult } from './api';
import { ExamTicket } from './ExamTicket';
import { ExamLobby } from './ExamLobby';
import { HomeworkAccepted, HomeworkOver, HomeworkScheduled, HomeworkStart } from './HomeworkScreens';
import { langName } from '../lib/examView';
import { ReviewQuestion } from './ExamQuestion';
import { minutesLeft, nameOk, reviewFailureKind, reviewMistakes, type Lang, type ReviewItem } from './examLogic';
import { examErrorText, examTexts } from './i18n';
import './exam.css';

// Страница ученика /tg/exam?c=КОД[&review=1]: билет внутри Telegram. Отдельный экран, к мини-приложению преподавателя отношения не имеет.

type Screen =
  | { kind: 'loading' }
  | { kind: 'message'; title: string; text?: string; lang?: Lang; retry?: boolean; onRetry?: () => void; back?: Screen }
  | { kind: 'view'; view: OpenResponse }
  | { kind: 'result'; score: number; max: number; review: boolean; lang: Lang; title: string; note?: string; awayClosed?: boolean; canReturn?: boolean }
  // Домашка сдана, итоги ещё не выданы: «Работа принята», без балла
  | { kind: 'accepted'; lang: Lang; awayClosed?: boolean; canReturn?: boolean }
  | { kind: 'review'; lang: Lang; title: string; items: ReviewItem[]; back?: Screen };

const params = new URLSearchParams(window.location.search);
const CODE = (params.get('c') ?? '').trim().toUpperCase();
const WANT_REVIEW = params.get('review') === '1';

function Message({ title, text, lang, onRetry, onBack }: { title: string; text?: string; lang?: Lang; onRetry?: () => void; onBack?: () => void }) {
  const t = examTexts(lang);
  return (
    <div className="exam-app exam-center">
      <div className="big">{title}</div>
      {text && <div className="hint">{text}</div>}
      {onRetry && <button type="button" className="exam-btn" onClick={onRetry}>{t.retry}</button>}
      {onBack && <button type="button" className="exam-btn ghost" onClick={onBack}>{t.backToResult}</button>}
    </div>
  );
}

function NameForm({ view, onStart }: { view: OpenResponse; onStart: (name: string, lang: Lang) => Promise<void> }) {
  const [name, setName] = useState('');
  const [lang, setLang] = useState<Lang>('ru');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Страница переходит на выбранный язык сразу: дальше весь интерфейс и предупреждения — на нём
  const t = examTexts(lang);
  const submit = async () => {
    if (!nameOk(name) || busy) return;
    setBusy(true); setErr('');
    try { await onStart(name.replace(/\s+/g, ' ').trim(), lang); } catch (e) { setErr(examErrorText(e, lang)); setBusy(false); }
  };
  return (
    <div className="exam-app">
      <h1>{view.title || t.ticket}</h1>
      <div className="hint">
        {view.subject ? `${view.subject}. ` : ''}
        {view.state === 'new' && view.session === 'running' && view.remainingMs != null
          ? t.hintRunning(minutesLeft(view.remainingMs))
          : t.hintWaiting}
      </div>
      <div className="exam-card">
        <label htmlFor="exam-name" style={{ fontWeight: 700 }}>{t.nameLabel}</label>
        <input
          id="exam-name" className="exam-input" style={{ marginTop: 8 }} value={name} maxLength={80} autoComplete="name"
          placeholder={t.namePlaceholder} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
        />
        <div role="radiogroup" aria-label={t.langLabel} style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          {(['ru', 'tg'] as const).map((l) => (
            <button
              key={l} type="button" role="radio" aria-checked={lang === l}
              className={lang === l ? 'exam-btn full' : 'exam-btn ghost full'} onClick={() => setLang(l)}
            >{langName(l)}</button>
          ))}
        </div>
        {err && <div style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
        <button type="button" className="exam-btn full" style={{ marginTop: 12 }} disabled={!nameOk(name) || busy} onClick={() => void submit()}>
          {busy ? t.entering : t.enter}
        </button>
      </div>
    </div>
  );
}

function ReviewScreen({ title, lang, items, onBack }: { title: string; lang: Lang; items: ReviewItem[]; onBack?: () => void }) {
  const t = examTexts(lang);
  const mistakes = reviewMistakes(items);
  let prev: string | null = null;
  return (
    <div className="exam-app">
      {onBack && <button type="button" className="exam-btn ghost" onClick={onBack}>{t.backToResult}</button>}
      <h1>{t.reviewTitle(title)}</h1>
      {mistakes.length === 0 && <div className="exam-card"><b>{t.noMistakes}</b></div>}
      {mistakes.map(({ n, item }) => {
        const node = (
          <React.Fragment key={item.tqId}>
            <ReviewQuestion snap={item.snapshot} n={n} lang={lang} prevPassageId={prev} answer={item.answer} points={item.points} max={item.max} />
            <ReportBox tqId={item.tqId} lang={lang} />
          </React.Fragment>
        );
        prev = item.snapshot?.passage?.id ?? null;
        return node;
      })}
    </div>
  );
}

/** «Сообщить об ошибке» под вопросом разбора: ученик пишет, что не так, сообщение уходит составителям вопросов */
function ReportBox({ tqId, lang }: { tqId: string; lang: Lang }) {
  const t = examTexts(lang);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [err, setErr] = useState('');
  if (state === 'sent') return <div className="hint" style={{ margin: '-6px 0 14px' }}>{t.reportSent}</div>;
  if (!open) {
    return (
      <button type="button" className="exam-btn ghost small" style={{ margin: '-6px 0 14px' }} onClick={() => setOpen(true)}>
        {t.reportButton}
      </button>
    );
  }
  const ok = text.trim().length >= 3;
  const send = async () => {
    if (!ok || state === 'busy') return;
    setState('busy'); setErr('');
    try {
      await apiReport(CODE, tqId, text.trim());
      setState('sent');
    } catch (e) {
      setErr(examErrorText(e, lang));
      setState('idle');
    }
  };
  return (
    <div className="exam-card" style={{ marginTop: -6 }}>
      <div className="hint" style={{ marginBottom: 8 }}>{t.reportPrompt}</div>
      <textarea
        className="exam-input"
        rows={3}
        maxLength={1000}
        value={text}
        placeholder={t.reportPlaceholder}
        aria-label={t.reportButton}
        onChange={(e) => setText(e.target.value)}
        style={{ resize: 'vertical', minHeight: 72, padding: '10px 14px' }}
      />
      {err && <div className="rv-line bad" role="alert">{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="button" className="exam-btn small" disabled={!ok || state === 'busy'} onClick={() => void send()}>{t.reportSend}</button>
        <button type="button" className="exam-btn ghost small" disabled={state === 'busy'} onClick={() => { setOpen(false); setErr(''); }}>{t.reportCancel}</button>
      </div>
    </div>
  );
}

/** Билет закрыт за выходы, сессия ещё идёт: ждём, не вернёт ли преподаватель ученика в билет (опрос раз в 3 с) */
function ReturnWatcher({ onView }: { onView: (v: OpenResponse) => void }) {
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  useEffect(() => {
    let alive = true;
    const t = setInterval(async () => {
      try { const v = await apiOpen(CODE); if (alive) onViewRef.current(v); } catch { /* повторим */ }
    }, EXAM_POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return null;
}

type ResultScreen = Extract<Screen, { kind: 'result' }>;
type AcceptedScreen = Extract<Screen, { kind: 'accepted' }>;
// Баллов нет (домашка, итоги не выданы) — «Работа принята»
const resultOf = (view: Extract<OpenResponse, { state: 'finished' }>): ResultScreen | AcceptedScreen => {
  const a = view.attempt;
  const awayClosed = a.awayClosed === true, canReturn = a.canReturn === true;
  if (a.pending || a.score == null || a.max == null) return { kind: 'accepted', lang: view.lang, awayClosed, canReturn };
  return { kind: 'result', score: a.score, max: a.max, review: a.review, lang: view.lang, title: view.title, awayClosed, canReturn };
};

// lang не задан — язык ещё не выбран (страница только открывается): по-русски
const errText = (e: unknown, lang?: Lang) => examErrorText(e, lang);

export default function ExamApp() {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });

  useEffect(() => {
    document.body.classList.add('exam-body');
    return () => document.body.classList.remove('exam-body');
  }, []);

  // back — экран результата: с него пришли (или к нему возвращаем, если разбор недоступен)
  const showReview = useCallback(async (lang: Lang, title: string, back: Extract<Screen, { kind: 'result' }>) => {
    try {
      const r = await apiReview(CODE);
      setScreen({ kind: 'review', lang, title, items: r.questions, back });
    } catch (e) {
      const kind = reviewFailureKind(e);
      const t = examTexts(lang);
      if (kind === 'not_ready') {
        setScreen({ ...back, review: false, note: t.reviewNotSent });
      } else if (kind === 'retry') {
        setScreen({ kind: 'message', lang, title: t.reviewLoadFailed, text: errText(e, lang), onRetry: () => { setScreen({ kind: 'loading' }); void showReview(lang, title, back); }, back });
      } else {
        setScreen({ kind: 'message', lang, title: t.reviewUnavailable, text: errText(e, lang), back });
      }
    }
  }, []);

  const langRef = useRef<Lang | undefined>(undefined); // язык последнего ответа сервера — для сообщений об отказе
  const apply = useCallback((view: OpenResponse) => {
    langRef.current = view.lang;
    if (view.state === 'finished') {
      const result = resultOf(view);
      if (WANT_REVIEW && result.kind === 'result') { void showReview(view.lang, view.title, result); return; }
      setScreen(result);
      return;
    }
    setScreen({ kind: 'view', view });
  }, [showReview]);

  // Идущий билет сервер этому устройству не отдаёт (открыт на другом или «только с телефона»): причина и «Повторить» —
  // преподаватель может разрешить вход, тогда повтор откроет билет
  const showBlocked = useCallback((e: unknown) => {
    const lang = langRef.current;
    setScreen({ kind: 'message', lang, title: examTexts(lang).blockedTitle, text: errText(e, lang), retry: true });
  }, []);

  const load = useCallback(async () => {
    setScreen({ kind: 'loading' });
    const app = await waitTelegram();
    if (!app?.initData) { setScreen({ kind: 'message', title: 'Откройте ссылку в Telegram', text: 'Билет проходят внутри Telegram: нажмите на ссылку от преподавателя в боте.' }); return; }
    app.ready(); app.expand();
    if (!CODE) { setScreen({ kind: 'message', title: 'Неверная ссылка', text: 'В ссылке нет кода билета. Попросите преподавателя прислать ссылку заново.' }); return; }
    try {
      apply(await apiOpen(CODE));
    } catch (e) {
      if (isBlockedError(e)) { showBlocked(e); return; }
      const notFound = e instanceof ExamApiError && e.status === 404;
      setScreen({ kind: 'message', title: notFound ? 'Билет не найден' : 'Не удалось открыть билет', text: errText(e), retry: e instanceof ExamApiError && e.retryable });
    }
  }, [apply, showBlocked]);

  useEffect(() => { void load(); }, [load]);

  const onFinished = useCallback(async (r: Pick<SubmitResult, 'score' | 'max' | 'pending'>, lang: Lang, title: string) => {
    // Перечитываем состояние: отправлен ли разбор и не закрыло ли билет правило о выходах
    try { const v = await apiOpen(CODE); if (v.state === 'finished') { setScreen(resultOf(v)); return; } } catch { /* не критично */ }
    // Домашка: итоги ещё не выданы — без балла
    if (r.pending || r.score == null || r.max == null) { setScreen({ kind: 'accepted', lang }); return; }
    setScreen({ kind: 'result', score: r.score, max: r.max, review: false, lang, title });
  }, []);

  // Правило о выходах закрыло билет (или преподаватель вернул ученика): показываем то, что говорит сервер
  const reload = useCallback(async () => {
    try { apply(await apiOpen(CODE)); } catch { void load(); }
  }, [apply, load]);

  switch (screen.kind) {
    case 'loading':
      return <Message title="Загрузка…" />;
    case 'message':
      return <Message title={screen.title} text={screen.text} lang={screen.lang} onRetry={screen.onRetry ?? (screen.retry ? () => void load() : undefined)} onBack={screen.back ? () => setScreen(screen.back!) : undefined} />;
    case 'result': {
      const t = examTexts(screen.lang);
      return (
        <div className="exam-app exam-center">
          {screen.awayClosed
            ? <><div style={{ fontWeight: 800, fontSize: 20, color: 'var(--bad)' }}>{t.awayClosedTitle}</div><div className="hint">{t.awayClosedText}</div></>
            : <div className="hint">{t.done}</div>}
          <div className="big">{t.score(screen.score, screen.max)}</div>
          {screen.awayClosed && screen.canReturn && (
            <>
              <div className="hint">{t.awayClosedReturn}</div>
              {/* Вернули в билет — откроется билет; сессия кончилась — подсказка о возврате исчезнет */}
              <ReturnWatcher onView={(v) => { if (v.state !== 'finished' || !v.attempt.canReturn) apply(v); }} />
            </>
          )}
          {screen.note && <div className="hint">{screen.note}</div>}
          {screen.review
            ? <button type="button" className="exam-btn" onClick={() => void showReview(screen.lang, screen.title, screen)}>{t.viewReview}</button>
            : !screen.note && <div className="hint">{t.reviewLater}</div>}
        </div>
      );
    }
    case 'accepted':
      return (
        <HomeworkAccepted lang={screen.lang} awayClosed={screen.awayClosed}>
          {screen.awayClosed && screen.canReturn && (
            <>
              <div className="hint">{examTexts(screen.lang).awayClosedReturn}</div>
              <ReturnWatcher onView={(v) => { if (v.state !== 'finished' || !v.attempt.canReturn) apply(v); }} />
            </>
          )}
        </HomeworkAccepted>
      );
    case 'review':
      return <ReviewScreen title={screen.title} lang={screen.lang} items={screen.items} onBack={screen.back ? () => setScreen(screen.back!) : undefined} />;
    case 'view': {
      const v = screen.view;
      if (v.state === 'closed' && v.over) return <HomeworkOver lang={v.lang} />;
      if (v.state === 'closed') {
        const t = examTexts(v.lang);
        return <Message title={v.late ? t.lateTitle : t.closedTitle} text={v.late ? t.lateText : t.closedText} lang={v.lang} />;
      }
      if (v.state === 'scheduled') {
        return <HomeworkScheduled view={v} onRegister={async (name, lang) => {
          try {
            apply(await apiRegister(CODE, name, lang));
          } catch (e) {
            // Срок уже начался: записываться не нужно — сервер покажет «Начать билет»
            if (e instanceof ExamApiError && e.code === 'not_scheduled') { await reload(); return; }
            throw e;
          }
        }} onReload={() => void reload()} />;
      }
      if (v.state === 'new' && v.session === 'homework') {
        return <HomeworkStart view={v} onStart={async (name, lang) => {
          try {
            apply(await apiStart(CODE, name, lang));
          } catch (e) {
            // Срок кончился или ещё не начался (часы телефона спешат или отстают): показываем то, что говорит сервер
            if (e instanceof ExamApiError && (e.code === 'homework_over' || e.code === 'not_open_yet')) { await reload(); return; }
            throw e;
          }
        }} />;
      }
      if (v.state === 'new') {
        return <NameForm view={v} onStart={async (name, lang) => {
          const next = await apiStart(CODE, name, lang);
          if (next.state === 'closed') { setScreen({ kind: 'view', view: next }); return; }
          apply(next);
        }} />;
      }
      if (v.state === 'waiting' || v.state === 'countdown') {
        return <ExamLobby code={CODE} initial={v} onLeave={apply} onBlocked={showBlocked} />;
      }
      if (v.state === 'running') {
        return (
          <ExamTicket
            code={CODE} lang={v.lang} subject={v.subject} deadline={v.attempt.deadline}
            questions={v.attempt.questions} initialAnswers={v.attempt.answers} away={v.attempt.away}
            noBack={v.attempt.noBack === true} startPos={v.attempt.pos ?? 0} studentName={v.attempt.studentName} winEpoch={v.attempt.winEpoch ?? 0}
            burned={v.attempt.burned} flagged={v.attempt.flagged === true}
            onFinished={(r) => void onFinished(r, v.lang, v.title)} onAwayClosed={() => void reload()}
          />
        );
      }
      return null;
    }
  }
}
