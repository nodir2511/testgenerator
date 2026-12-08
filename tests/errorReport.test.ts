import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createErrorReporter, restErrorSender, type ErrorReport } from '../src/lib/errorReportCore';

describe('createErrorReporter', () => {
  const make = () => {
    const sent: ErrorReport[] = [];
    const r = createErrorReporter(async (p) => { sent.push(p); }, { path: () => '/tg/exam', version: '1.2.3' });
    return { sent, r };
  };

  it('отправляет текст, место, адрес и версию', () => {
    const { sent, r } = make();
    const e = new Error('boom');
    r.reportError(e, 'window');
    expect(sent).toEqual([{ p_message: '[window] boom', p_stack: e.stack, p_url: '/tg/exam', p_version: '1.2.3' }]);
  });

  it('к ошибке базы добавляет код и подробности', () => {
    const { sent, r } = make();
    r.reportError({ message: 'нет доступа', code: '42501', details: 'rls' });
    expect(sent[0].p_message).toBe('нет доступа (42501 · rls)');
  });

  it('одинаковые не повторяются, шум не пишется, не больше пяти за сеанс', () => {
    const { sent, r } = make();
    r.reportError('одна');
    r.reportError('одна');
    r.reportError('ResizeObserver loop limit exceeded');
    for (let i = 0; i < 10; i++) r.reportError(`ошибка ${i}`);
    expect(sent.map((s) => s.p_message)).toEqual(['одна', 'ошибка 0', 'ошибка 1', 'ошибка 2', 'ошибка 3']);
  });

  it('сбой отправки не выходит наружу', async () => {
    const r = createErrorReporter(() => Promise.reject(new Error('offline')), { path: () => '/', version: null });
    expect(() => r.reportError('x')).not.toThrow();
    await new Promise((res) => setTimeout(res, 0));
  });
});

describe('restErrorSender', () => {
  it('зовёт report_client_error обычным запросом с ключом anon', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const send = restErrorSender('https://p.supabase.co', 'anon-key', (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch);
    await send({ p_message: 'm', p_stack: null, p_url: '/tg/exam', p_version: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://p.supabase.co/rest/v1/rpc/report_client_error');
    expect(calls[0].init.method).toBe('POST');
    const h = new Headers(calls[0].init.headers);
    expect(h.get('apikey')).toBe('anon-key');
    expect(h.get('authorization')).toBe('Bearer anon-key');
    expect(h.get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_message: 'm', p_stack: null, p_url: '/tg/exam', p_version: null });
    expect(calls[0].init.keepalive).toBe(true);
  });
});

// Страница ученика (/tg/exam) не должна докачивать клиент базы (~230 КБ) только ради отчётов об ошибках
describe('лёгкий вход /tg', () => {
  it('tgMain подключает отчёты без клиента базы', () => {
    const tgMain = readFileSync('src/tgMain.tsx', 'utf8');
    expect(tgMain).toContain("import('./lib/errorReporterLite')");
    expect(tgMain).not.toContain("import('./lib/errorReporter')");
    for (const f of ['src/lib/errorReporterLite.ts', 'src/lib/errorReportCore.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/from '\.\/supabase'|@supabase\/supabase-js/);
    }
  });
});
