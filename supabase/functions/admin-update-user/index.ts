// Edge Function: admin-update-user
//
// Позволяет администратору изменить данные пользователя: имя, email, пароль.
// Email и пароль меняются только через service role key.
//
// Права: главный администратор меняет данные любого аккаунта; обычный администратор —
// только свои и тех, кто не администратор. Иначе второй админ мог бы сменить пароль
// главному и войти под ним.
// Если пароль задал администратор (не сам человек), при следующем входе его нужно сменить.
// Свои пароль и email через эту функцию не меняются (только имя): иначе украденная сессия админа без
// повторного входа меняла бы email (без письма-подтверждения) и пароль и забирала аккаунт насовсем.
// Свой пароль сайт меняет через supabase.auth.updateUser (правила проекта Auth), свой email — главный админ
// другому админу или вручную в Supabase. Email, совпадающий с текущим, сменой не считается (форма шлёт его всегда).
//
// Защита: CORS только для сайта (_shared/cors.ts), не больше 60 вызовов за 10 минут от одного админа,
// неудачные входы, отказ в смене своего пароля/email и превышение лимита — в security_events.
// Деплой: supabase functions deploy admin-update-user (использует _shared: при его правке — передеплой)

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';
import { asObject, cleanText, declaredTooLarge, isEmail, isUuid } from '../_shared/validate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Клиент только для журнала ошибок (logServerError): основной создаётся внутри запроса
const logSb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const LIMIT = { windowSec: 600, max: 60 };

// Понятные сообщения вместо внутренних текстов Supabase
function updateErrorText(message: string | undefined): string {
  const m = (message || '').toLowerCase();
  if (m.includes('already') || m.includes('registered') || m.includes('exists')) return 'Этот email уже занят другим пользователем';
  if (m.includes('email') && (m.includes('invalid') || m.includes('format'))) return 'Некорректный email';
  if (m.includes('password')) return 'Пароль не подходит: сделайте его длиннее или сложнее';
  if (m.includes('not found')) return 'Пользователь не найден';
  return 'Не удалось сохранить изменения';
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);
  if (declaredTooLarge(req, 16 * 1024)) return json({ error: 'Слишком большой запрос' }, 413);
  const ip = clientIp(req);

  try {
    const callerToken = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!callerToken) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-update-user', ip, details: { reason: 'no_token' } });
      return json({ error: 'Требуется авторизация' }, 401);
    }

    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

    const { data: callerAuth, error: callerAuthError } = await adminClient.auth.getUser(callerToken);
    if (callerAuthError || !callerAuth?.user) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-update-user', ip });
      return json({ error: 'Недействительная сессия' }, 401);
    }

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('role, is_owner')
      .eq('id', callerAuth.user.id)
      .single();

    if (callerProfile?.role !== 'admin') {
      await logSecurityEvent(logSb, { kind: 'not_admin', fn: 'admin-update-user', ip, userId: callerAuth.user.id, details: { role: callerProfile?.role ?? null } });
      return json({ error: 'Только администратор может изменять данные пользователей' }, 403);
    }
    if (!(await rateLimitOk(adminClient, `admin-update-user:${callerAuth.user.id}`, LIMIT))) {
      await logSecurityEvent(logSb, { kind: 'rate_limited', fn: 'admin-update-user', ip, userId: callerAuth.user.id });
      return json({ error: RATE_LIMITED_TEXT }, 429);
    }

    const body = asObject(await req.json().catch(() => null));
    const userId = body.userId;
    if (!isUuid(userId)) {
      return json({ error: 'Не указан пользователь' }, 400);
    }

    const { data: target } = await adminClient.from('profiles').select('role, is_owner, email').eq('id', userId).maybeSingle();
    if (!target) return json({ error: 'Пользователь не найден' }, 404);
    const self = userId === callerAuth.user.id;
    if (!callerProfile.is_owner && !self && (target.is_owner || target.role === 'admin')) {
      return json({ error: 'Данные администраторов меняет только главный администратор' }, 403);
    }

    const authUpdate: Record<string, unknown> = {};
    const profileUpdate: Record<string, unknown> = {};
    const changed: string[] = [];

    const currentEmail = String((self ? callerAuth.user.email : null) ?? target.email ?? '').trim().toLowerCase();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const wantsEmail = !!email && email !== currentEmail;
    const wantsPassword = typeof body.password === 'string' && body.password.length > 0;
    if (self && (wantsEmail || wantsPassword)) {
      await logSecurityEvent(logSb, {
        kind: 'self_change_refused', fn: 'admin-update-user', ip, userId: callerAuth.user.id,
        details: { email: wantsEmail, password: wantsPassword },
      });
      return json({
        error: wantsPassword
          ? 'Свой пароль через управление пользователями не меняется. Обновите страницу и повторите.'
          : 'Свой email здесь не меняется: его меняет главный администратор.',
      }, 403);
    }

    if (wantsEmail) {
      if (!isEmail(email)) return json({ error: 'Некорректный email' }, 400);
      authUpdate.email = email;
      authUpdate.email_confirm = true;
      profileUpdate.email = email;
      changed.push('email');
    }

    if (wantsPassword) {
      if (body.password.length < 6) {
        return json({ error: 'Пароль должен быть не менее 6 символов' }, 400);
      }
      if (body.password.length > 72) return json({ error: 'Пароль слишком длинный (не более 72 символов)' }, 400);
      authUpdate.password = body.password;
      changed.push('password');
      // Пароль, заданный администратором, человек при входе сменит на свой
      profileUpdate.must_change_password = true;
    }

    if (typeof body.fullName === 'string') {
      const fullName = cleanText(body.fullName, 200);
      authUpdate.user_metadata = { full_name: fullName };
      profileUpdate.full_name = fullName;
      changed.push('full_name');
    }

    if (changed.length === 0) {
      return json({ error: 'Нечего изменять' }, 400);
    }

    if (Object.keys(authUpdate).length > 0) {
      const { error } = await adminClient.auth.admin.updateUserById(userId, authUpdate);
      if (error) {
        console.error('updateUserById', error);
        return json({ error: updateErrorText(error.message) }, 400);
      }
    }

    // Профиль — после смены пароля: база сама снимает флаг смены пароля при новом пароле
    if (Object.keys(profileUpdate).length > 0) {
      const { error } = await adminClient.from('profiles').update(profileUpdate).eq('id', userId);
      if (error) {
        console.error('profiles update', error);
        return json({ error: 'Не удалось сохранить изменения' }, 400);
      }
    }

    // Сменили пароль — привязанные Telegram-чаты отключаем (пользователь привяжет заново с новой сессии)
    if (changed.includes('password')) {
      await adminClient.from('telegram_links').delete().eq('user_id', userId);
    }

    await adminClient.from('audit_logs').insert({
      user_id: callerAuth.user.id,
      action: 'UPDATE_USER',
      entity_type: 'profiles',
      entity_id: userId,
      details: { changed },
    });

    return json({ id: userId, changed });
  } catch (err) {
    console.error('admin-update-user', err);
    await logServerError(logSb, 'admin-update-user', '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
});
