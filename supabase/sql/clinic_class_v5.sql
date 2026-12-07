-- Занятия «Приём пациента», версия 5: баллы считает сервер.
-- Игра присылает не баллы, а журнал приёма (вопросы, осмотр, анализы, диагноз, назначения, решения по событиям,
-- повторный визит, вариант пациента, режим). Edge Function clinic-report повторяет журнал тем же движком, что и игра
-- (supabase/functions/_shared/priemEngine.js), и записывает получившиеся баллы этой функцией — её вызывает
-- только сервисный ключ функции. Пределы clinic_case_limits остаются второй линией защиты.
-- Порядок выкладки (docs/ARCHITECTURE.md, раздел 13): этот файл → clinic-report → игра (сайт) →
-- clinic_report_lock.sql (старый clinic_report закрывается, когда открытые вкладки старой игры доиграют).
-- Повторный запуск безопасен.

create or replace function public.clinic_report_verified(p_code text, p_n int, p_secret text, p_key text, p_pts int, p_hard boolean)
returns jsonb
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
  -- Режим приходит из журнала; хардкор — только если учитель его разрешил
  if coalesce(p_hard, false) and not ('hard' = any (s.modes)) then raise exception 'Хардкор на этом занятии не разрешён'; end if;
  if not coalesce(p_hard, false) and not ('norm' = any (s.modes)) then raise exception 'Обычный режим на этом занятии не разрешён'; end if;
  select * into p from public.clinic_players where code = s.code and n = p_n and secret = p_secret for update;
  if not found then raise exception 'Вход не подтверждён'; end if;
  if p.results ? p_key then
    return jsonb_build_object('ok', true, 'counted', false, 'score', p.score);
  end if;
  mult := case when coalesce(p_hard, false) then 2 else 1 end;
  pts := greatest(lim.min_pts * mult, least(lim.max_pts * mult, coalesce(p_pts, 0)));
  update public.clinic_players
     set results = results || jsonb_build_object(p_key, pts), score = score + pts, updated_at = now()
   where code = s.code and n = p_n
   returning score into p.score;
  return jsonb_build_object('ok', true, 'counted', true, 'score', p.score, 'pts', pts);
end;
$$;
revoke all on function public.clinic_report_verified(text, int, text, text, int, boolean) from public, anon, authenticated;
grant execute on function public.clinic_report_verified(text, int, text, text, int, boolean) to service_role;
