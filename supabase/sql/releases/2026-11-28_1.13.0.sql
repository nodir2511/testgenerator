-- Версия 1.13.0. Требует supabase/sql/site_releases.sql. Повторный запуск безопасен.
-- Применять после деплоя сайта.
select public.add_site_release('1.13.0','Рукописные цифры читаются точнее',
  jsonb_build_array(
    jsonb_build_object('kind','improved','scope','app','min_rank',1,'text','Проверка работ: рукописные цифры в открытых ответах читаются заметно точнее.')
  ),
  '2026-11-28 20:00:00+05');
