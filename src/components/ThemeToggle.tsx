import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePref } from '../hooks/useTheme';
import { cn } from '../lib/cn';

const OPTIONS: Array<{ id: ThemePref; label: string; icon: typeof Sun }> = [
  { id: 'light', label: 'Светлая', icon: Sun },
  { id: 'dark', label: 'Тёмная', icon: Moon },
  { id: 'system', label: 'Как в системе', icon: Monitor },
];

/** Три кнопки выбора темы на странице «Профиль»: светлая, тёмная или как в системе */
export function ThemeSegmented() {
  const { pref, setPref } = useTheme();
  return (
    <div role="radiogroup" aria-label="Тема оформления" className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-2xl">
      {OPTIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={pref === id}
          onClick={() => setPref(id)}
          className={cn(
            'min-h-[44px] rounded-xl text-sm font-semibold flex flex-col items-center justify-center gap-0.5 transition',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            pref === id ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600',
          )}
        >
          <Icon className="w-4 h-4" aria-hidden />
          <span className="text-xs">{label}</span>
        </button>
      ))}
    </div>
  );
}
