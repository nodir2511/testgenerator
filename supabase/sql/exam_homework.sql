-- «Домашка» в «Билетах классу» (декабрь 2026): запуск набора по расписанию, без зала ожидания и общего «Начать».
-- Преподаватель задаёт срок — окно, в которое можно НАЧАТЬ билет (opens_at .. starts_until, не длиннее 24 часов,
-- начало не позже чем через 7 дней), время на билет (duration_min, 5..45) и правила (away_strict, no_back, phone_only).
-- Каждый ученик начинает сам («Начать билет»): started_at = нажатие, deadline_at = started_at + duration_min — полная
-- длительность, даже если она выходит за конец срока. Поэтому closes_at = starts_until + duration_min.
-- Проверки «попытка идёт» для обоих режимов — exam_attempt_begin_at / exam_attempt_end_at в exam_links.sql
-- (там же поле exam_links.mode: 'class' | 'homework').
--
--  1. exam_links: срок домашки (opens_at, starts_until), выдача итогов (results_sent_at) и напоминаний
--     (remind_open_at, remind_close_at). Отметки ставит tg-exam сервисным ключом атомарно ДО рассылки
--     (update … where results_sent_at is null returning) — повторная рассылка невозможна.
--  2. exam_invites — приглашённые преподавателем (source 'invited', пишет tg-exam: invite_send) и записавшиеся
--     по ссылке до начала срока (source 'registered', пишет tg-exam: register). Это список «не начинал» на доске
--     и адресаты напоминаний. Читает автор запуска или главный админ (как exam_attempts); пишет только сервисный ключ.
--  3. Функции для сайта: exam_homework_create (запуск домашки), exam_homework_extend (продлить срок),
--     exam_past_students (все прошлые ученики преподавателя для приглашений). Закрыть досрочно — exam_link_close.
--  4. Задание pg_cron exam-homework-tick раз в минуту вызывает tg-exam {"action":"homework_tick"} (напоминания
--     и выдача итогов), только если есть домашка с невыданными итогами, у которой срок начался или вот-вот начнётся.
--
-- Запускать после exam_links.sql. Требует задеплоенной tg-exam с действием homework_tick и секрета
-- release_notify_secret в Vault (= RELEASE_NOTIFY_SECRET функций; настройка — в шапке security_round7.sql).
-- Повторный запуск безопасен.
-- Применить: supabase db query --linked -f supabase/sql/exam_homework.sql

begin;

-- 1. Поля домашки у запуска -------------------------------------------------------------------------------------

-- opens_at — начало срока (с него можно нажать «Начать билет»); starts_until — конец срока (начать можно, пока
-- now < starts_until). У «В классе» оба пусты.
alter table public.exam_links add column if not exists opens_at timestamptz;
alter table public.exam_links add column if not exists starts_until timestamptz;
-- Когда выданы итоги (баллы и разбор разосланы ученикам). До этого tg-exam не отдаёт ученику ни балл, ни разбор.
alter table public.exam_links add column if not exists results_sent_at timestamptz;
-- Когда разосланы напоминания «домашка открылась» и «скоро конец срока».
alter table public.exam_links add column if not exists remind_open_at timestamptz;
alter table public.exam_links add column if not exists remind_close_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_links_homework_check' and conrelid = 'public.exam_links'::regclass) then
    alter table public.exam_links add constraint exam_links_homework_check
      check (mode <> 'homework' or (opens_at is not null and starts_until is not null and starts_until > opens_at));
  end if;
end $$;

-- Для задания pg_cron: домашки с невыданными итогами
create index if not exists exam_links_homework_due_idx on public.exam_links (opens_at)
  where mode = 'homework' and results_sent_at is null;

-- 2. Приглашения и записи -----------------------------------------------------------------------------------------

-- Одна строка на ученика (аккаунт Telegram) в запуске. student_name и lang — для подстановки на странице билета
-- и для языка сообщений бота. source 'invited' не понижается до 'registered' (это решает tg-exam).
create table if not exists public.exam_invites (
  code text not null references public.exam_links(code) on delete cascade,
  tg_user_id bigint not null,
  student_name text not null,
  lang text not null default 'ru' check (lang in ('ru', 'tg')),
  source text not null check (source in ('invited', 'registered')),
  created_at timestamptz not null default now(),
  primary key (code, tg_user_id)
);

alter table public.exam_invites enable row level security;

revoke all on public.exam_invites from public, anon, authenticated;
grant select on public.exam_invites to authenticated;

drop policy if exists "Просмотр приглашений своих запусков" on public.exam_invites;
create policy "Просмотр приглашений своих запусков" on public.exam_invites
  for select to authenticated
  using (exists (
    select 1 from public.exam_links l
    where l.code = exam_invites.code
      and (l.created_by = (select auth.uid()) or (select public.is_owner()))
  ));

-- 3. Функции для сайта ---------------------------------------------------------------------------------------------

-- Запустить домашку: автор набора или главный админ, набор не кластерный (проверки и код — exam_link_insert).
-- Начало в прошлом считается «сейчас»; конец позже начала, срок не длиннее 24 часов, начало не позже чем через 7 дней;
-- время на билет 5..45 минут. Ссылка закрывается, когда кончится последний возможный билет: starts_until + минуты.
-- По умолчанию правило о выходах включено, «без возврата» и «только с телефона» выключены.
create or replace function public.exam_homework_create(
  p_batch_id uuid,
  p_opens_at timestamptz,
  p_starts_until timestamptz,
  p_minutes int,
  p_away_strict boolean default true,
  p_no_back boolean default false,
  p_phone_only boolean default false
)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_open timestamptz;
  r public.exam_links;
