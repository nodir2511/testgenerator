import { describe, expect, it } from 'vitest';
import { changeOwnPassword, ownPasswordIssue, OwnPasswordError, type OwnPasswordAuth } from '../src/lib/ownPassword';

// Подставной вход вместо supabase.auth: помнит вызовы и отвечает заранее заданными ошибками
function fakeAuth(opts: { signInError?: unknown; signInThrows?: unknown; updateError?: unknown } = {}) {
  const calls: unknown[][] = [];
  const auth: OwnPasswordAuth = {
    async signInWithPassword(credentials) {
      calls.push(['signIn', credentials]);
      if (opts.signInThrows) throw opts.signInThrows;
      return { error: opts.signInError ?? null };
    },
    async updateUser(attributes) {
      calls.push(['update', attributes]);
      return { error: opts.updateError ?? null };
    },
  };
  return { auth, calls };
}

const input = { email: 'teacher@school.test', current: 'staryi2025', next: 'novyi2026x', repeat: 'novyi2026x' };

// Ошибка, с которой завершилась смена пароля (успех здесь — провал теста)
async function failure(run: Promise<void>): Promise<OwnPasswordError> {
  try {
    await run;
  } catch (e) {
    expect(e).toBeInstanceOf(OwnPasswordError);
    return e as OwnPasswordError;
  }
  throw new Error('ожидалась ошибка, а пароль сменился');
}

describe('ownPasswordIssue: что мешает отправить форму', () => {
  it('без текущего пароля форму отправить нельзя', () => {
    expect(ownPasswordIssue('', input.next, input.repeat)?.field).toBe('current');
  });

  it('новый пароль должен проходить правила сайта', () => {
    const issue = ownPasswordIssue(input.current, 'abc', 'abc');
    expect(issue?.field).toBe('next');
    expect(issue?.message).toContain('не короче 9 символов');
  });

  it('новый пароль, совпадающий с текущим, не принимается', () => {
    const issue = ownPasswordIssue(input.current, input.current, input.current);
    expect(issue?.field).toBe('next');
    expect(issue?.message).toMatch(/отличаться/);
  });

  it('повтор должен совпадать с новым паролем', () => {
    expect(ownPasswordIssue(input.current, input.next, 'novyi2026y')?.field).toBe('repeat');
  });

  it('заполненная по правилам форма проходит', () => {
    expect(ownPasswordIssue(input.current, input.next, input.repeat)).toBeNull();
  });
});

describe('changeOwnPassword', () => {
  it('верный текущий пароль: сначала проверка входом, затем смена', async () => {
    const { auth, calls } = fakeAuth();
    await changeOwnPassword(auth, input);
    expect(calls).toEqual([
      ['signIn', { email: input.email, password: input.current }],
      ['update', { password: input.next, current_password: input.current }],
    ]);
  });

  it('неверный текущий пароль: новый пароль не ставится', async () => {
    const { auth, calls } = fakeAuth({ signInError: { message: 'Invalid login credentials', status: 400 } });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('current');
    expect(e.message).toMatch(/Текущий пароль неверный/);
    expect(calls.map((c) => c[0])).toEqual(['signIn']);
  });

  it('форма с ошибкой до сервера не доходит', async () => {
    const { auth, calls } = fakeAuth();
    const e = await failure(changeOwnPassword(auth, { ...input, next: input.current, repeat: input.current }));
    expect(e.field).toBe('next');
    expect(calls).toEqual([]);
  });

  it('без адреса почты проверить пароль нельзя', async () => {
    const { auth, calls } = fakeAuth();
    const e = await failure(changeOwnPassword(auth, { ...input, email: '' }));
    expect(e.field).toBe('form');
    expect(calls).toEqual([]);
  });

  it('слишком частые попытки: просим подождать, пароль не меняем', async () => {
    const { auth, calls } = fakeAuth({ signInError: { message: 'Request rate limit reached', status: 429 } });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('form');
    expect(e.message).toMatch(/Слишком много попыток/);
    expect(calls.map((c) => c[0])).toEqual(['signIn']);
  });

  it('нет связи при проверке текущего пароля', async () => {
    const { auth, calls } = fakeAuth({ signInThrows: new TypeError('Failed to fetch') });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('form');
    expect(e.message).toMatch(/Нет связи/);
    expect(calls.map((c) => c[0])).toEqual(['signIn']);
  });

  it('непонятную ошибку проверки не называет ошибкой входа', async () => {
    const { auth } = fakeAuth({ signInError: { message: 'Something odd' } });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('form');
    expect(e.message).toMatch(/Не удалось проверить текущий пароль/);
  });

  it('сервер отклонил новый пароль как слишком простой', async () => {
    const { auth } = fakeAuth({ updateError: { message: 'Password is known to be weak and easy to guess' } });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('form');
    expect(e.message).toMatch(/слишком простой/);
  });

  it('сервер сам проверяет текущий пароль и не принял его', async () => {
    const { auth } = fakeAuth({ updateError: { message: 'Current password required when setting new password.' } });
    const e = await failure(changeOwnPassword(auth, input));
    expect(e.field).toBe('current');
    expect(e.message).toMatch(/Текущий пароль неверный/);
  });
});
