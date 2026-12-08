import { describe, expect, it } from 'vitest';
import { cleanOwnName, ownNameIssue, saveOwnName, OwnNameError, OWN_NAME_MAX, type OwnNameWriter } from '../src/lib/ownName';

// Подставная запись вместо запроса к таблице profiles: помнит вызовы и отвечает заранее заданным результатом
function fakeWriter(result: { error?: unknown; rows?: number; throws?: unknown } = {}) {
  const calls: Array<[string, string]> = [];
  const write: OwnNameWriter = async (userId, fullName) => {
    calls.push([userId, fullName]);
    if (result.throws) throw result.throws;
    return { error: result.error ?? null, rows: result.rows ?? 1 };
  };
  return { write, calls };
}

const USER = '00000000-0000-4000-8000-000000000001';

// Ошибка, с которой завершилось сохранение (успех здесь — провал теста)
async function failure(run: Promise<unknown>): Promise<OwnNameError> {
  try {
    await run;
  } catch (e) {
    expect(e).toBeInstanceOf(OwnNameError);
    return e as OwnNameError;
  }
  throw new Error('ожидалась ошибка, а ФИО сохранилось');
}

describe('cleanOwnName: в каком виде ФИО попадёт в базу', () => {
  it('убирает пробелы по краям', () => {
    expect(cleanOwnName('  Нодир Бурхонов  ')).toBe('Нодир Бурхонов');
  });

  it('несколько пробелов, табуляция и перенос строки становятся одним пробелом', () => {
    expect(cleanOwnName('Нодир \t\n  Бурхонов')).toBe('Нодир Бурхонов');
  });

  it('убирает невидимые знаки и знаки смены направления текста', () => {
    expect(cleanOwnName('Нодир​ ‮Бурхонов﻿')).toBe('Нодир Бурхонов');
  });

  it('таджикские буквы, дефис, апостроф и инициалы остаются как есть', () => {
    const name = 'Раҳимзода Ҷамшед-Ӯлмас Н. Б. О’Брайен';
    expect(cleanOwnName(name)).toBe(name);
  });
});

describe('ownNameIssue: что мешает сохранить ФИО', () => {
  it('пустое поле сохранить нельзя', () => {
    expect(ownNameIssue('')).toBe('Введите ФИО.');
    expect(ownNameIssue('   ')).toBe('Введите ФИО.');
  });

  it('ФИО без единой буквы не принимается', () => {
    expect(ownNameIssue('12345')).toMatch(/букв/);
    expect(ownNameIssue('— . —')).toMatch(/букв/);
  });

  it('длиннее предела не принимается, и предел назван в сообщении', () => {
    expect(ownNameIssue('А'.repeat(OWN_NAME_MAX + 1))).toContain(String(OWN_NAME_MAX));
  });

  it('ровно предел — можно', () => {
    expect(ownNameIssue('А'.repeat(OWN_NAME_MAX))).toBeNull();
  });

  it('длина считается после очистки пробелов', () => {
    expect(ownNameIssue(`  ${'А'.repeat(OWN_NAME_MAX)}   `)).toBeNull();
  });

  it('обычное ФИО подходит', () => {
    for (const name of ['Нодир Бурхонов', 'Раҳимзода Ҷамшед', 'Иванов И. И.', 'Jean-Luc O’Brien', 'Ли']) {
      expect(ownNameIssue(name)).toBeNull();
    }
  });
});

describe('saveOwnName: запись своего ФИО', () => {
  it('записывает очищенное ФИО в свой профиль и возвращает его', async () => {
    const { write, calls } = fakeWriter();
    await expect(saveOwnName(write, USER, '  Нодир   Бурхонов ')).resolves.toBe('Нодир Бурхонов');
    expect(calls).toEqual([[USER, 'Нодир Бурхонов']]);
  });

  it('с ошибкой в ФИО запрос в базу не уходит', async () => {
    const { write, calls } = fakeWriter();
    const err = await failure(saveOwnName(write, USER, '   '));
    expect(err.message).toBe('Введите ФИО.');
    expect(calls).toEqual([]);
  });

  it('без пользователя запрос в базу не уходит', async () => {
    const { write, calls } = fakeWriter();
    const err = await failure(saveOwnName(write, null, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/аккаунт/);
    expect(calls).toEqual([]);
  });

  it('база не изменила ни одной строки — это ошибка, а не успех', async () => {
    const { write } = fakeWriter({ rows: 0 });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/не сохранилось/);
  });

  it('обрыв связи в ответе объясняется по-русски', async () => {
    const { write } = fakeWriter({ error: { message: 'TypeError: Failed to fetch' } });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/Нет связи/);
  });

  it('обрыв связи исключением объясняется по-русски', async () => {
    const { write } = fakeWriter({ throws: new TypeError('Failed to fetch') });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/Нет связи/);
  });

  it('устаревшая сессия — просьба войти заново', async () => {
    const { write } = fakeWriter({ error: { message: 'JWT expired', code: 'PGRST301' } });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/Сессия устарела/);
  });

  it('отказ базы по правам — понятный текст без названий таблиц', async () => {
    const { write } = fakeWriter({ error: { code: '42501', message: 'new row violates row-level security policy for table "profiles"' } });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toMatch(/Нет прав/);
    expect(err.message).not.toMatch(/profiles/);
  });

  it('сообщение базы на русском показывается как есть', async () => {
    const { write } = fakeWriter({ error: { message: 'Email меняется только через управление пользователями' } });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toBe('Email меняется только через управление пользователями');
  });

  it('незнакомая ошибка — общий текст без технических подробностей', async () => {
    const { write } = fakeWriter({ error: { message: 'unexpected end of JSON input' } });
    const err = await failure(saveOwnName(write, USER, 'Нодир Бурхонов'));
    expect(err.message).toBe('Не удалось сохранить ФИО. Попробуйте ещё раз.');
  });
});