begin
  if p_minutes is null or p_minutes < 5 or p_minutes > 45 then
    raise exception 'Время на билет — от 5 до 45 минут';
  end if;
  if p_opens_at is null or p_starts_until is null then
    raise exception 'Укажите начало и конец срока';
  end if;
  v_open := greatest(p_opens_at, now()); -- начало в прошлом = сейчас
  if v_open > now() + interval '7 days' then
    raise exception 'Начало срока — не позже чем через 7 дней';
  end if;
  if p_starts_until <= v_open then
    raise exception 'Конец срока должен быть позже начала';
  end if;
  if p_starts_until - v_open > interval '24 hours' then
    raise exception 'Срок — не длиннее 24 часов';
  end if;

  r := public.exam_link_insert(p_batch_id, p_starts_until + make_interval(mins => p_minutes));
  update public.exam_links
     set mode = 'homework',
         opens_at = v_open,
         starts_until = p_starts_until,
         duration_min = p_minutes,
         away_strict = coalesce(p_away_strict, true),
         no_back = coalesce(p_no_back, false),
         phone_only = coalesce(p_phone_only, false)
   where code = r.code
  returning * into r;
  return r;
end;
$$;

-- Продлить срок домашки: автор запуска или главный админ, пока запуск не закрыт и итоги не выданы.
-- Новый конец — позже нынешнего и позже «сейчас», срок от начала не длиннее 24 часов; closes_at пересчитывается.
-- Напоминание «скоро конец», если уже ушло, повторно не шлётся (remind_close_at не сбрасывается).
create or replace function public.exam_homework_extend(p_code text, p_starts_until timestamptz)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.exam_links;
begin
  select * into l from public.exam_links where code = p_code for update;
  if not found then raise exception 'Запуск не найден'; end if;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Продлить срок может только автор запуска';
  end if;
  if l.mode <> 'homework' then raise exception 'Продлить срок можно только у домашки'; end if;
  if l.closed_at is not null then raise exception 'Запуск закрыт'; end if;
  if l.results_sent_at is not null then raise exception 'Итоги уже выданы — продлить срок нельзя'; end if;
  if p_starts_until is null or p_starts_until <= l.starts_until then
    raise exception 'Новый конец срока должен быть позже нынешнего';
  end if;
  if p_starts_until <= now() then raise exception 'Новый конец срока уже прошёл'; end if;
  if p_starts_until > l.opens_at + interval '24 hours' then
    raise exception 'Срок — не длиннее 24 часов от начала';
  end if;
  update public.exam_links
     set starts_until = p_starts_until,
         closes_at = p_starts_until + make_interval(mins => l.duration_min)
   where code = p_code
  returning * into l;
  return l;
end;
$$;

-- Все, кто раньше решал билеты в запусках этого преподавателя (оба режима): одна строка на аккаунт Telegram, имя и
-- язык — из самой свежей попытки, last_at — её начало. Берутся 1000 самых недавних, сортировка по имени.
-- Только свои запуски (created_by = auth.uid()), в том числе у главного админа.
create or replace function public.exam_past_students()
returns table(tg_user_id bigint, student_name text, lang text, last_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select t.tg_user_id, t.student_name, t.lang, t.last_at
    from (
      select s.tg_user_id, s.student_name, s.lang, s.last_at
        from (
          select distinct on (a.tg_user_id) a.tg_user_id, a.student_name, a.lang, a.started_at as last_at
            from public.exam_attempts a
            join public.exam_links l on l.code = a.code
           where l.created_by = (select auth.uid())
           order by a.tg_user_id, a.started_at desc
        ) s
       order by s.last_at desc
       limit 1000
    ) t
   order by lower(t.student_name), t.tg_user_id;
$$;

revoke all on function public.exam_homework_create(uuid, timestamptz, timestamptz, int, boolean, boolean, boolean) from public, anon;
grant execute on function public.exam_homework_create(uuid, timestamptz, timestamptz, int, boolean, boolean, boolean) to authenticated;
revoke all on function public.exam_homework_extend(text, timestamptz) from public, anon;
grant execute on function public.exam_homework_extend(text, timestamptz) to authenticated;
revoke all on function public.exam_past_students() from public, anon;
grant execute on function public.exam_past_students() to authenticated;

commit;

-- 4. Расписание (вне транзакции: расширения создаются отдельно) -------------------------------------------------

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Раз в минуту: tg-exam {"action":"homework_tick"} — напоминания «открылась» / «скоро конец» и выдача итогов.
-- Заголовок x-cron-secret — из Vault (release_notify_secret), тот же, что у release-notify; без него tg-exam отвечает 403.
-- Вызов только если есть домашка с невыданными итогами, у которой срок начался или начнётся в ближайшую минуту.
select cron.unschedule('exam-homework-tick') where exists (select 1 from cron.job where jobname = 'exam-homework-tick');
select cron.schedule(
  'exam-homework-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://ovxrgkyexuudgtqglegk.supabase.co/functions/v1/tg-exam',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'release_notify_secret'), '')
    ),
    body := '{"action":"homework_tick"}'::jsonb
  )
  where exists (
    select 1 from public.exam_links
     where mode = 'homework'
       and results_sent_at is null
       and opens_at <= now() + interval '1 minute'
  );
  $$
);
