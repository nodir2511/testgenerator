import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Circle, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/cn';
import { useDialog } from '../hooks/useDialog';
import { passwordChecks } from '../lib/passwordRules';
import { changeOwnPassword, ownPasswordIssue, OwnPasswordError, type OwnPasswordAuth, type OwnPasswordField } from '../lib/ownPassword';
import { Button, Field, inputClass } from './ui';

interface Props {
  open: boolean;
  /** Почта аккаунта: по ней проверяется текущий пароль */
  email: string;
  onClose: () => void;
  /** Идёт сохранение: в это время окно не закрывается, в том числе кнопкой «Назад» */
  onBusy?: (busy: boolean) => void;
  /** Вход Supabase; в предпросмотре подставляется свой */
  auth?: OwnPasswordAuth;
}

/**
 * Окно «Сменить пароль» — свой пароль меняет сам пользователь (любая роль).
 * На телефоне оно во весь экран и прижато к верху: поля не уходят под клавиатуру. На компьютере — по центру.
 * Поля живут только пока окно открыто: после закрытия введённые пароли нигде не остаются.
 */
export const OwnPasswordDialog: React.FC<Props> = ({ open, ...rest }) =>
  open ? createPortal(<Panel {...rest} />, document.body) : null;

interface PasswordInputProps {
  ref?: React.Ref<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  shown: boolean;
  /** Кнопка «показать пароль»; без неё поле просто следует за shown */
  onToggle?: () => void;
  readOnly?: boolean;
  invalid?: boolean;
}

function PasswordInput({ ref, value, onChange, autoComplete, shown, onToggle, readOnly, invalid }: PasswordInputProps) {
  return (
    <span className="relative block">
      <input
        ref={ref}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        readOnly={readOnly}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputClass, 'min-h-[48px] sm:text-base', onToggle && 'pr-12')}
      />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={shown ? 'Скрыть пароль' : 'Показать пароль'}
          aria-pressed={shown}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
        >
          {shown ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      )}
    </span>
  );
}

const Panel: React.FC<Omit<Props, 'open'>> = ({ email, onClose, onBusy, auth = supabase.auth }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<{ field: OwnPasswordField; message: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const currentInput = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const close = () => { if (!saving) onClose(); };
  useDialog(panel, close);
  // Курсор — сразу в первое поле. Именно после useDialog: тот запоминает, куда вернуть фокус при закрытии,
  // и сам ставит его на первую кнопку окна (крестик)
  useEffect(() => { currentInput.current?.focus({ preventScroll: true }); }, []);

  const sameAsCurrent = next.length > 0 && next === current;
  const mismatch = repeat.length > 0 && repeat !== next;
  const canSave = !saving && !ownPasswordIssue(current, next, repeat);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setError(null);
    setSaving(true);
    onBusy?.(true);
    try {
      await changeOwnPassword(auth, { email, current, next, repeat });
      setDone(true);
    } catch (err) {
      const known = err instanceof OwnPasswordError ? err : new OwnPasswordError('form', 'Не удалось сменить пароль. Попробуйте ещё раз.');
      setError({ field: known.field, message: known.message });
      // Неверный текущий пароль — сразу в это поле, чтобы ввести заново
      if (known.field === 'current') {
        currentInput.current?.focus();
        currentInput.current?.select();
      }
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-center sm:items-center sm:bg-black/50 sm:p-4" onClick={close}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full overflow-y-auto px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:max-w-md sm:max-h-[90vh] sm:rounded-2xl sm:shadow-xl sm:px-6 sm:pt-5 sm:pb-6"
      >
        <div className="flex items-center justify-between gap-3 min-h-[44px]">
          <h2 id={titleId} className="font-bold text-lg text-slate-900 flex items-center">
            <KeyRound className="w-5 h-5 mr-2 text-indigo-600 shrink-0" />
            {done ? 'Пароль изменён' : 'Сменить пароль'}
          </h2>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            aria-label="Закрыть"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="mt-3 space-y-4">
            <div className="flex items-start gap-3 rounded-xl bg-emerald-50 text-emerald-800 px-3 py-3 text-sm">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <p>Теперь входите с новым паролем.</p>
            </div>
            <Button variant="primary" size="lg" className="w-full" autoFocus onClick={onClose}>Готово</Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-2 space-y-4">
            <p className="text-sm text-slate-600">
              Аккаунт: <span className="font-semibold text-slate-900 break-all">{email}</span>
            </p>
            {/* Почта в скрытом поле: менеджер паролей понимает, для какого аккаунта сохранить новый пароль */}
            <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />

            <Field label="Текущий пароль" error={error?.field === 'current' ? error.message : undefined}>
              <PasswordInput
                ref={currentInput}
                value={current}
                onChange={(v) => { setCurrent(v); if (error?.field === 'current') setError(null); }}
                autoComplete="current-password"
                shown={showCurrent}
                onToggle={() => setShowCurrent((v) => !v)}
                readOnly={saving}
                invalid={error?.field === 'current'}
              />
            </Field>

            <Field label="Новый пароль" error={sameAsCurrent ? 'Новый пароль должен отличаться от текущего.' : undefined}>
              <PasswordInput
                value={next}
                onChange={setNext}
                autoComplete="new-password"
                shown={showNext}
                onToggle={() => setShowNext((v) => !v)}
                readOnly={saving}
                invalid={sameAsCurrent}
              />
            </Field>

            <ul aria-label="Требования к новому паролю" className="space-y-1.5">
              {passwordChecks(next).map((c) => (
                <li key={c.label} className={`flex items-center gap-2 text-sm ${c.ok ? 'text-emerald-700' : 'text-slate-600'}`}>
                  {c.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <Circle className="w-4 h-4 shrink-0" />}
                  {c.label}
                </li>
              ))}
            </ul>

            <Field label="Повторите новый пароль" error={mismatch ? 'Пароли не совпадают.' : undefined}>
              <PasswordInput
                value={repeat}
                onChange={setRepeat}
                autoComplete="new-password"
                shown={showNext}
                readOnly={saving}
                invalid={mismatch}
              />
            </Field>

            {error && error.field !== 'current' && (
              <div role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error.message}</div>
            )}

            <Button variant="primary" size="lg" className="w-full" type="submit" icon={KeyRound} loading={saving} disabled={!canSave}>
              {saving ? 'Меняем пароль…' : 'Сменить пароль'}
            </Button>
            <p className="text-xs text-slate-500 text-center">На других устройствах после смены нужно будет войти заново.</p>
          </form>
        )}
      </div>
    </div>
  );
};
