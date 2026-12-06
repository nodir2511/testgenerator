import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Rocket, Send, Sparkles, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { Card } from './ui';

// «Первые шаги»: три шага, которые открывают главное на сайте. Карточка над генератором,
// пока шаги не пройдены и пока пользователь её не скрыл. Отметки ставятся сами — по данным пользователя.

export const FIRST_STEPS_KEY = 'first_steps';
/** Открыть окно привязки Telegram (его слушает TelegramLink в шапке) */
export const OPEN_TELEGRAM_EVENT = 'app:open-telegram-link';

const hiddenKey = (uid: string) => `examiner_first_steps_hidden:${uid}`;
const readHidden = (uid: string) => { try { return localStorage.getItem(hiddenKey(uid)) === '1'; } catch { return false; } };

export interface FirstStepsState { telegram: boolean; batch: boolean; exam: boolean }

/** null — не удалось узнать (карточку тогда не показываем, окно ошибки не нужно) */
async function fetchState(uid: string): Promise<FirstStepsState | null> {
  const has = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count, error } = await q;
    if (error) throw error;
    return (count ?? 0) > 0;
  };
  try {
    const [telegram, batch, exam] = await Promise.all([
      has(supabase.from('telegram_links').select('user_id', { count: 'exact', head: true }).eq('user_id', uid)),
      has(supabase.from('ticket_batches').select('id', { count: 'exact', head: true }).eq('created_by', uid).limit(1)),
      has(supabase.from('exam_links').select('code', { count: 'exact', head: true }).eq('created_by', uid).limit(1)),
    ]);
    return { telegram, batch, exam };
  } catch (e) {
    console.warn('Первые шаги: не удалось проверить', e);
    return null;
  }
}

/** Сколько шагов пройдено (для подписи) */
export const doneCount = (s: FirstStepsState) => Number(s.telegram) + Number(s.batch) + Number(s.exam);

export function FirstSteps({ onGoExams }: { onGoExams: () => void }) {
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const [dismissed, setDismissed] = useState(false);
  const hidden = dismissed || !uid || readHidden(uid);
  const state = useQuery({
    queryKey: [FIRST_STEPS_KEY, uid],
    queryFn: () => fetchState(uid),
    enabled: !!uid && !hidden,
    // перечитывается при каждом заходе в генератор: шаги могли пройти в боте или в другом разделе
    staleTime: 0,
  });
  const allDone = !!state.data && doneCount(state.data) === 3;
  // Все шаги пройдены — карточка больше не нужна, и запросы тоже
  useEffect(() => {
    if (allDone) { try { localStorage.setItem(hiddenKey(uid), '1'); } catch { /* не страшно */ } }
  }, [allDone, uid]);

  if (!uid || hidden || !state.data || allDone) return null;
  const s = state.data;

  const hide = () => {
    try { localStorage.setItem(hiddenKey(uid), '1'); } catch { /* не сохранилось — скроется только до перезагрузки */ }
    setDismissed(true);
  };

  const steps = [
    {
      done: s.telegram, icon: Send, title: 'Привяжите Telegram',
      text: 'Бот пришлёт файлы билетов, проверит бланки по фото и сообщит об обновлениях.',
      action: 'Привязать', onClick: () => window.dispatchEvent(new Event(OPEN_TELEGRAM_EVENT)),
    },
    {
      done: s.batch, icon: Sparkles, title: 'Создайте первый набор билетов',
      text: 'Выберите предмет и темы ниже и нажмите «Сгенерировать».',
      action: null, onClick: null,
    },
    {
      done: s.exam, icon: Rocket, title: 'Проведите тест классу',
      text: 'Ученики решат билет в Telegram по ссылке, а вы увидите таблицу результатов.',
      action: 'Открыть', onClick: onGoExams,
    },
  ];

  return (
    <Card className="mb-5 p-4 sm:p-5 border-indigo-200 bg-indigo-50/60" aria-labelledby="first-steps-title">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="first-steps-title" className="font-bold text-slate-900">Первые шаги</h2>
          <p className="text-sm text-slate-700">Пройдено {doneCount(s)} из 3</p>
        </div>
        <button
          type="button"
          onClick={hide}
          className="w-10 h-10 -mr-2 -mt-1.5 shrink-0 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-white flex items-center justify-center"
          aria-label="Скрыть первые шаги"
          title="Скрыть"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 md:grid-cols-3">
        {steps.map((st, i) => {
          const Icon = st.icon;
          return (
            <li key={st.title} className={`rounded-xl border p-3 flex gap-3 ${st.done ? 'border-emerald-200 bg-white/70' : 'border-slate-200 bg-white'}`}>
              <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-bold ${st.done ? 'bg-emerald-600 text-white' : 'bg-indigo-100 text-indigo-700'}`} aria-hidden>
                {st.done ? <Check className="w-4 h-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className={`text-sm font-semibold flex items-center gap-1.5 ${st.done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                  <Icon className="w-4 h-4 shrink-0" aria-hidden />{st.title}
                  {st.done && <span className="sr-only">(готово)</span>}
                </div>
                {!st.done && <p className="mt-0.5 text-sm text-slate-700 leading-snug">{st.text}</p>}
                {!st.done && st.action && st.onClick && (
                  <button type="button" onClick={st.onClick} className="mt-2 min-h-[36px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                    {st.action}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
