// Своё ФИО: пользователь правит его сам на странице «Профиль» (ProfileView).
// Здесь только чистая логика: запись в базу передаётся снаружи, поэтому модуль проверяется без сети.
import { saveErrorText } from './errors';

/** Длиннее ФИО не бывает; поле на странице больше не принимает */
export const OWN_NAME_MAX = 100;

/** Запись ФИО в свой профиль: ошибка запроса и число изменённых строк (при запрете базы ошибки нет, а строк — 0) */
export type OwnNameWriter = (userId: string, fullName: string) => Promise<{ error: unknown; rows: number }>;

/** Ошибка с готовым текстом для показа под полем */
export class OwnNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OwnNameError';
  }
}

// Управляющие и невидимые знаки, знаки смены направления текста: в имени они не нужны, а в списках путают.
// Соединители U+200C и U+200D не трогаем — они нужны в персидском письме.
const INVISIBLE = /[\u0000-\u0008\u000e-\u001f\u007f​‎‏‪-‮⁠-⁩﻿]/g;

/** ФИО в том виде, в каком оно сохранится: без невидимых знаков, пробелы — по одному и не по краям */
export function cleanOwnName(raw: string): string {
  return raw.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

/** Что мешает сохранить ФИО; null — можно сохранять */
export function ownNameIssue(raw: string): string | null {
  const name = cleanOwnName(raw);
  if (!name) return 'Введите ФИО.';
  if (name.length > OWN_NAME_MAX) return `ФИО слишком длинное: не больше ${OWN_NAME_MAX} знаков.`;
  if (!/\p{L}/u.test(name)) return 'В ФИО должны быть буквы.';
  return null;
}

/** Сохраняет ФИО в профиль пользователя и возвращает сохранённое значение; при неудаче — OwnNameError */
export async function saveOwnName(write: OwnNameWriter, userId: string | null | undefined, raw: string): Promise<string> {
  const issue = ownNameIssue(raw);
  if (issue) throw new OwnNameError(issue);
  if (!userId) throw new OwnNameError('Не удалось определить аккаунт. Выйдите, войдите заново и повторите.');
  const name = cleanOwnName(raw);
  let result: { error: unknown; rows: number };
  try {
    result = await write(userId, name);
  } catch (err) {
    result = { error: err, rows: 0 };
  }
  if (result.error) throw new OwnNameError(saveErrorText(result.error, 'Не удалось сохранить ФИО. Попробуйте ещё раз.'));
  // Когда база запрещает изменение правилами доступа, запрос завершается «успешно», но не меняет ни одной строки
  if (result.rows === 0) throw new OwnNameError('ФИО не сохранилось: профиль не найден. Выйдите, войдите заново и повторите.');
  return name;
}
