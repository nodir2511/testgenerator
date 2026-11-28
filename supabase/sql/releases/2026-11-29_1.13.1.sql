-- Версия 1.13.1. Требует supabase/sql/site_releases.sql. Повторный запуск безопасен.
-- Применять после деплоя сайта.
select public.add_site_release('1.13.1','Серые отметки на бланке',
  jsonb_build_array(
    jsonb_build_object('kind','fixed','scope','app','min_rank',1,'text','Проверка работ: бледно-серые отметки карандашом больше не пропускаются, а читаются с сомнением.')
  ),
  '2026-11-29 12:00:00+05');
