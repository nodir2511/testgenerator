// Смена своего пароля: текущий пароль проверяется входом, затем ставится новый.
import { authErrorText, passwordErrorText } from './errors';
import { passwordChecks } from './passwordRules';

export type OwnPasswordField = 'current' | 'next' | 'repeat' | 'form';

/** Ошибка смены своего пароля; field — у какого поля её показать ('form' — общая) */
export class OwnPasswordError extends Error {
  readonly field: OwnPasswordField;
  constructor(field: OwnPasswordField, message: string) {
    super(message);
    this.name = 'OwnPasswordError';
    this.field = field;
  }
}

/** Часть supabase.auth, нужная для смены пароля (в тестах и предпросмотре — подставной объект) */
export interface OwnPasswordAuth {
  signInWithPassword(credentials: { email: string; password: string }): Promise<{ error: unknown }>;
  updateUser(attributes: { password: string; current_password: string }): Promise<{ error: unknown }>;
}

export interface OwnPasswordInput {
  email: string;
  current: string;
  next: string;
  repeat: string;
}

const WRONG_CURRENT = 'Текущий пароль неверный. Проверьте раскладку клавиатуры и Caps Lock.';

/** Что мешает отправить форму (сервер не нужен); null — можно отправлять */
export function ownPasswordIssue(current: string, next: string, repeat: string): { field: OwnPasswordField; message: string } | null {
  if (!current) return { field: 'current', message: 'Введите текущий пароль.' };
  const failed = passwordChecks(next).filter((c) => !c.ok).map((c) => c.label.toLowerCase());
  if (failed.length) return { field: 'next', message: `Новый пароль не подходит. Нужно: ${failed.join(', ')}.` };
  if (next === current) return { field: 'next', message: 'Новый пароль должен отличаться от текущего.' };
  if (repeat !== next) return { field: 'repeat', message: 'Пароли не совпадают.' };
  return null;
}

const messageOf = (err: unknown): string =>
  typeof err === 'string' ? err : String((err as { message?: unknown } | null)?.message ?? '');

// supabase.auth свои ошибки возвращает в error, а сбой сети может и бросить — приводим к одному виду
async function errorOf(call: () => Promise<{ error: unknown }>): Promise<unknown> {
  try {
    return (await call()).error ?? null;
  } catch (e) {
    return e ?? new Error('сбой запроса');
  }
}

/**
 * Меняет пароль вошедшего пользователя. Текущий пароль проверяется входом: сам сервер его спрашивает,
 * только если это включено в настройках входа проекта. Заодно сессия становится свежей — её требует
 * правило «смена пароля только после недавнего входа». Остальные сессии аккаунта сервер закрывает сам.
 * Бросает OwnPasswordError с текстом для пользователя.
 */
export async function changeOwnPassword(auth: OwnPasswordAuth, input: OwnPasswordInput): Promise<void> {
  const { email, current, next, repeat } = input;
  const issue = ownPasswordIssue(current, next, repeat);
  if (issue) throw new OwnPasswordError(issue.field, issue.message);
  if (!email) throw new OwnPasswordError('form', 'Не удалось определить аккаунт. Выйдите, войдите заново и повторите.');

  const checkError = await errorOf(() => auth.signInWithPassword({ email, password: current }));
  if (checkError) {
    if (messageOf(checkError).toLowerCase().includes('invalid login credentials')) throw new OwnPasswordError('current', WRONG_CURRENT);
    throw new OwnPasswordError('form', authErrorText(checkError, 'Не удалось проверить текущий пароль. Попробуйте ещё раз.'));
  }

  const changeError = await errorOf(() => auth.updateUser({ password: next, current_password: current }));
  if (changeError) {
    if (messageOf(changeError).toLowerCase().includes('current password')) throw new OwnPasswordError('current', WRONG_CURRENT);
    throw new OwnPasswordError('form', passwordErrorText(changeError));
  }
}
