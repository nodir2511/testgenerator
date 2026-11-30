import { useRef, useState } from 'react';
import { matchRect, openRect, testRect, variantRect } from '../../lib/omr/rectify';
import type { Sheet } from '../../lib/omr/process';
import { DIGITS, LETTERS, WHY } from './logic';
import { Crop } from './pictures';
import type { Question } from './questions';

/** Столько вопрос не принимает нажатий после появления: второе нажатие по той же кнопке не должно ответить на следующий вопрос */
const SETTLE_MS = 350;

/**
 * Один вопрос учителю поверх замершего кадра. О чём спросить и что делать с ответом, решают questions.ts и хозяин камеры;
 * хозяин ставит key по id вопроса, поэтому поле ввода и задержка начинаются заново на каждом вопросе.
 */
export function Ask({ q, head, progress, sheet, onAnswer, onRetake, onSkip }: {
  q: Question;
  /** Чья работа: название ключа и вариант, когда он уже известен */
  head: string;
  progress: { n: number; of: number } | null;
  sheet?: Sheet;
  onAnswer: (v: string | null) => void;
  /** Выбросить снимок и снять лист заново */
  onRetake: () => void;
  /** Повтор: не сохранять */
  onSkip: () => void;
}) {
  const born = useRef(performance.now());
  const [text, setText] = useState(q.kind === 'open' ? q.text : '');
  const settled = () => performance.now() - born.current >= SETTLE_MS;
  const answer = (v: string | null) => { if (settled()) onAnswer(v); };

  return (
    <div className="ck-ask" role="group" aria-label="Вопрос по снимку">
      <div className="ck-ask-head">{head}</div>
      {q.kind === 'block' && (
        <>
          <b role="status">{q.title}</b>
          {q.lines.map((t) => <p key={t}>{t}</p>)}
          <div className="ck-ask-opts wide">
            <button className="on" onClick={onRetake}>Переснять</button>
            {q.pass && <button onClick={() => answer('pass')}>Всё равно проверить</button>}
          </div>
        </>
      )}
      {q.kind === 'variant' && (
        <>
          {sheet && <Crop sheet={sheet} rect={variantRect} label="Вариант на бланке" />}
          <b role="status">Какой вариант у этой работы?</b>
          <p>{q.note}</p>
          <div className="ck-ask-opts">
            {q.options.map((v) => <button key={v} className={v === q.read ? 'on' : ''} onClick={() => answer(v)}>{v}</button>)}
          </div>
        </>
      )}
      {q.kind === 'mark' && (
        <>
          {sheet && <Crop sheet={sheet} rect={(l) => (q.part === 'test' ? testRect(l, q.index) : matchRect(l, q.index, q.row))} label={`Задание ${q.label} на бланке`} />}
          <b role="status">Задание {q.label}: что отмечено?</b>
          <p>{WHY.unsure}</p>
          {/* Все кружки строки в порядке бланка: по вырезке видно, который из них отмечен. Выделен тот, что прочитала камера */}
          <div className="ck-ask-opts row">
            {(q.part === 'test' ? LETTERS : DIGITS).map((v) => <button key={v} className={v === q.read ? 'on' : ''} aria-label={`${v}${v === q.read ? ', прочитано с бланка' : ''}`} onClick={() => answer(v)}>{v}</button>)}
            <button className="word" onClick={() => answer(null)}>Пусто</button>
          </div>
        </>
      )}
      {q.kind === 'open' && (
        <>
          {sheet && <Crop sheet={sheet} rect={(l) => openRect(l, q.index)} label={`Ответ ${q.label} на бланке`} />}
          <b role="status">Задание {q.label}: какое число в клетках?</b>
          <form className="ck-ask-opts" onSubmit={(e) => { e.preventDefault(); answer(text); }}>
            <input inputMode="numeric" maxLength={q.max} value={text} placeholder="—" aria-label={`Открытый вопрос ${q.label}, прочитано с бланка, проверьте`} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, q.max))} />
            <button type="submit" className="on word">Верно</button>
          </form>
        </>
      )}
      {q.kind === 'twin' && (
        <>
          <b role="status">{q.text}</b>
          <div className="ck-ask-opts wide">
            <button onClick={() => answer('save')}>Сохранить</button>
            <button className="on" onClick={onSkip}>Не сохранять</button>
          </div>
        </>
      )}
      {q.kind !== 'block' && q.kind !== 'twin' && (
        <div className="ck-ask-foot">
          <span>{progress ? `вопрос ${progress.n} из ${progress.of}` : ''}</span>
          <button onClick={onRetake}>Переснять</button>
        </div>
      )}
    </div>
  );
}
