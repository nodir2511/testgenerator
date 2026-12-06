-- Версия 1.19.1. Требует supabase/sql/site_releases.sql и release_dates_fix.sql. Повторный запуск безопасен.
select public.add_site_release('1.19.1','Верные даты обновлений',
  jsonb_build_array(
    jsonb_build_object('kind','fixed','scope','site','min_rank',1,'text','В «Что нового» у обновлений теперь стоит настоящая дата выхода — раньше у части обновлений была указана дата, которая ещё не наступила.')
  ),
  '2026-12-06 12:00:00+05');
