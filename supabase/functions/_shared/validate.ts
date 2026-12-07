// Проверка входных данных Edge Functions: типы, длина, перечисления. Модуль без импортов —
// его напрямую проверяют тесты (tests/edgeSecurity.test.ts). Сообщения об ошибках пишет сама функция.

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** id строки базы (uuid) */
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/** Непустой список uuid не длиннее max (пустой — только если allowEmpty) */
export const isUuidList = (v: unknown, max: number, allowEmpty = false): v is string[] =>
  Array.isArray(v) && v.length <= max && (allowEmpty || v.length > 0) && v.every(isUuid);

/** Целое в диапазоне [min, max] */
export const isIntIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Значение из перечисления */
export const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

/** Строка без управляющих символов, обрезанная до max знаков; не строка — '' */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** Email: одна «@», точка в домене, без пробелов, до 254 знаков */
export const isEmail = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** Тело запроса больше limit байт по заголовку Content-Length (тело без заголовка проверяет сама функция) */
export function declaredTooLarge(req: Request, limit: number): boolean {
  const n = Number(req.headers.get('content-length'));
  return Number.isFinite(n) && n > limit;
}

/** JSON-объект из тела (не объект, массив или ошибка разбора — пустой объект) */
// deno-lint-ignore no-explicit-any
export function asObject(v: unknown): Record<string, any> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
