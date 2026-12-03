-- Автоочистка забытых наборов билетов.
-- Копии вопросов в `ticket_questions.question_snapshot` занимают больше половины базы, а старые наборы почти никто не открывает.
-- Набор удаляется, когда одновременно верно всё:
--   * создан больше `p_days` дней назад (по умолчанию 15);
--   * его не открывали, не скачивали, не отправляли в Telegram и не правили столько же дней (`last_used_at`);
--   * по нему нет запуска «Билеты классу» (`exam_links`: иначе каскадом пропали бы результаты учеников);
--   * по нему нет проверки работ (`omr_checks`);
--   * это не экзамен-кластер (`generation_params.source = 'cluster'`).
-- Скрипт безопасно запускать повторно. Расписание — в `stale_batches_cron.sql` (в тестовой базе нет pg_cron).

-- Когда набор последний раз использовали. Для уже существующих наборов столбец заполняется моментом применения скрипта:
-- истории открытий раньше не было, поэтому все старые наборы получают те же 15 дней отсрочки.
alter table public.ticket_batches add column if not exists last_used_at timestamptz not null default now();

create index if not exists ticket_batches_last_used_idx on public.ticket_batches (last_used_at);

-- Отметка «набор использовали»: вызывает сайт при открытии, скачивании, правке. Пишет не чаще раза в час.
-- Работает только для своего набора (главный админ — для любого), чужой набор молча пропускает.
create or replace function public.touch_ticket_batch(p_batch uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ticket_batches b
     set last_used_at = now()
   where b.id = p_batch
     and b.last_used_at < now() - interval '1 hour'
     and (b.created_by = auth.uid() or public.is_owner());
$$;

revoke all on function public.touch_ticket_batch(uuid) from public, anon;
grant execute on function public.touch_ticket_batch(uuid) to authenticated;

-- Наборы, которые подходят под удаление (для сухого прогона и самой очистки)
create or replace function public.stale_ticket_batches(p_days int default 15)
returns table (id uuid, title text, created_at timestamptz, last_used_at timestamptz, question_rows bigint)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.title, b.created_at, b.last_used_at,
         (select count(*) from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = b.id)
    from public.ticket_batches b
   where b.created_at < now() - make_interval(days => p_days)
     and b.last_used_at < now() - make_interval(days => p_days)
     and coalesce(b.generation_params->>'source', '') <> 'cluster'
     and not exists (select 1 from public.exam_links e where e.batch_id = b.id)
     and not exists (select 1 from public.omr_checks o where o.batch_id = b.id)
$$;

-- Очистка: удаляет не больше `p_limit` наборов за раз (счётчик вопросов в `question_usage` пересчитывает триггер),
-- пишет итог в журнал аудита и возвращает число удалённых наборов.
create or replace function public.cleanup_stale_ticket_batches(p_days int default 15, p_limit int default 200)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
  v_rows bigint;
  v_n int;
begin
  if p_days < 15 then raise exception 'Срок меньше 15 дней не допускается'; end if;

  select array_agg(s.id), coalesce(sum(s.question_rows), 0)
    into v_ids, v_rows
    from (select * from public.stale_ticket_batches(p_days) order by created_at limit p_limit) s;

  if v_ids is null then return 0; end if;

  delete from public.ticket_batches where id = any(v_ids);
  get diagnostics v_n = row_count;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (null, 'stale_batches_cleanup', 'ticket_batches', null,
          jsonb_build_object('deleted_batches', v_n, 'deleted_question_rows', v_rows, 'days', p_days));
  return v_n;
end;
$$;

-- Вызывать может только сервис (pg_cron работает от владельца базы)
revoke all on function public.stale_ticket_batches(int) from public, anon, authenticated;
revoke all on function public.cleanup_stale_ticket_batches(int, int) from public, anon, authenticated;
