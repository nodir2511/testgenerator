-- Проверка безопасности 7 декабря 2026: точечные исправления доступа.
-- Применяется после всех остальных файлов; повторный запуск безопасен.
--   npx supabase db query --linked -f supabase/sql/security_round6.sql

-- 1. Замена вопросов в наборе: удалённый вопрос подставить нельзя (раньше проверялся только предмет,
--    и админ по предметам мог вставить вопрос из корзины), а служебные поля копии «Поделиться»
--    (shared_from, shared_by, shared_by_name) и источник набора (source) берутся из прежних параметров —
--    автор не может их подделать через p_params.
create or replace function public.update_batch_questions(p_batch_id uuid, p_changes jsonb, p_params jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.ticket_batches; c jsonb; n int := 0; cnt int; qid uuid;
  locked constant text[] := array['shared_from', 'shared_by', 'shared_by_name', 'source'];
  k text; params jsonb;
begin
  select * into b from public.ticket_batches where id = p_batch_id for update;
  if not found then raise exception 'Набор билетов не найден'; end if;
  if b.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Менять набор может только его автор';
  end if;
  if public.is_cluster_batch(b.generation_params) then
    raise exception 'Партии экзамена-кластера менять нельзя';
  end if;
  -- Набор уже запускали классу (даже закрыто): снимки лежат под теми же id, что в ответах учеников и статистике
  if to_regclass('public.exam_links') is not null and exists (select 1 from public.exam_links where batch_id = p_batch_id) then
    raise exception 'У набора есть запуск классу — менять вопросы нельзя. Сделайте копию набора.';
  end if;
  if p_params is not null and (jsonb_typeof(p_params) <> 'object' or public.is_cluster_batch(p_params)) then
    raise exception 'Неверные параметры набора';
  end if;
  for c in select value from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    qid := nullif(c->>'question_id', '')::uuid;
    if jsonb_typeof(c->'question_snapshot') is distinct from 'object' then
      raise exception 'Неверный снимок вопроса';
    end if;
    if qid is not null and not exists (
      select 1 from public.questions q
       where q.id = qid and not q.is_deleted and public.can_view_subject(q.subject_id)
    ) then
      raise exception 'Вопрос недоступен';
    end if;
    update public.ticket_questions tq
       set question_id = qid, question_snapshot = c->'question_snapshot'
     where tq.id = (c->>'ticket_question_id')::uuid
       and tq.ticket_id in (select t.id from public.tickets t where t.batch_id = p_batch_id);
    get diagnostics cnt = row_count;
    if cnt = 0 then raise exception 'Вопрос билета не найден в этом наборе'; end if;
    n := n + 1;
  end loop;
  if p_params is not null then
    params := p_params;
    foreach k in array locked loop
      params := params - k;
      if b.generation_params ? k then
        params := params || jsonb_build_object(k, b.generation_params->k);
      end if;
    end loop;
    update public.ticket_batches set generation_params = params where id = p_batch_id;
  end if;
  return jsonb_build_object('updated', n);
end;
$$;
revoke all on function public.update_batch_questions(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_batch_questions(uuid, jsonb, jsonb) to authenticated;

-- 2. Журнал ошибок интерфейса: у отправителей без входа свой потолок (2000 строк). Раньше посторонний
--    за сутки-другие мог забить общий потолок в 20000 строк, и ошибки настоящих пользователей
--    переставали записываться.
--    Это итоговое определение функции: срок хранения и лимиты меняйте здесь.
create or replace function public.report_client_error(p_message text, p_stack text default null, p_url text default null, p_version text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(btrim(p_message), '') = '' then return; end if;
  if auth.uid() is null then
    if (select count(*) from public.client_errors where user_id is null and created_at > now() - interval '1 minute') >= 10 then return; end if;
    if (select count(*) from public.client_errors where user_id is null) >= 2000 then return; end if;
  elsif (select count(*) from public.client_errors where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    return;
  end if;
  if (select count(*) from public.client_errors) >= 20000 then return; end if;
  insert into public.client_errors (user_id, message, stack, url, app_version)
  values (auth.uid(), left(p_message, 1000), left(p_stack, 4000), left(p_url, 500), left(p_version, 32));
  -- Хранить не дольше 400 дней: по журналу строится годовая сводка ошибок (error-digest).
  delete from public.client_errors where created_at < now() - interval '400 days';
end;
$$;
revoke all on function public.report_client_error(text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text) to anon, authenticated;

-- 3. Функции ведущего «Своей игры»: выдавались только authenticated, но право PUBLIC по умолчанию
--    оставалось, и аноним мог их вызывать (внутри всё равно проверка ведущего). Закрываем явно.
revoke execute on function public.game_create() from public, anon;
revoke execute on function public.game_buzz_drop(text, int) from public, anon;
revoke execute on function public.game_buzz_clear(text) from public, anon;
revoke execute on function public.game_rename(text, int, text) from public, anon;
revoke execute on function public.game_remove_team(text, int) from public, anon;
revoke execute on function public.game_bids_get(text) from public, anon;
revoke execute on function public.game_team_pins(text) from public, anon;
grant execute on function public.game_create() to authenticated;
grant execute on function public.game_buzz_drop(text, int) to authenticated;
grant execute on function public.game_buzz_clear(text) to authenticated;
grant execute on function public.game_rename(text, int, text) to authenticated;
grant execute on function public.game_remove_team(text, int) to authenticated;
grant execute on function public.game_bids_get(text) to authenticated;
grant execute on function public.game_team_pins(text) to authenticated;
