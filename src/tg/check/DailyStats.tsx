import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { count } from './logic';
import type { Api } from './Results';

// Разбор съёмки ежедневного теста по вопросам: где ошибались чаще всего и что отвечали.
// Строки приходят с сервера уже по порядку: худшие первыми, вопросы без ключа в конце.

/** Строка ответа daily_stats — копия DailyStatRow из supabase/functions/_shared/dailyTests.ts
 * (тот файл импортирует соседей с расширением .ts, и tsc сайта его не собирает) */
export interface DailyStatRow {
  position: number; variants: number[]; questionId: string | null; snapshot: any;
  answered: number; wrong: number; topWrong: string | null; noKey: boolean;
}
export type Lang = 'ru' | 'tg';
interface Stats { testId?: string; title?: string; count: number; rows: DailyStatRow[] }

const LETTERS = 'ABCDE';
export const plain = (s: unknown) => String(s ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-zA-Z][^>]*>/g, '').replace(/\s+/g, ' ').trim();
const byOrder = (a: any, b: any) => (a.order_index || 0) - (b.order_index || 0);
/** Текст поля на выбранном языке; нет перевода — общий текст */
export const textOf = (o: any, field: 'content' | 'text', lang: Lang) => plain(o?.[`${field}_${lang}`] || o?.[field] || (lang === 'tg' ? o?.[`${field}_ru`] : ''));

export function Details({ snap, lang }: { snap: any; lang: Lang }) {
  if (!snap || snap.empty) return <p className="ck-sub">На этом месте в тесте нет вопроса.</p>;
  const img = (url: unknown) => (typeof url === 'string' && url ? <img className="ck-stat-img" src={url} alt="" loading="lazy" /> : null);
  return (
    <div className="ck-stat-body">
      <p>{textOf(snap, 'content', lang) || '(без текста)'}</p>
      {img(snap.image_url)}
      {snap.type === 'test' && (
        <ol className="ck-stat-opts">
          {[...(snap.options ?? [])].sort(byOrder).map((o: any, i: number) => (
            <li key={o.id ?? i} className={o.is_correct ? 'ok' : ''}>
              <b>{LETTERS[i]}</b><span>{textOf(o, 'text', lang)}{img(o.image_url)}</span>{o.is_correct && <em>верный</em>}
            </li>
          ))}
        </ol>
      )}
      {snap.type === 'matching' && (() => {
        const items = snap.matching_items ?? [];
        const left = items.filter((x: any) => x.side === 'left').sort(byOrder);
        const right = items.filter((x: any) => x.side === 'right').sort(byOrder);
        const num = (id: unknown) => { const i = right.findIndex((r: any) => r.id === id); return i >= 0 ? String(i + 1) : '—'; };
        return (
          <>
            <ol className="ck-stat-opts">
              {left.map((l: any, i: number) => <li key={l.id ?? i}><b>{LETTERS[i]}</b><span>{textOf(l, 'text', lang)}{img(l.image_url)}</span></li>)}
            </ol>
            <ol className="ck-stat-opts">
              {right.map((r: any, i: number) => <li key={r.id ?? i}><b>{i + 1}</b><span>{textOf(r, 'text', lang)}{img(r.image_url)}</span></li>)}
            </ol>
            <p className="ck-stat-key">Верно: {left.map((l: any, i: number) => `${LETTERS[i]}–${num(l.correct_match_id)}`).join(', ')}</p>
          </>
        );
      })()}
      {snap.type === 'open' && <p className="ck-stat-key">Верный ответ: {snap.correct_numeric_answer ?? '—'}</p>}
    </div>
  );
}

export function DailyStats({ api, sessionId, onError }: { api: Api; sessionId: string; onError: (e: unknown) => void }) {
  const [data, setData] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [lang, setLang] = useState<Lang>('ru');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    api<Stats>('daily_stats', { sessionId }).then((r) => { if (!off) setData(r); }).catch((e) => { if (!off) { setFailed(true); onError(e); } });
    return () => { off = true; };
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = <h1>Разбор по вопросам</h1>;
  if (!data) return <>{head}{!failed && <div className="ck-loading" aria-label="Загрузка"><i /><i /><i /></div>}</>;
  if (!data.count) return <>{head}<p className="ck-p">В этой проверке пока нет сохранённых работ.</p></>;

  return (
    <>
      {head}
      <p className="ck-p">{[data.title, count(data.count, 'работа', 'работы', 'работ')].filter(Boolean).join(' · ')}. Сверху — вопросы, где ошибались чаще.</p>
      <div className="tg-seg" role="radiogroup" aria-label="Язык вопросов" style={{ marginBottom: 12 }}>
        {([['ru', 'RU'], ['tg', 'TJ']] as Array<[Lang, string]>).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={lang === v} className={lang === v ? 'on' : ''} onClick={() => setLang(v)}>{l}</button>)}
      </div>
      <div className="ck-list">
        {data.rows.map((r) => {
          const id = r.questionId ?? `${r.variants.join(',')}:${r.position}`;
          const shown = open === id;
          const rate = r.answered ? r.wrong / r.answered : 0;
          const text = r.snapshot?.empty ? '(пустое место)' : textOf(r.snapshot, 'content', lang) || '(без текста)';
          const sub = r.noKey ? 'нет ключа'
            : !r.answered ? 'никто не ответил'
              : [`ошиблись ${r.wrong} из ${r.answered}`, r.topWrong ? `чаще отвечали «${r.topWrong}»` : ''].filter(Boolean).join(' · ');
          return (
            <div key={id} className="ck-stat">
              <button className="ck-item" aria-expanded={shown} onClick={() => setOpen(shown ? null : id)}>
                <span className="tg-grow"><span className="ck-stat-text">№{r.position} · {text}</span><span className={`ck-sub ${!r.noKey && r.wrong ? (rate >= 0.5 ? 'ck-low' : 'ck-mid') : ''}`}>{sub}</span></span>
                {shown ? <ChevronDown size={18} className="tg-chev" aria-hidden="true" /> : <ChevronRight size={18} className="tg-chev" aria-hidden="true" />}
              </button>
              {shown && <Details snap={r.snapshot} lang={lang} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
