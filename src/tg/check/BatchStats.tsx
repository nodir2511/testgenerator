import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { count } from './logic';
import type { Api } from './Results';
import { Details, textOf, type DailyStatRow, type Lang } from './DailyStats';

// Разбор набора билетов по месту в билете: у учеников разные варианты, зато место (а с ним тема) у всех одно.
// Сверху места, где ошибались чаще; внутри места — вопросы с ошибками и самый частый неверный ответ.

/** Строка ответа batch_stats — копия BatchStatRow из supabase/functions/_shared/dailyTests.ts */
interface BatchStatRow { position: number; topic: string | null; answered: number; wrong: number; noKey: boolean; questions: DailyStatRow[] }
interface Stats { title?: string; count: number; rows: BatchStatRow[]; days?: Array<{ day: string; count: number }> }

const dayLabel = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

export function BatchStats({ api, batchId, onError }: { api: Api; batchId: string; onError: (e: unknown) => void }) {
  const [data, setData] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [lang, setLang] = useState<Lang>('ru');
  const [open, setOpen] = useState<number | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [day, setDay] = useState<string>(''); // '' — все дни
  const [days, setDays] = useState<NonNullable<Stats['days']>>([]);
  useEffect(() => {
    let off = false;
    api<Stats>('batch_stats', { batchId, day: day || undefined, tzOffset: new Date().getTimezoneOffset() })
      .then((r) => { if (!off) { setData(r); setOpen(null); setShown(null); if (!day && r.days) setDays(r.days); } })
      .catch((e) => { if (!off) { setFailed(true); onError(e); } });
    return () => { off = true; };
  }, [batchId, day]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = <h1>Разбор набора</h1>;
  if (!data) return <>{head}{!failed && <div className="ck-loading" aria-label="Загрузка"><i /><i /><i /></div>}</>;
  if (!data.count) return <>{head}<p className="ck-p">По этому набору пока нет сохранённых работ.</p></>;

  return (
    <>
      {head}
      <p className="ck-p">{[data.title, count(data.count, 'работа', 'работы', 'работ')].filter(Boolean).join(' · ')}. Сверху — места в билете, где ошибались чаще. У всех учеников место в билете из одной темы.</p>
      {days.length > 1 && (
        <label className="ck-p" style={{ display: 'block', marginBottom: 12 }}>
          Если набор давали разным классам, выберите день съёмки
          <select value={day} onChange={(e) => setDay(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 10, border: 0, background: 'var(--bg2)', color: 'var(--fg)', font: 'inherit' }}>
            <option value="">Все дни ({days.reduce((n, d) => n + d.count, 0)})</option>
            {days.map((d) => <option key={d.day} value={d.day}>{dayLabel(d.day)} — {count(d.count, 'работа', 'работы', 'работ')}</option>)}
          </select>
        </label>
      )}
      <div className="tg-seg" role="radiogroup" aria-label="Язык вопросов" style={{ marginBottom: 12 }}>
        {([['ru', 'RU'], ['tg', 'TJ']] as Array<[Lang, string]>).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={lang === v} className={lang === v ? 'on' : ''} onClick={() => setLang(v)}>{l}</button>)}
      </div>
      <div className="ck-list">
        {data.rows.map((r) => {
          const isOpen = open === r.position;
          const rate = r.answered ? r.wrong / r.answered : 0;
          const sub = r.noKey ? 'нет ключа'
            : !r.answered ? 'никто не ответил'
              : `ошиблись ${r.wrong} из ${r.answered} (${Math.round(rate * 100)}%)`;
          return (
            <div key={r.position} className="ck-stat">
              <button className="ck-item" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.position)}>
                <span className="tg-grow"><span className="ck-stat-text">№{r.position}{r.topic ? ` · ${r.topic}` : ''}</span><span className={`ck-sub ${!r.noKey && r.wrong ? (rate >= 0.5 ? 'ck-low' : 'ck-mid') : ''}`}>{sub}</span></span>
                {isOpen ? <ChevronDown size={18} className="tg-chev" aria-hidden="true" /> : <ChevronRight size={18} className="tg-chev" aria-hidden="true" />}
              </button>
              {isOpen && (r.questions.length ? r.questions.map((q) => {
                const id = q.questionId ?? `${q.variants.join(',')}:${q.position}`;
                const on = shown === id;
                const text = textOf(q.snapshot, 'content', lang) || '(без текста)';
                return (
                  <div key={id} className="ck-stat">
                    <button className="ck-item" aria-expanded={on} onClick={() => setShown(on ? null : id)}>
                      <span className="tg-grow"><span className="ck-stat-text">{text}</span><span className="ck-sub ck-mid">{[`ошиблись ${q.wrong} из ${q.answered}`, q.topWrong ? `чаще отвечали «${q.topWrong}»` : '', `билет ${q.variants.join(', ')}`].filter(Boolean).join(' · ')}</span></span>
                      {on ? <ChevronDown size={18} className="tg-chev" aria-hidden="true" /> : <ChevronRight size={18} className="tg-chev" aria-hidden="true" />}
                    </button>
                    {on && <Details snap={q.snapshot} lang={lang} />}
                  </div>
                );
              }) : <p className="ck-sub" style={{ padding: '0 16px 12px' }}>Ошибок на этом месте не было.</p>)}
            </div>
          );
        })}
      </div>
    </>
  );
}
