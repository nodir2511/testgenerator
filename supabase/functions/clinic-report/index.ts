// Edge Function: clinic-report
//
// Занятие «Приём пациента»: результат случая ординатора. Игра (public/games/priem-patsienta/class.js) присылает
// не баллы, а журнал приёма: { code, n, secret, key, vi, hard, log, pts }. Функция повторяет журнал тем же движком,
// что и игра (_shared/priemEngine.js — сборка games-src/priem-patsienta/engine.js), и записывает получившиеся баллы
// RPC clinic_report_verified (только сервисный ключ; первый результат случая, пределы clinic_case_limits,
// режим — из разрешённых на занятии). pts от игры не используется: расхождение пишется в security_events.
// Невозможный журнал (неизвестное действие, вариант пациента вне списка, время назад, действие против правил игры,
// не оконченный приём, слишком длинный журнал) — отказ 400 и событие clinic_bad_log.
// Вход ординатора — номер и секрет из clinic_join (аккаунта нет), поэтому --no-verify-jwt.
// Защита: CORS только для сайта (игра открывается с адреса сайта); тело до 16 КБ; лимиты (RPC rate_limit_hit):
// 30 результатов за 10 минут на участника и 600 за 10 минут с одного адреса (класс за одним NAT).
// Деплой:  supabase functions deploy clinic-report --no-verify-jwt (после supabase/sql/clinic_class_v5.sql;
//          после правки случаев или правил: npm run games:build и передеплой этой функции).

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';
import { cleanText, isIntIn } from '../_shared/validate.ts';
import { replayLog } from '../_shared/priemEngine.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const FN = 'clinic-report';
const MAX_BODY = 16 * 1024;
const CODE_RE = /^[A-Z0-9]{4,8}$/;
const PLAYER_LIMIT = { windowSec: 600, max: 30 };
const IP_LIMIT = { windowSec: 600, max: 600 };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Сообщения RPC, которые можно показать ординатору (наши raise exception) */
const USER_ERRORS = /Занятие не найдено|нет в занятии|Вход не подтверждён|Хардкор|Обычный режим/;

async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);
  const ip = clientIp(req);
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) {
      await logSecurityEvent(sb, { kind: 'clinic_bad_log', fn: FN, ip, details: { reason: 'too_large', bytes: raw.length } });
      return json({ error: 'Слишком большой запрос' }, 413);
    }
    let body: any = null;
    try { body = JSON.parse(raw || 'null'); } catch { /* ниже — отказ */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Неверный запрос' }, 400);

    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    const secret = cleanText(body.secret, 100);
    const key = cleanText(body.key, 40);
    if (!CODE_RE.test(code) || !isIntIn(body.n, 1, 100000) || !secret || !key) return json({ error: 'Неверный запрос' }, 400);

    if (!(await rateLimitOk(sb, `${FN}-ip:${ip ?? '-'}`, IP_LIMIT)) || !(await rateLimitOk(sb, `${FN}:${code}:${body.n}`, PLAYER_LIMIT))) {
      await logSecurityEvent(sb, { kind: 'rate_limited', fn: FN, ip, details: { code, n: body.n } });
      return json({ error: RATE_LIMITED_TEXT }, 429);
    }

    // Баллы — только из повтора журнала по правилам игры
    const r = replayLog({ key, vi: body.vi, hard: body.hard, log: body.log });
    if (!r.ok) {
      await logSecurityEvent(sb, { kind: 'clinic_bad_log', fn: FN, ip, details: { code, n: body.n, key, err: r.err, at: r.at ?? null } });
      return json({ error: 'Результат не прошёл проверку: пройдите случай заново (кнопка «Этот случай заново»)' }, 400);
    }
    if (typeof body.pts === 'number' && body.pts !== r.pts) {
      // Игра показала одно, сервер насчитал другое: ошибка в игре или подделка (записываются баллы сервера)
      await logSecurityEvent(sb, { kind: 'clinic_pts_mismatch', fn: FN, ip, details: { code, n: body.n, key, sent: body.pts, pts: r.pts } });
    }

    const { data, error } = await sb.rpc('clinic_report_verified', {
      p_code: code, p_n: body.n, p_secret: secret, p_key: key, p_pts: r.pts, p_hard: body.hard,
    });
    if (error) {
      const msg = String(error.message ?? '');
      if (USER_ERRORS.test(msg)) return json({ error: msg }, 400);
      throw error;
    }
    return json(data);
  } catch (err) {
    console.error(FN, err instanceof Error ? err.message : err);
    await logServerError(sb, FN, '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
}

Deno.serve(async (req) => {
  const cors = corsFor(req, { maxAge: 600 });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});
