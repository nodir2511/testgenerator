-- «Своя игра»: список игр закрыт для посторонних. Требует game.sql … game_v6.sql и security_round4.sql. Повторный запуск безопасен.
-- Применить: supabase db query --linked -f supabase/sql/game_v7.sql — ПОСЛЕ выкладки сайта с game_get (старый сайт читает таблицу напрямую).
--
-- Было: политика game_sessions_read (using true) и grant select анониму — любой без входа мог запросить
-- /rest/v1/game_sessions и получить коды всех идущих игр и uuid ведущих.
-- Стало:
--  * таблицу читает только ведущий (свои игры); анониму прав на неё нет;
--  * команды и проектор, знающие код, читают игру через game_get(код) — без host_id;
--  * живые изменения идут через Realtime Broadcast из базы (realtime.send) в открытый канал game:<rt>,
--    где rt — случайный ключ игры: его отдаёт только game_get, по коду канал не угадать.
--    postgres_changes для анонимов больше не работает (RLS), у ведущего — работает, но сайт его не использует.

-- 1. Случайный ключ канала игры (у прежних игр заполняется сразу)
alter table public.game_sessions add column if not exists rt text not null default replace(gen_random_uuid()::text, '-', '');

-- 2. Чтение таблицы: только ведущий, только свои игры
drop policy if exists game_sessions_read on public.game_sessions;
drop policy if exists game_sessions_host_read on public.game_sessions;
create policy game_sessions_host_read on public.game_sessions for select to authenticated
  using (host_id = (select auth.uid()));
revoke all on public.game_sessions from anon;

-- 3. Игра по коду: всё, что нужно экранам, кроме host_id; topic — канал Broadcast
create or replace function public.game_get(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select (to_jsonb(s) - 'host_id' - 'rt') || jsonb_build_object('topic', 'game:' || s.rt)
    from public.game_sessions s where s.code = upper(btrim(p_code))
$$;
revoke execute on function public.game_get(text) from public;
grant execute on function public.game_get(text) to anon, authenticated;

-- 4. Рассылка изменений: строка без host_id и rt; удаление игры — событие delete.
--    Сбой рассылки не должен ломать ход игры: ошибка гасится (экраны подстрахованы опросом раз в 4 с).
create or replace function public.game_sessions_broadcast() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'DELETE' then
      perform realtime.send(jsonb_build_object('code', old.code), 'delete', 'game:' || old.rt, false);
    else
      perform realtime.send(to_jsonb(new) - 'host_id' - 'rt', 'row', 'game:' || new.rt, false);
    end if;
  exception when others then
    raise warning 'game broadcast: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function public.game_sessions_broadcast() from public, anon, authenticated;

drop trigger if exists game_sessions_broadcast on public.game_sessions;
create trigger game_sessions_broadcast after update or delete on public.game_sessions
  for each row execute function public.game_sessions_broadcast();
