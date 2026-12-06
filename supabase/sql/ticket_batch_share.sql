-- «Поделиться набором»: автор набора отправляет коллеге копию. Копия — обычный набор получателя
-- (created_by = получатель): он видит её в «Архиве билетов», может скачать, править и запускать классу.
-- В generation_params копии: shared_from (id исходного набора), shared_by, shared_by_name.
-- Копия не расходует лимиты генерации получателя: триггеры лимитов пропускают вставку, пока функция
-- держит флаг транзакции examiner.batch_copy (клиент его поставить не может: set_config через API недоступен).
-- Счётчик question_usage копия увеличивает, как обычный набор (иначе удаление копии уменьшило бы его неверно).
-- Требует generation_limits.sql, security_round5.sql. Повторный запуск безопасен.

create or replace function public.enforce_generation_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p jsonb := coalesce(new.generation_params, '{}'::jsonb);
  tickets int := coalesce((p->>'ticket_count')::int, 1);
  per_ticket int := coalesce((p->>'test_count')::int, 0) + coalesce((p->>'matching_count')::int, 0) + coalesce((p->>'open_count')::int, 0);
  day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Dushanbe') at time zone 'Asia/Dushanbe';
  cfg public.generation_settings;
begin
  if new.created_by is null then
    return new;
  end if;
  -- Копия набора от коллеги (share_ticket_batch): не генерация, лимиты и учёт не трогает
  if current_setting('examiner.batch_copy', true) = 'on' then
    return new;
  end if;
  -- Генерации одного пользователя проверяются по очереди (до конца транзакции)
  perform pg_advisory_xact_lock(hashtextextended('generation:' || new.created_by::text, 0));

  if not exists (select 1 from public.profiles where id = new.created_by and role in ('admin', 'subject_admin')) then
    select * into cfg from public.generation_settings where id;
    if not found then
      cfg.per_day := 5; cfg.cooldown_seconds := 60; cfg.max_tickets := 4; cfg.max_per_ticket := 50;
    end if;
    if tickets > cfg.max_tickets then
      raise exception 'Не больше % билетов за один раз', cfg.max_tickets;
    end if;
    if per_ticket > cfg.max_per_ticket then
      raise exception 'Не больше % вопросов в одном билете', cfg.max_per_ticket;
    end if;
    if cfg.cooldown_seconds > 0 and exists (
      select 1 from public.generation_usage where user_id = new.created_by and created_at > now() - make_interval(secs => cfg.cooldown_seconds)
    ) then
      raise exception 'Генерировать можно не чаще одного раза в % сек. Подождите немного.', cfg.cooldown_seconds;
    end if;
    if (select count(*) from public.generation_usage where user_id = new.created_by and created_at >= day_start) >= cfg.per_day then
      raise exception 'Дневной лимит исчерпан: % генераций в сутки. Попробуйте завтра.', cfg.per_day;
    end if;
  end if;

  insert into public.generation_usage (user_id, batch_id, source, subject_id, params)
  values (new.created_by, new.id, p->>'source', new.subject_id, p);
  return new;
end;
$$;

create or replace function public.guard_ticket_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.ticket_batches;
  cfg public.generation_settings;
  bid uuid;
  tid uuid;
begin
  if auth.uid() is null or public.is_staff() or current_setting('examiner.batch_copy', true) = 'on' then
    return new;
  end if;
  if tg_table_name = 'tickets' then
    bid := new.batch_id;
  else
    tid := new.ticket_id;
    select t.batch_id into bid from public.tickets t where t.id = tid;
  end if;
  select * into b from public.ticket_batches where id = bid;
  if not found or b.created_at < now() - interval '2 minutes' then
    raise exception 'Набор уже сохранён — изменить его нельзя';
  end if;
  select * into cfg from public.generation_settings where id;
  if not found then
    cfg.max_tickets := 4; cfg.max_per_ticket := 50;
  end if;
  if tg_table_name = 'tickets' then
    if (select count(*) from public.tickets where batch_id = bid) >= cfg.max_tickets then
      raise exception 'Не больше % билетов за один раз', cfg.max_tickets;
    end if;
  elsif (select count(*) from public.ticket_questions where ticket_id = tid) >= cfg.max_per_ticket then
    raise exception 'Не больше % вопросов в одном билете', cfg.max_per_ticket;
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_generation_limits() from public, anon, authenticated;
revoke execute on function public.guard_ticket_insert() from public, anon, authenticated;

