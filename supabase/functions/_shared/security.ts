// Защита Edge Functions: сравнение секретов за постоянное время, ограничение частоты запросов
// (RPC rate_limit_hit) и журнал событий безопасности (RPC log_security_event); обе RPC — в
// supabase/sql/security_round7.sql, вызываются только сервисным ключом.
// Модуль без импортов: чистые части напрямую проверяют тесты (tests/edgeSecurity.test.ts).
// Сбой базы не должен ломать сайт: ограничение частоты при ошибке пропускает запрос, журнал молча теряет запись.

// deno-lint-ignore no-explicit-any
type Sb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };

const enc = new TextEncoder();

/**
 * Равны ли строки; время не зависит от того, в каком знаке они расходятся (секрет не подобрать по времени ответа).
 * Пустая строка с любой стороны — не равны: незаданный секрет не должен пропускать запрос без заголовка.
 */
export function timingSafeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const x = enc.encode(a), y = enc.encode(b);
  const n = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Вызов от pg_cron: секрет функции задан и заголовок x-cron-secret с ним совпадает. Секрета нет — отказ. */
export function cronAuthorized(header: string | null, secret: string | null | undefined): boolean {
  return !!secret && timingSafeEqual(header, secret);
}

/** Адрес клиента: первый из x-forwarded-for (его ставит шлюз Supabase), иначе x-real-ip / cf-connecting-ip */
export function clientIp(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || req.headers.get('x-real-ip') || req.headers.get('cf-connecting-ip') || '';
  return ip ? ip.slice(0, 64) : null;
}

/** Лимит на окно: max запросов за windowSec секунд по ключу */
export interface Limit { windowSec: number; max: number }

/**
 * Засчитывает запрос по ключу и говорит, можно ли его выполнить (true — можно).
 * Ошибка базы — пропускаем (fail-open) и пишем в лог функции: сбой счётчика не должен блокировать работу.
 */
export async function rateLimitOk(sb: Sb, key: string, limit: Limit): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc('rate_limit_hit', { p_key: key.slice(0, 200), p_window_seconds: limit.windowSec, p_max: limit.max });
    if (error) { console.warn('rate_limit_hit failed', error?.message ?? error); return true; }
    return data !== false;
  } catch (e) {
    console.warn('rate_limit_hit failed', e instanceof Error ? e.message : e);
    return true;
  }
}

export const RATE_LIMITED_TEXT = 'Слишком много запросов. Подождите минуту и повторите.';

export type SecurityKind =
  | 'bad_jwt' | 'not_admin' | 'bad_init_data' | 'bad_webhook_secret' | 'bad_cron_secret' | 'rate_limited' | 'self_change_refused'
  // «Приём пациента» (clinic-report): журнал приёма невозможен; баллы игры не совпали с пересчётом сервера
  | 'clinic_bad_log' | 'clinic_pts_mismatch';

export interface SecurityEvent {
  kind: SecurityKind;
  fn: string;
  userId?: string | null;
  tgId?: number | null;
  ip?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Пропускать ли запись в журнал (на один экземпляр функции): одно и то же событие (вид, функция, адрес,
 * пользователь) — не чаще раза в минуту, всего — не больше perMinute в минуту. Поток мусорных запросов
 * не превращается в поток записей; в базе ещё есть потолок на вид события в час.
 */
export function createEventThrottle(perMinute = 20) {
  const seen = new Map<string, number>();
  let windowStart = 0, count = 0;
  return (e: SecurityEvent, now = Date.now()): boolean => {
    if (now - windowStart > 60_000) { windowStart = now; count = 0; seen.clear(); }
    const key = [e.kind, e.fn, e.ip ?? '', e.userId ?? '', e.tgId ?? ''].join('|');
    if (count >= perMinute || seen.has(key)) return false;
    count++;
    seen.set(key, now);
    return true;
  };
}

const throttle = createEventThrottle();

/** Запись в security_events. Не бросает исключений и не задерживает ответ дольше одного запроса к базе. */
export async function logSecurityEvent(sb: Sb, e: SecurityEvent): Promise<void> {
  try {
    if (!throttle(e)) return;
    const { error } = await sb.rpc('log_security_event', {
      p_kind: e.kind,
      p_user_id: e.userId ?? null,
      p_tg_id: e.tgId ?? null,
      p_ip: e.ip ?? null,
      p_details: { fn: e.fn, ...(e.details ?? {}) },
    });
    if (error) console.warn('log_security_event failed', error?.message ?? error);
  } catch (err) {
    console.warn('log_security_event failed', err instanceof Error ? err.message : err);
  }
}
