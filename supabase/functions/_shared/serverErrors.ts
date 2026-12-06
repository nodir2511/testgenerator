// Журнал ошибок серверных функций: пишет в тот же public.client_errors, что и сайт,
// поэтому они попадают в сводку error-digest (там они помечены «сервер»).
// Строка: message «[функция · где] текст», url «fn:функция», app_version 'server'.
// Не пишутся сообщения на русском — это наши проверки и лимиты для человека, а не сбои.
// Ограничения на один экземпляр функции: одинаковая ошибка — не чаще раза в минуту, всего — 10 в минуту.
// Сбой записи молча игнорируется: журнал не должен ломать ответ пользователю.

type Sb = { from: (t: string) => { insert: (row: Record<string, unknown>) => PromiseLike<{ error: unknown }> } };

const PER_MINUTE = 10;
const recent = new Map<string, number>();
let windowStart = 0;
let windowCount = 0;

const errText = (err: unknown): string => {
  if (!err) return '';
  if (typeof err === 'string') return err;
  const e = err as { message?: unknown; code?: unknown; details?: unknown };
  const base = typeof e.message === 'string' ? e.message : String(err);
  const extra = [e.code, e.details].filter((x) => typeof x === 'string' && x).join(' · ');
  return extra ? `${base} (${extra})` : base;
};

/** Стоит ли писать ошибку функции в журнал (чистая проверка, её читают тесты) */
export function isServerReportable(err: unknown): boolean {
  const raw = errText(err).trim();
  if (!raw) return false;
  return !/[а-яё]/i.test(raw);
}

/** Текст строки журнала: «[функция · где] ошибка» */
export function serverErrorMessage(fn: string, where: string, err: unknown): string {
  return `[${where ? `${fn} · ${where}` : fn}] ${errText(err)}`.slice(0, 1000);
}

export async function logServerError(sb: Sb, fn: string, where: string, err: unknown, userId?: string | null): Promise<void> {
  try {
    if (!isServerReportable(err)) return;
    const message = serverErrorMessage(fn, where, err);
    const now = Date.now();
    if (now - windowStart > 60_000) { windowStart = now; windowCount = 0; recent.clear(); }
    if (windowCount >= PER_MINUTE || (recent.get(message) ?? 0) > now - 60_000) return;
    windowCount++;
    recent.set(message, now);
    const stack = err instanceof Error && err.stack ? err.stack.slice(0, 4000) : null;
    const { error } = await sb.from('client_errors').insert({
      message, stack, url: `fn:${fn}`, app_version: 'server', user_id: userId ?? null,
    });
    if (error) console.warn('logServerError', (error as { message?: string }).message ?? error);
  } catch (e) {
    console.warn('logServerError', e instanceof Error ? e.message : e);
  }
}
