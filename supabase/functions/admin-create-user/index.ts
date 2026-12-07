// Edge Function: admin-create-user
//
// Позволяет администратору создать новый аккаунт (email + пароль) без
// потери собственной сессии. Работает через service role key, поэтому
// обязательно выполняется на сервере (Supabase Edge Functions), а не в браузере.
//
// Самостоятельная регистрация закрыта (supabase/sql/security_round3.sql): база создаёт
// аккаунт, только если эта функция заранее записала приглашение на email (account_invites).
// Пароль задаёт администратор, поэтому при первом входе человек обязан сменить его на свой.
//
// Защита: CORS только для сайта (_shared/cors.ts), не больше 30 вызовов за 10 минут от одного админа,
// неудачные входы и превышение лимита — в security_events (_shared/security.ts).
// Деплой: supabase functions deploy admin-create-user (использует _shared: при его правке — передеплой)
// Секреты SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY задаются Supabase автоматически.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';
import { asObject, cleanText, declaredTooLarge, isEmail, isUuidList, oneOf } from '../_shared/validate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Клиент только для журнала ошибок (logServerError): основной создаётся внутри запроса
const logSb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const ROLES = ['user', 'admin', 'subject_teacher', 'subject_admin', 'game_teacher'] as const;
const LIMIT = { windowSec: 600, max: 30 };

// Понятные сообщения вместо внутренних текстов Supabase
function createErrorText(message: string | undefined): string {
  const m = (message || '').toLowerCase();
  if (m.includes('already') || m.includes('registered') || m.includes('exists')) return 'Пользователь с таким email уже есть';
  if (m.includes('email') && (m.includes('invalid') || m.includes('format'))) return 'Некорректный email';
  if (m.includes('password')) return 'Пароль не подходит: сделайте его длиннее или сложнее';
  return 'Не удалось создать пользователя';
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);
  if (declaredTooLarge(req, 64 * 1024)) return json({ error: 'Слишком большой запрос' }, 413);
  const ip = clientIp(req);

  try {
    const callerToken = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!callerToken) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-create-user', ip, details: { reason: 'no_token' } });
      return json({ error: 'Требуется авторизация' }, 401);
    }

    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

    const { data: callerAuth, error: callerAuthError } = await adminClient.auth.getUser(callerToken);
    if (callerAuthError || !callerAuth?.user) {
      await logSecurityEvent(logSb, { kind: 'bad_jwt', fn: 'admin-create-user', ip });
      return json({ error: 'Недействительная сессия' }, 401);
    }

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('role, is_owner')
      .eq('id', callerAuth.user.id)
      .single();

    if (callerProfile?.role !== 'admin') {
      await logSecurityEvent(logSb, { kind: 'not_admin', fn: 'admin-create-user', ip, userId: callerAuth.user.id });
      return json({ error: 'Только администратор может создавать учётные записи' }, 403);
    }
    if (!(await rateLimitOk(adminClient, `admin-create-user:${callerAuth.user.id}`, LIMIT))) {
      await logSecurityEvent(logSb, { kind: 'rate_limited', fn: 'admin-create-user', ip, userId: callerAuth.user.id });
      return json({ error: RATE_LIMITED_TEXT }, 429);
    }

    const body = asObject(await req.json().catch(() => null));
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fullName = cleanText(body.fullName, 200);
    const role = oneOf(body.role, ROLES) ? body.role : 'user';
    const bySubject = role === 'subject_teacher' || role === 'subject_admin';
    if (body.subjectIds !== undefined && !isUuidList(body.subjectIds, 100, true)) return json({ error: 'Некорректный список предметов' }, 400);
    const subjectIds: string[] = bySubject ? [...new Set(body.subjectIds as string[] ?? [])] : [];
    // Любая роль, кроме обычного преподавателя, — только у главного администратора
    if (role !== 'user' && !callerProfile.is_owner) {
      return json({ error: 'Эту роль назначает только главный администратор' }, 403);
    }
    if (bySubject && !subjectIds.length) return json({ error: 'Выберите хотя бы один предмет' }, 400);

    if (!email || !password || password.length < 6) {
      return json({ error: 'Укажите email и пароль (не менее 6 символов)' }, 400);
    }
    if (!isEmail(email)) return json({ error: 'Некорректный email' }, 400);
    if (password.length > 72) return json({ error: 'Пароль слишком длинный (не более 72 символов)' }, 400);

    // Приглашение на 10 минут: без него база не даст создать аккаунт
    const { error: inviteError } = await adminClient
      .from('account_invites')
      .upsert({ email, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
    if (inviteError) {
      console.error('account_invites', inviteError);
      return json({ error: 'Не удалось создать пользователя' }, 500);
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (createError || !created?.user) {
      await adminClient.from('account_invites').delete().eq('email', email);
      console.error('createUser', createError);
      return json({ error: createErrorText(createError?.message) }, 400);
    }

    // Триггер on_auth_user_created уже создал профиль с ролью 'user'.
    // Пароль придумал администратор — при первом входе человек сменит его на свой.
    // Роль не применилась — аккаунт остался бы с ролью 'user' и всем банком: удаляем его и сообщаем об ошибке.
    const { data: roleRows, error: roleErr } = await adminClient.from('profiles')
      .update({ role, must_change_password: true }).eq('id', created.user.id).select('id');
    const { error: subjErr } = !roleErr && bySubject
      ? await adminClient.from('user_subjects').insert(subjectIds.map((subject_id) => ({ user_id: created.user.id, subject_id })))
      : { error: null };
    if (roleErr || !roleRows?.length || subjErr) {
      console.error('role/subjects', roleErr ?? subjErr ?? 'profile row not found');
      await adminClient.auth.admin.deleteUser(created.user.id);
      await adminClient.from('account_invites').delete().eq('email', email);
      return json({ error: 'Не удалось создать пользователя: роль или предметы не сохранились. Повторите попытку.' }, 500);
    }

    await adminClient.from('audit_logs').insert({
      user_id: callerAuth.user.id,
      action: 'CREATE_USER',
      entity_type: 'profiles',
      entity_id: created.user.id,
      details: { email, role, subjectIds },
    });

    return json({ id: created.user.id, email: created.user.email, role });
  } catch (err) {
    console.error('admin-create-user', err);
    await logServerError(logSb, 'admin-create-user', '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
});
