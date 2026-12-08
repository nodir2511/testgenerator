import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, SunMoon, User as UserIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { notifySuccess } from '../lib/errors';
import { cleanOwnName, ownNameIssue, saveOwnName, OwnNameError, OWN_NAME_MAX, type OwnNameWriter } from '../lib/ownName';
import { ROLE_LABELS } from '../types/database';
import { ThemeSegmented } from './ThemeToggle';
import { Button, Card, CardTitle, Field, Input, PageHeader } from './ui';

// Запись ФИО в свой профиль. Правила доступа базы пропускают только свою строку; число строк нужно,
// чтобы отличить отказ базы (ошибки нет, строк 0) от успеха
const writeOwnName: OwnNameWriter = async (userId, fullName) => {
  const { data, error } = await supabase.from('profiles').update({ full_name: fullName }).eq('id', userId).select('id');
  return { error, rows: data?.length ?? 0 };
};

interface Props {
  /** Открыть окно «Сменить пароль»: окном и его шагом истории браузера управляет App */
  onChangePassword: () => void;
}

/**
 * Страница «Профиль»: всё, что относится к своему аккаунту, в одном месте —
 * ФИО, пароль, тема оформления и выход. Открыта любой роли.
 */
export const ProfileView: React.FC<Props> = ({ onChangePassword }) => {
  const { user, profile, isOwner, applyOwnName, signOut } = useAuth();
  const queryClient = useQueryClient();
  const savedName = profile?.full_name ?? '';
  const [name, setName] = useState(savedName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ФИО в профиле изменилось (своё сохранение или правка администратора) — в поле то, что лежит в базе
  useEffect(() => { setName(savedName); }, [savedName]);

  const changed = cleanOwnName(name) !== cleanOwnName(savedName);
  const issue = changed ? ownNameIssue(name) : null;
  const canSave = changed && !issue && !saving;
  const shownError = issue ?? error;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveOwnName(writeOwnName, user?.id, name);
      applyOwnName(saved);
      setName(saved);
      // Списки, где это имя уже загружено (пользователи, фильтр архива по преподавателю), перечитаются
      queryClient.invalidateQueries({ queryKey: ['admin_profiles'] });
      queryClient.invalidateQueries({ queryKey: ['archive_teachers'] });
      notifySuccess('ФИО сохранено');
    } catch (err) {
      setError(err instanceof OwnNameError ? err.message : 'Не удалось сохранить ФИО. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  const email = user?.email ?? profile?.email ?? '';
  const roleLabel = isOwner ? 'Главный администратор' : ROLE_LABELS[profile?.role ?? 'user'];
  // «Учителю игры» бот недоступен — про него не пишем
  const nameHint = profile?.role === 'game_teacher'
    ? 'Так вас видят администраторы сайта.'
    : 'Так вас видят администраторы сайта и бот в Telegram.';

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <PageHeader title="Профиль" description="Ваше ФИО, пароль и оформление сайта." icon={UserIcon} />

      <Card as="section" padding="lg" aria-label="Аккаунт и ФИО">
        <div className="flex items-center gap-3 min-w-0">
          <div aria-hidden className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold text-lg shrink-0">
            {(savedName || email || 'U')[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 break-all">{email}</div>
            <div className="text-xs font-semibold text-indigo-600 mt-0.5">{roleLabel}</div>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-3">
          <Field label="ФИО" error={shownError ?? undefined} hint={nameHint}>
            <Input
              type="text"
              name="name"
              autoComplete="name"
              autoCapitalize="words"
              enterKeyHint="done"
              maxLength={OWN_NAME_MAX}
              value={name}
              onChange={(e) => { setName(e.target.value); setError(null); }}
              readOnly={saving}
              aria-invalid={shownError ? true : undefined}
            />
          </Field>
          <Button variant="primary" type="submit" className="w-full sm:w-auto" loading={saving} disabled={!canSave}>
            {saving ? 'Сохраняем…' : 'Сохранить ФИО'}
          </Button>
        </form>
      </Card>

      <Card as="section" padding="lg" className="space-y-3" aria-label="Пароль">
        <CardTitle icon={KeyRound}>Пароль</CardTitle>
        <p className="text-sm text-slate-600">
          Для смены понадобится текущий пароль. Если вы его забыли, обратитесь к администратору.
        </p>
        <Button variant="secondary" className="w-full sm:w-auto" onClick={onChangePassword}>Сменить пароль</Button>
      </Card>

      <Card as="section" padding="lg" className="space-y-3" aria-label="Тема оформления">
        <CardTitle icon={SunMoon}>Тема оформления</CardTitle>
        <ThemeSegmented />
        <p className="text-xs text-slate-600">Выбор запоминается на этом устройстве.</p>
      </Card>

      <Button variant="danger-soft" className="w-full sm:w-auto" icon={LogOut} onClick={() => signOut()}>
        Выйти из аккаунта
      </Button>
    </div>
  );
};
