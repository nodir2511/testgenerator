import { describe, expect, it } from 'vitest';
import { authErrorText, explainError, passwordErrorText } from '../src/lib/errors';

describe('explainError', () => {
  it('показывает русское сообщение как причину, без технических подробностей', () => {
    const e = explainError(new Error('Дневной лимит исчерпан: 5 генераций в сутки. Попробуйте завтра.'), 'Не удалось сгенерировать билеты');
    expect(e.reason).toBe('Дневной лимит исчерпан: 5 генераций в сутки. Попробуйте завтра.');
    expect(e.details).toBeUndefined();
  });

  it('технические ошибки по-прежнему объясняет и прячет текст в подробности', () => {
    const e = explainError(new Error('Failed to fetch'), 'Не удалось сгенерировать билеты');
    expect(e.reason).toContain('Нет связи');
    expect(e.details).toBe('Failed to fetch');
    expect(explainError(new Error('something odd')).details).toBe('something odd');
  });
});

describe('authErrorText', () => {
  it('переводит частые ошибки входа', () => {
    expect(authErrorText({ message: 'Invalid login credentials' })).toMatch(/Неверная эл. почта или пароль/);
    expect(authErrorText({ message: 'Request rate limit reached', status: 429 })).toMatch(/Слишком много попыток/);
    expect(authErrorText(new TypeError('Failed to fetch'))).toMatch(/Нет связи/);
    expect(authErrorText({ message: 'Something odd' })).toMatch(/Не удалось войти/);
  });
});

describe('passwordErrorText', () => {
  it('переводит ошибки смены пароля', () => {
    expect(passwordErrorText({ message: 'New password should be different from the old password.' })).toMatch(/отличаться/);
    expect(passwordErrorText({ message: 'Password is known to be weak and easy to guess' })).toMatch(/слишком простой/);
    expect(passwordErrorText({ message: 'Password should be at least 6 characters.' })).toMatch(/длиннее/);
    expect(passwordErrorText({ message: 'boom' })).toMatch(/Не удалось сменить пароль/);
  });
});

describe('isReportableError — какие показанные ошибки пишутся в журнал', () => {
  it('сбои базы и неожиданные ошибки пишутся', async () => {
    const { isReportableError } = await import('../src/lib/errors');
    expect(isReportableError({ message: 'permission denied for table question_reports', code: '42501' })).toBe(true);
    expect(isReportableError(new Error('Cannot read properties of undefined'))).toBe(true);
    expect(isReportableError({ message: 'canceling statement due to statement timeout', code: '57014' })).toBe(true);
  });
  it('обрыв связи, вход, отмена и наши сообщения на русском не пишутся', async () => {
    const { isReportableError } = await import('../src/lib/errors');
    expect(isReportableError(new Error('Failed to fetch'))).toBe(false);
    expect(isReportableError(new Error('TypeError: Load failed'))).toBe(false);
    expect(isReportableError({ message: 'JWT expired', status: 401 })).toBe(false);
    expect(isReportableError(new Error('The user aborted a request.'))).toBe(false);
    expect(isReportableError(new Error('Дневной лимит исчерпан: 5 генераций в сутки.'))).toBe(false);
    expect(isReportableError(null)).toBe(false);
    expect(isReportableError('')).toBe(false);
  });
});

describe('isReportableError — камера', () => {
  it('отказ в доступе к камере и отсутствие камеры не пишутся', async () => {
    const { isReportableError } = await import('../src/lib/errors');
    expect(isReportableError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }))).toBe(false);
    expect(isReportableError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }))).toBe(false);
  });
});
