import { describe, expect, it } from 'vitest';
import { isServerReportable, logServerError, serverErrorMessage } from '../supabase/functions/_shared/serverErrors';

const fakeSb = () => {
  const rows: Record<string, unknown>[] = [];
  return { rows, from: () => ({ insert: async (row: Record<string, unknown>) => { rows.push(row); return { error: null }; } }) };
};

describe('журнал ошибок серверных функций', () => {
  it('пишет сбои, но не наши сообщения на русском', () => {
    expect(isServerReportable(new Error('canceling statement due to statement timeout'))).toBe(true);
    expect(isServerReportable({ message: 'duplicate key value', code: '23505' })).toBe(true);
    expect(isServerReportable(new Error('Дневной лимит исчерпан'))).toBe(false);
    expect(isServerReportable(null)).toBe(false);
  });

  it('текст: функция, место, код и подробности', () => {
    expect(serverErrorMessage('tg-exam', 'finalize', { message: 'timeout', code: '57014' })).toBe('[tg-exam · finalize] timeout (57014)');
    expect(serverErrorMessage('tg-app', '', new Error('boom'))).toBe('[tg-app] boom');
  });

  it('строка журнала помечена как серверная, повтор той же ошибки в течение минуты не пишется', async () => {
    const sb = fakeSb();
    await logServerError(sb, 'tg-app', 'generate', new Error('unique boom 1'), 'u1');
    await logServerError(sb, 'tg-app', 'generate', new Error('unique boom 1'), 'u1');
    await logServerError(sb, 'tg-app', 'generate', new Error('Не хватает вопросов'));
    expect(sb.rows).toHaveLength(1);
    expect(sb.rows[0]).toMatchObject({ message: '[tg-app · generate] unique boom 1', url: 'fn:tg-app', app_version: 'server', user_id: 'u1' });
  });

  it('сбой записи не бросает исключение', async () => {
    const broken = { from: () => ({ insert: async () => { throw new Error('db down'); } }) };
    await expect(logServerError(broken, 'tg-app', '', new Error('unique boom 2'))).resolves.toBeUndefined();
  });
});
