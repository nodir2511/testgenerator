import { describe, it, expect } from 'vitest';
import { FunctionsClient } from '@supabase/functions-js';
import { FN_REGION, inBaseRegion } from '../src/lib/fnRegion';

// Сервер функций сам выбирает регион по месту запроса: из Таджикистана — иногда Франкфурт, а база в Сеуле,
// и каждое обращение к базе идёт через полмира (кнопки учителя ждали 4–12 с). Все вызовы сайта закрепляются за регионом базы.
describe('inBaseRegion', () => {
  it('регион — тот же, что у базы', () => {
    expect(FN_REGION).toBe('ap-northeast-2');
  });

  it('supabase.functions.invoke уходит с forceFunctionRegion и без заголовка x-region (CORS функций не меняется)', async () => {
    let url = '';
    let headers: Record<string, string> = {};
    const client = new FunctionsClient('https://p.supabase.co/functions/v1', {
      customFetch: (async (u: RequestInfo | URL, init?: RequestInit) => {
        url = String(u);
        headers = Object.fromEntries(new Headers(init?.headers).entries());
        return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }) as typeof fetch,
    });
    const { data, error } = await client.invoke(inBaseRegion('tg-exam'), { body: { action: 'link_send' } });
    expect(error).toBeNull();
    expect(data).toEqual({ ok: true });
    const u = new URL(url);
    expect(u.pathname).toBe('/functions/v1/tg-exam');
    expect(u.searchParams.get('forceFunctionRegion')).toBe('ap-northeast-2');
    expect(headers['x-region']).toBeUndefined();
  });
});
