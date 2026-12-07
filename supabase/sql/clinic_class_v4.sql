-- Занятия «Приём пациента», версия 4: сервер не принимает невозможные баллы.
-- Раньше clinic_report записывал любые баллы от -300 до 1000 — ординатор мог прислать 1000 за каждый случай
-- и оказаться первым на экране учителя и проекторе. Теперь баллы ограничены пределами случая
-- (таблица clinic_case_limits: максимум и минимум в обычном режиме, в хардкоре — вдвое; хардкор учитывается,
-- только если он разрешён на занятии), а ключ случая должен быть в занятии и в таблице пределов.
-- Пределы заполняет clinic_case_limits.sql (создаёт scripts/gen-clinic-limits.mjs из кода игры).
-- Порядок: этот файл, затем clinic_case_limits.sql (иначе новые занятия не создаются, а отчёты отклоняются).
-- Подпись clinic_report не изменилась — игру переустанавливать не нужно. Повторный запуск безопасен.

create table if not exists public.clinic_case_limits (
  key text primary key,
  max_pts int not null check (max_pts >= 0),
  min_pts int not null check (min_pts <= 0)
);
alter table public.clinic_case_limits enable row level security;
revoke all on public.clinic_case_limits from anon, authenticated;

-- Создать занятие: только случаи, известные серверу
create or replace function public.clinic_create(p_title text, p_keys text[], p_modes text[] default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  c text;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  i int;
  md text[] := coalesce(p_modes, array['norm', 'hard']);
begin
  if not public.is_clinic_teacher() then raise exception 'Нет доступа'; end if;
  if p_keys is null or cardinality(p_keys) = 0 then raise exception 'Выберите хотя бы один случай'; end if;
  if cardinality(p_keys) > 40 then raise exception 'Слишком много случаев'; end if;
  if exists (select 1 from unnest(p_keys) k where not exists (select 1 from public.clinic_case_limits l where l.key = k)) then
    raise exception 'Неизвестный случай: обновите страницу';
  end if;
  if cardinality(md) = 0 or not (md <@ array['norm', 'hard']) then raise exception 'Выберите режим игры'; end if;
  loop
    c := '';
    for i in 1..5 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.clinic_sessions where code = c);
  end loop;
  insert into public.clinic_sessions (code, host_id, title, case_keys, modes)
    values (c, auth.uid(), left(btrim(coalesce(p_title, '')), 80), p_keys, (select array_agg(distinct m order by m) from unnest(md) m));
  return c;
end;
$$;
revoke all on function public.clinic_create(text, text[], text[]) from public, anon;
grant execute on function public.clinic_create(text, text[], text[]) to authenticated;

-- Результат случая от ординатора. Засчитывается первое прохождение; баллы — в пределах случая.
create or replace function public.clinic_report(p_code text, p_n int, p_secret text, p_key text, p_pts int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.clinic_sessions;
  p public.clinic_players;
  lim public.clinic_case_limits;
  mult int;
  pts int;
begin
  select * into s from public.clinic_sessions where code = upper(btrim(p_code));
  if not found then raise exception 'Занятие не найдено'; end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if p_key is null or not (p_key = any (s.case_keys)) then raise exception 'Этого случая нет в занятии'; end if;
  select * into lim from public.clinic_case_limits where key = p_key;
  if not found then raise exception 'Этого случая нет в занятии'; end if;
  select * into p from public.clinic_players where code = s.code and n = p_n and secret = p_secret for update;
  if not found then raise exception 'Вход не подтверждён'; end if;
  if p.results ? p_key then
    return jsonb_build_object('ok', true, 'counted', false, 'score', p.score);
  end if;
  -- В хардкоре игра удваивает итог случая; без хардкора на занятии удвоенных баллов быть не может
  mult := case when 'hard' = any (s.modes) then 2 else 1 end;
  pts := greatest(lim.min_pts * mult, least(lim.max_pts * mult, coalesce(p_pts, 0)));
  update public.clinic_players
     set results = results || jsonb_build_object(p_key, pts), score = score + pts, updated_at = now()
   where code = s.code and n = p_n
   returning score into p.score;
  return jsonb_build_object('ok', true, 'counted', true, 'score', p.score);
end;
$$;
revoke all on function public.clinic_report(text, int, text, text, int) from public;
grant execute on function public.clinic_report(text, int, text, text, int) to anon, authenticated;
