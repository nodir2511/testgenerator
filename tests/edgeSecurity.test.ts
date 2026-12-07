import { describe, expect, it, vi } from 'vitest';
import { allowedOrigins, corsHeadersFor, isAllowedOrigin } from '../supabase/functions/_shared/cors';
import { clientIp, createEventThrottle, cronAuthorized, rateLimitOk, timingSafeEqual } from '../supabase/functions/_shared/security';
import { asObject, cleanText, declaredTooLarge, isEmail, isIntIn, isUuid, isUuidList, oneOf } from '../supabase/functions/_shared/validate';

const SITE = 'https://testgenerator-3s51.vercel.app';
const UUID = '123e4567-e89b-42d3-a456-426614174000';

describe('CORS: список адресов', () => {
  const list = allowedOrigins();
  it('сайт и локальная разработка разрешены', () => {
    expect(isAllowedOrigin(SITE, list)).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173', list)).toBe(true);
  });
  it('чужие адреса, превью Vercel, «null» и похожие на сайт — нет', () => {
    for (const o of [
      'https://evil.example', 'https://testgenerator-3s51-git-main-x.vercel.app', 'https://testgenerator-3s51.vercel.app.evil.com',
      'http://testgenerator-3s51.vercel.app', 'null', '', 'http://localhost:3000', `${SITE}/tg`,
    ]) expect(isAllowedOrigin(o, list), o).toBe(false);
  });
  it('дополнительные адреса из ALLOWED_ORIGINS (через запятую, мусор отбрасывается)', () => {
    const more = allowedOrigins(' https://exam.example.tj/ , javascript:alert(1), https://preview-1.vercel.app');
    expect(isAllowedOrigin('https://exam.example.tj', more)).toBe(true);
    expect(isAllowedOrigin('https://preview-1.vercel.app', more)).toBe(true);
    expect(more).not.toContain('javascript:alert(1)');
  });
  it('разрешённый Origin возвращается в ответе, чужой — нет; Vary: Origin всегда', () => {
    const ok = corsHeadersFor(SITE, list);
    expect(ok['Access-Control-Allow-Origin']).toBe(SITE);
    expect(ok.Vary).toBe('Origin');
    const bad = corsHeadersFor('https://evil.example', list);
    expect(bad['Access-Control-Allow-Origin']).toBeUndefined();
    expect(bad.Vary).toBe('Origin');
    expect(corsHeadersFor(null, list)['Access-Control-Allow-Origin']).toBeUndefined();
    expect(JSON.stringify(corsHeadersFor(SITE, list))).not.toContain('*');
  });
  it('мини-приложение: заголовок подписи разрешён, время предпроверки задаётся', () => {
    const h = corsHeadersFor(SITE, list, { maxAge: 600 });
    expect(h['Access-Control-Allow-Headers']).toContain('x-tg-init-data');
    expect(h['Access-Control-Max-Age']).toBe('600');
  });
});