-- Набор, которым вызывающий вправе делиться: свой (или любой у главного админа), не кластерный
create or replace function public.shareable_batch(p_batch_id uuid)
returns public.ticket_batches
language plpgsql
stable
security definer
set search_path = public
as $$
declare b public.ticket_batches;
begin
  select * into b from public.ticket_batches where id = p_batch_id;
  if not found or public.is_cluster_batch(b.generation_params)
     or (b.created_by is distinct from auth.uid() and not public.is_owner()) then
    raise exception 'Набор не найден';
  end if;
  return b;
end;
$$;
revoke execute on function public.shareable_batch(uuid) from public, anon, authenticated;

-- Кому можно отправить копию: все, кто видит предмет набора (как can_view_subject), кроме себя
create or replace function public.share_targets(p_batch_id uuid)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare b public.ticket_batches;
begin
  b := public.shareable_batch(p_batch_id);
  return query
    select p.id, coalesce(nullif(btrim(p.full_name), ''), p.email)::text as name
      from public.profiles p
     where p.id <> auth.uid()
       and (p.role in ('user', 'admin')
            or (p.role in ('subject_teacher', 'subject_admin')
                and exists (select 1 from public.user_subjects us where us.user_id = p.id and us.subject_id = b.subject_id)))
     order by 2;
end;
$$;

-- Отправить копию набора выбранным коллегам. Возвращает число отправленных копий
-- (тому, у кого копия этого набора уже есть, повторно не отправляется).
create or replace function public.share_ticket_batch(p_batch_id uuid, p_user_ids uuid[])
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.ticket_batches;
  me uuid := auth.uid();
  me_name text;
  target uuid;
  nb uuid;
  ntid uuid;
  tk public.tickets;
  sent int := 0;
begin
  if me is null then raise exception 'Войдите на сайт'; end if;
  b := public.shareable_batch(p_batch_id);
  if coalesce(array_length(p_user_ids, 1), 0) = 0 then raise exception 'Выберите, кому отправить'; end if;
  if array_length(p_user_ids, 1) > 30 then raise exception 'Не больше 30 получателей за раз'; end if;
  if (select count(*) from public.audit_logs
       where user_id = me and action = 'batch_share' and created_at > now() - interval '1 day') >= 50 then
    raise exception 'Сегодня отправлено слишком много наборов. Попробуйте завтра.';
  end if;
  select coalesce(nullif(btrim(full_name), ''), email) into me_name from public.profiles where id = me;

  perform set_config('examiner.batch_copy', 'on', true);
  for target in select distinct u from unnest(p_user_ids) u loop
    if not exists (select 1 from public.share_targets(p_batch_id) t where t.id = target) then
      raise exception 'Этому пользователю набор отправить нельзя';
    end if;
    continue when exists (
      select 1 from public.ticket_batches x
       where x.created_by = target and x.generation_params->>'shared_from' = b.id::text);

    insert into public.ticket_batches (title, subject_id, created_by, generation_params)
    values (b.title, b.subject_id, target,
            coalesce(b.generation_params, '{}'::jsonb)
              || jsonb_build_object('shared_from', b.id, 'shared_by', me, 'shared_by_name', me_name))
    returning id into nb;

    for tk in select * from public.tickets where batch_id = b.id order by ticket_number loop
      insert into public.tickets (batch_id, ticket_number) values (nb, tk.ticket_number) returning id into ntid;
      insert into public.ticket_questions (ticket_id, question_id, order_index, question_snapshot)
      select ntid, tq.question_id, tq.order_index, tq.question_snapshot
        from public.ticket_questions tq where tq.ticket_id = tk.id;
    end loop;

    sent := sent + 1;
  end loop;
  perform set_config('examiner.batch_copy', 'off', true);

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (me, 'batch_share', 'ticket_batches', b.id, jsonb_build_object('to', to_jsonb(p_user_ids), 'sent', sent));
  return sent;
end;
$$;

revoke all on function public.share_targets(uuid) from public, anon;
revoke all on function public.share_ticket_batch(uuid, uuid[]) from public, anon;
grant execute on function public.share_targets(uuid) to authenticated;
grant execute on function public.share_ticket_batch(uuid, uuid[]) to authenticated;
