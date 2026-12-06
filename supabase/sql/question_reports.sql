-- Сообщения об ошибках в вопросах («Сообщить об ошибке»).
-- Пишут: преподаватели с сайта (банк вопросов, предпросмотр билета) — RPC report_question;
--        ученики из разбора «Билетов классу» — Edge Function tg-exam (сервисный ключ, source = 'exam').
-- Читают и закрывают: те, кто правит предмет вопроса (can_manage_subject: admin, subject_admin своего предмета).
-- Повторный запуск безопасен.

create table if not exists public.question_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  question_id uuid not null references public.questions(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  source text not null check (source in ('bank', 'ticket', 'exam')),
  message text not null check (char_length(message) between 3 and 1000),
  reporter_id uuid references auth.users(id) on delete set null,
  reporter_name text,
  exam_code text,
  tg_user_id bigint,
  status text not null default 'open' check (status in ('open', 'fixed', 'rejected')),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz
);

create index if not exists idx_question_reports_subject on public.question_reports (subject_id, status, created_at desc);
create index if not exists idx_question_reports_question on public.question_reports (question_id);
create index if not exists idx_question_reports_reporter on public.question_reports (reporter_id, created_at desc);

alter table public.question_reports enable row level security;
revoke all on public.question_reports from anon, authenticated;
grant select on public.question_reports to authenticated;

drop policy if exists "Сообщения об ошибках: чтение" on public.question_reports;
create policy "Сообщения об ошибках: чтение" on public.question_reports
  for select to authenticated using (public.can_manage_subject(subject_id));

-- Сообщить об ошибке (сайт). Своё открытое сообщение о том же вопросе дополняется, а не дублируется.
create or replace function public.report_question(p_question_id uuid, p_message text, p_source text default 'bank')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  msg text := btrim(coalesce(p_message, ''));
  sid uuid;
  rid uuid;
  who text;
begin
  if uid is null then raise exception 'Войдите на сайт'; end if;
  if p_source not in ('bank', 'ticket') then raise exception 'Неверный источник сообщения'; end if;
  if char_length(msg) < 3 then raise exception 'Опишите ошибку (хотя бы несколько слов)'; end if;
  if char_length(msg) > 1000 then raise exception 'Слишком длинное сообщение (не больше 1000 знаков)'; end if;
  if not public.can_view_question(p_question_id) then raise exception 'Вопрос не найден'; end if;

  select id into rid from public.question_reports
   where reporter_id = uid and question_id = p_question_id and status = 'open'
   limit 1;
  if rid is not null then
    update public.question_reports
       set message = left(message || E'\n— ' || msg, 1000), created_at = now()
     where id = rid;
    return rid;
  end if;

  if (select count(*) from public.question_reports where reporter_id = uid and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Сегодня отправлено слишком много сообщений. Попробуйте завтра.';
  end if;

  select subject_id into sid from public.questions where id = p_question_id;
  select coalesce(nullif(btrim(full_name), ''), email) into who from public.profiles where id = uid;

  insert into public.question_reports (question_id, subject_id, source, message, reporter_id, reporter_name)
  values (p_question_id, sid, p_source, msg, uid, who)
  returning id into rid;
  return rid;
end;
$$;

-- Закрыть или вернуть сообщение: open | fixed (исправлено) | rejected (не ошибка)
create or replace function public.resolve_question_report(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
begin
  if p_status not in ('open', 'fixed', 'rejected') then raise exception 'Неверное состояние'; end if;
  select subject_id into sid from public.question_reports where id = p_id;
  if not found or not public.can_manage_subject(sid) then raise exception 'Сообщение не найдено'; end if;
  update public.question_reports
     set status = p_status,
         resolved_by = case when p_status = 'open' then null else auth.uid() end,
         resolved_at = case when p_status = 'open' then null else now() end
   where id = p_id;
end;
$$;

revoke all on function public.report_question(uuid, text, text) from public, anon;
revoke all on function public.resolve_question_report(uuid, text) from public, anon;
grant execute on function public.report_question(uuid, text, text) to authenticated;
grant execute on function public.resolve_question_report(uuid, text) to authenticated;