describe('секреты', () => {
  it('timingSafeEqual: равные строки — да, разные, разной длины и пустые — нет', () => {
    expect(timingSafeEqual('секрет-123', 'секрет-123')).toBe(true);
    expect(timingSafeEqual('секрет-123', 'секрет-124')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(false);
    expect(timingSafeEqual(null, 'x')).toBe(false);
    expect(timingSafeEqual('x', undefined)).toBe(false);
  });
  it('cronAuthorized: без секрета функция отказывает всем (fail-closed)', () => {
    expect(cronAuthorized(null, undefined)).toBe(false);
    expect(cronAuthorized('', '')).toBe(false);
    expect(cronAuthorized('anything', '')).toBe(false);
    expect(cronAuthorized('s3cret', 's3cret')).toBe(true);
    expect(cronAuthorized('wrong', 's3cret')).toBe(false);
  });
});

describe('ограничение частоты и журнал', () => {
  it('rateLimitOk: ответ базы false — отказ, ошибка базы или исключение — пропуск', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sb = (r: unknown) => ({ rpc: vi.fn(async () => r as any) });
    expect(await rateLimitOk(sb({ data: true, error: null }), 'k', { windowSec: 60, max: 5 })).toBe(true);
    expect(await rateLimitOk(sb({ data: false, error: null }), 'k', { windowSec: 60, max: 5 })).toBe(false);
    expect(await rateLimitOk(sb({ data: null, error: { message: 'down' } }), 'k', { windowSec: 60, max: 5 })).toBe(true);
    expect(await rateLimitOk({ rpc: () => { throw new Error('network'); } }, 'k', { windowSec: 60, max: 5 })).toBe(true);
    warn.mockRestore();
  });
  it('rateLimitOk передаёт ключ, окно и предел в RPC', async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    await rateLimitOk({ rpc }, 'tg-app:42', { windowSec: 60, max: 180 });
    expect(rpc).toHaveBeenCalledWith('rate_limit_hit', { p_key: 'tg-app:42', p_window_seconds: 60, p_max: 180 });
  });
  it('журнал: одно событие — раз в минуту, всего не больше предела в минуту', () => {
    const t = createEventThrottle(3);
    const e = { kind: 'bad_init_data' as const, fn: 'tg-app', ip: '1.2.3.4' };
    expect(t(e, 1000)).toBe(true);
    expect(t(e, 2000)).toBe(false);
    expect(t({ ...e, ip: '5.6.7.8' }, 3000)).toBe(true);
    expect(t({ ...e, ip: '9.9.9.9' }, 4000)).toBe(true);
    expect(t({ ...e, ip: '8.8.8.8' }, 5000)).toBe(false);
    expect(t(e, 70_000)).toBe(true);
  });
  it('clientIp: первый адрес из x-forwarded-for', () => {
    expect(clientIp(new Request('https://x', { headers: { 'x-forwarded-for': '10.0.0.1, 172.16.0.1' } }))).toBe('10.0.0.1');
    expect(clientIp(new Request('https://x'))).toBeNull();
  });
});

describe('проверка входных данных', () => {
  it('uuid и списки uuid', () => {
    expect(isUuid(UUID)).toBe(true);
    expect(isUuid('1; drop table')).toBe(false);
    expect(isUuid(42)).toBe(false);
    expect(isUuidList([UUID], 5)).toBe(true);
    expect(isUuidList([], 5)).toBe(false);
    expect(isUuidList([], 5, true)).toBe(true);
    expect(isUuidList([UUID, 'x'], 5)).toBe(false);
    expect(isUuidList(Array(6).fill(UUID), 5)).toBe(false);
  });
  it('целые, перечисления, текст, email', () => {
    expect(isIntIn(3, 1, 5)).toBe(true);
    expect(isIntIn(3.5, 1, 5)).toBe(false);
    expect(isIntIn(6, 1, 5)).toBe(false);
    expect(isIntIn('3', 1, 5)).toBe(false);
    expect(oneOf('ru', ['ru', 'tg'] as const)).toBe(true);
    expect(oneOf('en', ['ru', 'tg'] as const)).toBe(false);
    expect(cleanText('  Имя\u0000 ', 10)).toBe('Имя');
    expect(cleanText(5, 10)).toBe('');
    expect(cleanText('a'.repeat(50), 10)).toHaveLength(10);
    expect(isEmail('a@b.tj')).toBe(true);
    expect(isEmail('a b@c.tj')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail(`${'a'.repeat(250)}@b.tj`)).toBe(false);
  });
  it('размер тела и объект из JSON', () => {
    expect(declaredTooLarge(new Request('https://x', { method: 'POST', body: 'x', headers: { 'content-length': '999999' } }), 1000)).toBe(true);
    expect(declaredTooLarge(new Request('https://x', { method: 'POST', body: 'x', headers: { 'content-length': '10' } }), 1000)).toBe(false);
    expect(asObject([1])).toEqual({});
    expect(asObject(null)).toEqual({});
    expect(asObject({ a: 1 })).toEqual({ a: 1 });
  });
});
