// CORS для функций, которые вызывает браузер (сайт, мини-приложение /tg, страница билета /tg/exam).
// Ответ разрешает чтение только сайту проекта и локальной разработке; чужой сайт получит ответ без
// Access-Control-Allow-Origin, и браузер не отдаст его странице. Запросы без Origin (pg_cron, вебхук Telegram,
// скрипты) CORS не касается. Мини-приложение и страница билета открываются с того же адреса, что и сайт
// (Telegram загружает https://…/tg в своём окне), поэтому их Origin — адрес сайта.
// Превью Vercel (*.vercel.app) не разрешены: такой адрес может получить любой проект Vercel. Нужен ещё адрес
// (свой домен, конкретное превью) — секрет ALLOWED_ORIGINS у функции: адреса через запятую.
// Модуль без импортов: его напрямую проверяют тесты (tests/edgeSecurity.test.ts).

export const SITE_ORIGINS = ['https://testgenerator-3s51.vercel.app'];
export const DEV_ORIGINS = ['http://localhost:5173'];

/** Заголовки, которые шлют supabase-js (functions.invoke) и мини-приложение */
export const ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type, x-tg-init-data';

/** Адрес вида https://host[:port] без пути; иначе null */
function normOrigin(s: string): string | null {
  const v = s.trim().replace(/\/+$/, '');
  return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(v) ? v.toLowerCase() : null;
}

/** Список разрешённых адресов: сайт, локальная разработка и дополнительные из ALLOWED_ORIGINS (через запятую) */
export function allowedOrigins(extra?: string | null): string[] {
  const more = (extra ?? '').split(',').map(normOrigin).filter((x): x is string => !!x);
  return [...new Set([...SITE_ORIGINS, ...DEV_ORIGINS, ...more])];
}

/** Origin из списка (точное совпадение; «null», пустой и с путём — нет) */
export function isAllowedOrigin(origin: string | null | undefined, list: string[]): boolean {
  if (!origin) return false;
  const o = normOrigin(origin);
  return !!o && list.includes(o);
}

/**
 * Заголовки CORS для ответа на запрос с данным Origin. Разрешённый адрес возвращается как есть,
 * для остальных Access-Control-Allow-Origin нет. Vary: Origin — чтобы кэш не отдал ответ другому сайту.
 */
export function corsHeadersFor(origin: string | null | undefined, list: string[], opts?: { maxAge?: number }): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (opts?.maxAge) h['Access-Control-Max-Age'] = String(opts.maxAge);
  if (origin && isAllowedOrigin(origin, list)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

/** Заголовки CORS для запроса функции (список берётся из окружения Deno) */
export function corsFor(req: Request, opts?: { maxAge?: number }): Record<string, string> {
  // deno-lint-ignore no-explicit-any
  const env = (globalThis as any).Deno?.env;
  return corsHeadersFor(req.headers.get('Origin'), allowedOrigins(env?.get('ALLOWED_ORIGINS')), opts);
}
