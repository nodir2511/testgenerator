// Отчёты об ошибках интерфейса в журнал public.client_errors (RPC report_client_error, см. supabase/sql/client_errors.sql).
// Здесь — общая часть без клиента базы: сайт отправляет через supabase.rpc (errorReporter.ts), лёгкий вход /tg —
// обычным запросом (errorReporterLite.ts), чтобы страница ученика не докачивала клиент базы ради отчётов.
// Ограничения: не больше 5 разных ошибок за сеанс, одинаковые не повторяются, сбой отправки молча игнорируется.

export interface ErrorReport {
  p_message: string;
  p_stack: string | null;
  p_url: string | null;
  p_version: string | null;
}

export type ErrorSender = (report: ErrorReport) => Promise<unknown>;

const MAX_PER_SESSION = 5;

// Шум, который не является ошибкой сайта
const IGNORED = [/ResizeObserver loop/i, /Script error\.?$/i, /Loading chunk .* failed/i, /Failed to fetch dynamically imported module/i];

export function createErrorReporter(send: ErrorSender, opts: { path: () => string; version: string | null }) {
  const seen = new Set<string>();
  const reportError = (err: unknown, context = ''): void => {
    try {
      if (seen.size >= MAX_PER_SESSION) return;
      const e = err as { message?: string; stack?: string; details?: string; code?: string } | string | null;
      const base = (typeof e === 'string' ? e : e?.message) || 'Неизвестная ошибка';
      // У ошибок базы код и подробности объясняют больше, чем сам текст
      const extra = typeof e === 'object' && e ? [e.code, e.details].filter(Boolean).join(' · ') : '';
      const message = extra ? `${base} (${extra})` : base;
      if (IGNORED.some((re) => re.test(message))) return;
      const key = message.slice(0, 200);
      if (seen.has(key)) return;
      seen.add(key);
      const stack = typeof e === 'object' && e ? e.stack : undefined;
      void send({
        p_message: context ? `[${context}] ${message}` : message,
        p_stack: stack ?? null,
        p_url: opts.path(),
        p_version: opts.version,
      }).then(() => undefined, () => undefined);
    } catch {
      /* отчёт об ошибке не должен сам ронять сайт */
    }
  };
  return { reportError };
}

/** Отправка без клиента базы: тот же RPC обычным POST с ключом anon (функция разрешена anon) */
export const restErrorSender = (url: string, anonKey: string, fetchFn: typeof fetch = fetch): ErrorSender =>
  (report) => fetchFn(`${url}/rest/v1/rpc/report_client_error`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
    keepalive: true,
  });

export const appVersion = (): string | null => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : null);
