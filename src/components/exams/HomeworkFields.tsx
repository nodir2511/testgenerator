import React from 'react';
import { AWAY_LIMIT_COUNT, AWAY_LIMIT_MS, EXAM_MAX_MINUTES, EXAM_MIN_MINUTES } from '../../../supabase/functions/_shared/exam';
import {
  AWAY_STRICT_HINT, HOMEWORK_AHEAD_DAYS, HOMEWORK_DEFAULT_HOURS, HOMEWORK_MAX_HOURS, NO_BACK_HINT, NO_BACK_LABEL, PHONE_ONLY_HINT, PHONE_ONLY_LABEL,
  awayStrictLabel, fromLocalInput, toLocalInput,
} from '../../lib/examView';
import { inputClass } from '../ui';

/** Поля «Домашки» в окне запуска. Начало и конец — значения поля datetime-local (местное время браузера) */
export interface HomeworkValues {
  opensAt: string;
  startsUntil: string;
  minutes: number;
  awayStrict: boolean;
  noBack: boolean;
  phoneOnly: boolean;
}

export const HOMEWORK_DEFAULT_MINUTES = 30;
export const MINUTE_OPTIONS = Array.from({ length: (EXAM_MAX_MINUTES - EXAM_MIN_MINUTES) / 5 + 1 }, (_, i) => EXAM_MIN_MINUTES + i * 5);

/** По умолчанию: начало — сейчас, конец — через 3 часа, 30 минут на билет, «Закрывать за выходы» включено */
export function defaultHomework(now: number): HomeworkValues {
  return {
    opensAt: toLocalInput(now),
    startsUntil: toLocalInput(now + HOMEWORK_DEFAULT_HOURS * 3_600_000),
    minutes: HOMEWORK_DEFAULT_MINUTES,
    awayStrict: true,
    noBack: false,
    phoneOnly: false,
  };
}

const checkbox = 'w-4 h-4 shrink-0 accent-indigo-600';
const rowLabel = 'flex items-center gap-2 text-sm text-slate-700 min-h-[40px]';

export const HomeworkFields: React.FC<{ value: HomeworkValues; onChange: (v: HomeworkValues) => void; error: string | null }> = ({ value: v, onChange, error }) => {
  const set = (patch: Partial<HomeworkValues>) => onChange({ ...v, ...patch });

  // Сдвиг начала двигает и конец: длина срока сохраняется, и конец не оказывается раньше начала
  const onOpens = (next: string) => {
    const was = fromLocalInput(v.opensAt), now = fromLocalInput(next), end = fromLocalInput(v.startsUntil);
    if (was && now && end) set({ opensAt: next, startsUntil: toLocalInput(now.getTime() + (end.getTime() - was.getTime())) });
    else set({ opensAt: next });
  };

  const nowMs = Date.now();
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm text-slate-700">
          <span className="block mb-1 font-medium">Начало срока</span>
          <input
            type="datetime-local"
            className={`${inputClass} min-h-[44px]`}
            value={v.opensAt}
            min={toLocalInput(nowMs)}
            max={toLocalInput(nowMs + HOMEWORK_AHEAD_DAYS * 24 * 3_600_000)}
            onChange={(e) => onOpens(e.target.value)}
          />
        </label>
        <label className="block text-sm text-slate-700">
          <span className="block mb-1 font-medium">Конец срока</span>
          <input
            type="datetime-local"
            className={`${inputClass} min-h-[44px]`}
            value={v.startsUntil}
            min={v.opensAt || undefined}
            onChange={(e) => set({ startsUntil: e.target.value })}
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Начать билет можно в этот срок (не длиннее {HOMEWORK_MAX_HOURS} часов, начало — не позже чем через {HOMEWORK_AHEAD_DAYS} дней). Начавший в последнюю минуту всё равно получит всё время на билет.
      </p>
      {error && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <span className="shrink-0">Время на билет</span>
        <select className={`${inputClass} min-h-[40px] py-1.5 sm:w-32`} value={v.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
          {MINUTE_OPTIONS.map((m) => <option key={m} value={m}>{m} мин</option>)}
        </select>
      </label>
      <div className="space-y-0.5">
        <label className={rowLabel} title={AWAY_STRICT_HINT}>
          <input type="checkbox" className={checkbox} checked={v.awayStrict} onChange={(e) => set({ awayStrict: e.target.checked })} />
          {awayStrictLabel(AWAY_LIMIT_COUNT, AWAY_LIMIT_MS)}
        </label>
        <label className={rowLabel} title={NO_BACK_HINT}>
          <input type="checkbox" className={checkbox} checked={v.noBack} onChange={(e) => set({ noBack: e.target.checked })} />
          {NO_BACK_LABEL}
        </label>
        <label className={rowLabel} title={PHONE_ONLY_HINT}>
          <input type="checkbox" className={checkbox} checked={v.phoneOnly} onChange={(e) => set({ phoneOnly: e.target.checked })} />
          {PHONE_ONLY_LABEL}
        </label>
      </div>
    </div>
  );
};
