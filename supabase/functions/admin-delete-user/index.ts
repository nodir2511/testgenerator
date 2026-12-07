// Edge Function: admin-delete-user
//
// Удаление учётной записи пользователя. Доступно только главному администратору (is_owner).
// Вопросы и билеты, созданные пользователем, остаются (автор становится «неизвестным»),
// привязка Telegram и назначенные предметы удаляются каскадом.
//
// Защита: CORS только для сайта (_shared/cors.ts), не больше 30 вызовов за 10 минут от одного админа,
// неудачные входы и превышение лимита — в security_events (_shared/security.ts).
// Деплой: supabase functions deploy admin-delete-user (использует _shared: при его правке — передеплой)

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';
import { asObject, declaredTooLarge, isUuid } from '../_shared/validate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Клиент только для журнала ошибок (logServerError): основной создаётся внутри запроса
const logSb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const LIMIT = { windowSec: 600, max: 30 };

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);
  if (declaredTooLarge(req, 16 * 1024)) return json({ error: 'Слишком большой запрос' }, 413);
  const ip = clientIp(req);

  try {
    const callerToken = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!callerToken) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-delete-user', ip, details: { reason: 'no_token' } });
      return json({ error: 'Требуется авторизация' }, 401);
    }

    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: callerAuth, error: callerAuthError } = await adminClient.auth.getUser(callerToken);
    if (callerAuthError || !callerAuth?.user) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-delete-user', ip });
      return json({ error: 'Недействительная сессия' }, 401);
    }

    const { data: caller } = await adminClient.from('profiles').select('role, is_owner').eq('id', callerAuth.user.id).single();
    if (caller?.role !== 'admin' || caller?.is_owner !== true) {
      await logSecurityEvent(logSb, { kind: 'not_admin', fn: 'admin-delete-user', ip, userId: callerAuth.user.id, details: { role: caller?.role ?? null } });
      return json({ error: 'Удалять пользователей может только главный администратор' }, 403);
    }
    if (!(await rateLimitOk(adminClient, `admin-delete-user:${callerAuth.user.id}`, LIMIT))) {
      await logSecurityEvent(logSb, { kind: 'rate_limited', fn: 'admin-delete-user', ip, userId: callerAuth.user.id });
      return json({ error: RATE_LIMITED_TEXT }, 429);
    }

    const body = asObject(await req.json().catch(() => null));
    const userId = body.userId;
    if (!isUuid(userId)) return json({ error: 'Не указан пользователь' }, 400);
    if (userId === callerAuth.user.id) return json({ error: 'Нельзя удалить самого себя' }, 400);

    const { data: target } = await adminClient.from('profiles').select('email, role, is_owner').eq('id', userId).maybeSingle();
    if (!target) return json({ error: 'Пользователь не найден' }, 404);
    if (target.is_owner) return json({ error: 'Нельзя удалить главного администратора' }, 400);

    const { error: delError } = await adminClient.auth.admin.deleteUser(userId);
    if (delError) {
      console.error('deleteUser', delError);
      return json({ error: 'Не удалось удалить пользователя' }, 400);
    }

    await adminClient.from('audit_logs').insert({
      user_id: callerAuth.user.id,
      action: 'DELETE_USER',
      entity_type: 'profiles',
      entity_id: userId,
      details: { email: target.email, role: target.role },
    });

    return json({ ok: true, email: target.email });
  } catch (err) {
    console.error('admin-delete-user', err);
    await logServerError(logSb, 'admin-delete-user', '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
});
