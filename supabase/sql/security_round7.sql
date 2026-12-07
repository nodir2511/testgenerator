-- Защита Edge Functions (декабрь 2026): ограничение частоты запросов, журнал событий безопасности,
-- секрет pg_cron из Vault. Применяется после всех остальных файлов; повторный запуск безопасен.
--   npx supabase db query --linked -f supabase/sql/security_round7.sql
--
-- ДО применения (один раз, иначе задания pg_cron получат отказ 403 — рассылка «Что нового» и сводка ошибок
-- просто не уйдут до исправления, ничего не потеряется):
--   1) придумать два случайных значения (например, openssl rand -hex 32) и задать их функциям:
--        npx supabase secrets set RELEASE_NOTIFY_SECRET=<значение 1> ERROR_DIGEST_SECRET=<значение 2> --project-ref ovxrgkyexuudgtqglegk
--   2) положить те же значения в Vault (SQL Editor; в репозиторий значения не попадают):
--        select vault.create_secret('<значение 1>', 'release_notify_secret');
--        select vault.create_secret('<значение 2>', 'error_digest_secret');
--      сменить потом: select vault.update_secret((select id from vault.secrets where name = 'release_notify_secret'), '<новое>');
--
--  1. rate_limits + rate_limit_hit(ключ, окно, предел) — счётчик запросов по окнам фиксированной длины.
--     Вызывают только Edge Functions сервисным ключом (tg-app, tg-exam, send-to-telegram, admin-*).
--  2. security_events + log_security_event(…) — неудачные входы (неверный JWT, не админ, подпись Telegram,
--     секрет вебхука или pg_cron), превышение лимитов, отказ в смене своего пароля/email. Пишут только
--     Edge Functions; читает только главный админ; хранится 180 дней и не больше 100 000 строк.
--     Триггеры prevent_role_escalation / prevent_owner_escalation / protect_profile_fields сюда НЕ пишут:
--     их исключение откатывает всю транзакцию вместе с записью журнала, а dblink/pg_background в проекте нет.
--     Такие попытки видны только в журнале Postgres (Supabase → Logs → Postgres, текст исключения).
--  3. Задания pg_cron release-notify и error-digest шлют заголовок x-cron-secret из Vault.

begin;

-- 1. Ограничение частоты -------------------------------------------------------------------------------

create table if not exists public.rate_limits (
  key          text        not null,
  window_start timestamptz not null,
  hits         int         not null default 0,
  primary key (key, window_start)
);
create index if not exists idx_rate_limits_window on public.rate_limits (window_start);

-- RLS включён, политик и прав у ролей API нет: таблицу видит только security definer функция
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

-- Засчитывает запрос и отвечает, укладывается ли он в предел (true — можно выполнять).
-- Окно фиксированное: начало = время, округлённое вниз до p_window_seconds.
create or replace function public.rate_limit_hit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  w timestamptz;
  n int;
begin
  if p_key is null or length(p_key) not between 1 and 200
     or p_window_seconds is null or p_window_seconds not between 1 and 86400
     or p_max is null or p_max < 1 then
    raise exception 'rate_limit_hit: неверные параметры';
  end if;
  w := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into n;
  -- Прежние окна этого ключа больше не нужны (дёшево: по первичному ключу)
  delete from public.rate_limits where key = p_key and window_start < w;
  -- Изредка — общая уборка ключей, которые больше не приходят (окна не длиннее суток)
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;
  return n <= p_max;
end;
$$;

revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;

-- 2. Журнал событий безопасности -----------------------------------------------------------------------

create table if not exists public.security_events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text        not null check (length(kind) between 1 and 64),
  user_id    uuid,
  tg_id      bigint,
  ip         text        check (ip is null or length(ip) <= 64),
  details    jsonb       not null default '{}'::jsonb
);
create index if not exists idx_security_events_created on public.security_events (created_at);

alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated;
grant select on public.security_events to authenticated;

drop policy if exists security_events_owner_read on public.security_events;
create policy security_events_owner_read on public.security_events
  for select to authenticated
  using ((select public.is_owner()));

-- Запись события. Потолок — 1000 событий одного вида в час (поток мусорных запросов не раздует таблицу);
-- details обрезается до 2000 знаков. Возвращает true, если событие записано.
create or replace function public.log_security_event(
  p_kind text, p_user_id uuid default null, p_tg_id bigint default null, p_ip text default null, p_details jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  d jsonb := coalesce(p_details, '{}'::jsonb);
begin
  if p_kind is null or length(p_kind) not between 1 and 64 then
    raise exception 'log_security_event: неверный вид события';
  end if;
  if not public.rate_limit_hit('secev:' || p_kind, 3600, 1000) then
    return false;
  end if;
  if jsonb_typeof(d) <> 'object' then d := jsonb_build_object('value', d); end if;
  if length(d::text) > 2000 then d := jsonb_build_object('truncated', left(d::text, 2000)); end if;
  insert into public.security_events (kind, user_id, tg_id, ip, details)
  values (p_kind, p_user_id, p_tg_id, left(p_ip, 64), d);
  -- Изредка — уборка (её же раз в сутки вызывает error-digest)
  if random() < 0.01 then perform public.security_cleanup(); end if;
  return true;
end;
$$;

-- Уборка: события старше 180 дней, сверх 100 000 последних строк; окна лимитов старше 2 суток
create or replace function public.security_cleanup()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  edge bigint;
begin
  delete from public.security_events where created_at < now() - interval '180 days';
  select id into edge from public.security_events order by id desc offset 100000 limit 1;
  if edge is not null then delete from public.security_events where id <= edge; end if;
  delete from public.rate_limits where window_start < now() - interval '2 days';
end;
$$;

-- Сводка за последние p_hours часов по видам событий — для суточной сводки error-digest
create or replace function public.security_events_summary(p_hours int default 24)
returns table (kind text, events bigint, users bigint, tg_users bigint, ips bigint, last_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.kind, count(*), count(distinct e.user_id), count(distinct e.tg_id), count(distinct e.ip), max(e.created_at)
    from public.security_events e
   where e.created_at >= now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 24), 24 * 366)))
   group by e.kind
   order by count(*) desc, e.kind;
$$;

-- log_security_event вызывает security_cleanup: функции создаются по порядку, права — после всех
revoke all on function public.log_security_event(text, uuid, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.security_cleanup() from public, anon, authenticated;
revoke all on function public.security_events_summary(int) from public, anon, authenticated;
grant execute on function public.log_security_event(text, uuid, bigint, text, jsonb) to service_role;
grant execute on function public.security_cleanup() to service_role;
grant execute on function public.security_events_summary(int) to service_role;

commit;

-- 3. Задания pg_cron с секретом из Vault (вне транзакции: расширения создаются отдельно) ----------------
-- Значение секрета читается при каждом запуске задания из vault.decrypted_secrets; в тексте задания его нет.
-- Нет записи в Vault — заголовок пустой, функция отвечает 403.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('release-notify') where exists (select 1 from cron.job where jobname = 'release-notify');
select cron.schedule(
  'release-notify',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://ovxrgkyexuudgtqglegk.supabase.co/functions/v1/release-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'release_notify_secret'), '')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.site_releases where notified_at is null);
  $$
);

select cron.unschedule('error-digest') where exists (select 1 from cron.job where jobname = 'error-digest');
select cron.schedule(
  'error-digest',
  '0 3 * * *',
  $$
  select net.http_post(
    url := 'https://ovxrgkyexuudgtqglegk.supabase.co/functions/v1/error-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'error_digest_secret'), '')
    ),
    body := '{}'::jsonb
  );
  $$
);
