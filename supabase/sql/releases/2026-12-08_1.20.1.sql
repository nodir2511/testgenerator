-- Версия 1.20.1. Требует supabase/sql/site_releases.sql. Повторный запуск безопасен.
-- Применять после выкладки Edge Functions (admin-update-user) и деплоя сайта.
select public.add_site_release('1.20.1','Защита сайта и бота',
  jsonb_build_array(
    jsonb_build_object('kind','fixed','scope','site','min_rank',3,'text','В управлении пользователями свой email теперь только для чтения, а свой пароль меняется через обычную смену пароля — с чужого открытого сеанса их не поменять.')
  ),
  '2026-12-08 00:05:00+05');
