import React, { useEffect, useRef, useState } from 'react';
import { getServerOffset, type OpenResponse } from './api';
import { langName } from '../lib/examView';
import { nameOk, type Lang } from './examLogic';
import { examErrorText, examTexts, examWhen } from './i18n';

// Экраны домашки на странице ученика /tg/exam: запись до начала срока, «Начать билет», «Работа принята», «Срок закончился».
// Сам билет — общий ExamTicket (таймер — свой deadline у каждого ученика). Режим «В классе» эти экраны не использует.

export type ScheduledView = Extract<OpenResponse, { state: 'scheduled' }>;
export type HomeworkNewView = Extract<OpenResponse, { state: 'new'; session: 'homework' }>;

const MAX_TIMER_MS = 2 ** 31 - 1; // больше setTimeout не ждёт

/** Сейчас по часам сервера (если он уже ответил), иначе по часам телефона */
const serverNow = () => Date.now() + (getServerOffset() ?? 0);

/** Фамилия, имя и язык с кнопкой: «Записаться» до срока, «Начать билет» в сроке. Имя и язык подставлены из записи. */
function HomeworkForm({ view, hint, note, button, busyText, onSubmit }: {
  view: ScheduledView | HomeworkNewView;
  hint: (lang: Lang) => string;
  note: (lang: Lang) => string;
  button: (lang: Lang) => string;
  busyText: (lang: Lang) => string;
  onSubmit: (name: string, lang: Lang) => Promise<void>;
}) {
  const [name, setName] = useState(view.studentName ?? '');
  const [lang, setLang] = useState<Lang>(view.lang === 'tg' ? 'tg' : 'ru');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Страница переходит на выбранный язык сразу: дальше весь интерфейс — на нём
  const t = examTexts(lang);
  const submit = async () => {
    if (!nameOk(name) || busy) return;
    setBusy(true); setErr('');
    try { await onSubmit(name.replace(/\s+/g, ' ').trim(), lang); } catch (e) { setErr(examErrorText(e, lang)); setBusy(false); }
  };
  const hintText = hint(lang);
  return (
    <div className="exam-app">
      <h1>{view.title || t.hwTitle}</h1>
      <div className="hint">{view.subject ? `${view.subject}. ` : ''}{t.hwTitle}</div>
      {hintText && <div className="exam-card" style={{ fontWeight: 600 }}>{hintText}</div>}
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
        <div className="hint" style={{ marginTop: 12 }}>{note(lang)}</div>
        {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
        <button type="button" className="exam-btn full" style={{ marginTop: 12 }} disabled={!nameOk(name) || busy} onClick={() => void submit()}>
          {busy ? busyText(lang) : button(lang)}
        </button>
      </div>
    </div>
  );
}

/** «Домашка откроется 12 декабря в 15:00. Сдать можно до 18:00, на билет 30 минут» — по часам телефона */
const opensText = (view: ScheduledView | HomeworkNewView, lang: Lang): string => {
  const hw = view.homework;
  if (!hw) return '';
  return examTexts(lang).hwOpens(examWhen(hw.opensAt, lang), examWhen(hw.startsUntil, lang, hw.opensAt), hw.minutes);
};

/**
 * До начала срока: не записан — форма «Записаться»; записан — «Вы записаны». Страница открыта в момент начала срока —
 * сама перечитывает состояние (onReload), и ученик видит «Начать билет».
 */
export function HomeworkScheduled({ view, onRegister, onReload }: {
  view: ScheduledView;
  onRegister: (name: string, lang: Lang) => Promise<void>;
  onReload: () => void;
}) {
  const onReloadRef = useRef(onReload);
  onReloadRef.current = onReload;
  const opensAt = view.homework?.opensAt;
  useEffect(() => {
    if (!opensAt) return;
    const left = Date.parse(opensAt) - serverNow();
    if (Number.isNaN(left) || left > MAX_TIMER_MS) return;
    // Разброс до 3 с: класс, открывший страницу заранее, не приходит на сервер в одну и ту же миллисекунду
    const wait = (left > 0 ? left + 500 : 5000) + Math.random() * 3000;
    const timer = setTimeout(() => onReloadRef.current(), wait);
    return () => clearTimeout(timer);
  }, [opensAt, view]);

  if (view.registered) {
    const t = examTexts(view.lang);
    return (
      <div className="exam-app exam-center">
        <div style={{ fontWeight: 800, fontSize: 24 }}>{t.hwRegisteredTitle}</div>
        {view.studentName && <div style={{ fontWeight: 600 }}>{view.studentName}</div>}
        <div className="hint">{[view.title || view.subject, opensText(view, view.lang)].filter(Boolean).join('. ')}</div>
        <div className="hint">{t.hwRegisteredText}</div>
      </div>
    );
  }
  return (
    <HomeworkForm
      view={view}
      hint={(l) => opensText(view, l)}
      note={(l) => examTexts(l).hwRegisterHint}
      button={(l) => examTexts(l).hwRegister}
      busyText={(l) => examTexts(l).hwRegistering}
      onSubmit={onRegister}
    />
  );
}

/** Срок идёт, билет не начат: «На билет 30 минут. Начать можно до 18:00» и «Начать билет» */
export function HomeworkStart({ view, onStart }: { view: HomeworkNewView; onStart: (name: string, lang: Lang) => Promise<void> }) {
  const hint = (l: Lang): string => {
    const hw = view.homework;
    const minutes = hw?.minutes ?? view.minutes;
    if (!hw || minutes == null) return '';
    return examTexts(l).hwStartHint(minutes, examWhen(hw.startsUntil, l, serverNow()));
  };
  return (
    <HomeworkForm
      view={view}
      hint={hint}
      note={(l) => examTexts(l).hwStartNote}
      button={(l) => examTexts(l).hwStart}
      busyText={(l) => examTexts(l).hwStarting}
      onSubmit={onStart}
    />
  );
}

/**
 * Сдал, время вышло или билет закрыло правило о выходах, а итоги домашки ещё не выданы: без балла.
 * children — подсказка о возврате в билет и наблюдатель (когда преподаватель может вернуть).
 */
export function HomeworkAccepted({ lang, awayClosed, children }: { lang: Lang; awayClosed?: boolean; children?: React.ReactNode }) {
  const t = examTexts(lang);
  return (
    <div className="exam-app exam-center">
      {awayClosed
        ? <><div style={{ fontWeight: 800, fontSize: 20, color: 'var(--bad)' }}>{t.awayClosedTitle}</div><div className="hint">{t.awayClosedText}</div></>
        : <div style={{ fontWeight: 800, fontSize: 24 }}>{t.hwAcceptedTitle}</div>}
      <div className="hint">{t.hwAcceptedText}</div>
      {children}
    </div>
  );
}

/** Срок домашки кончился, а билет так и не начат */
export function HomeworkOver({ lang }: { lang: Lang }) {
  const t = examTexts(lang);
  return (
    <div className="exam-app exam-center">
      <div style={{ fontWeight: 800, fontSize: 24 }}>{t.hwOverTitle}</div>
      <div className="hint">{t.hwOverText}</div>
    </div>
  );
}
