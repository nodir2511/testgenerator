-- Очистка истории запусков pg_cron (cron.job_run_details).
-- release-notify запускается каждую минуту и добавляет ~1440 строк в сутки; без очистки таблица растёт бесконечно.
-- Задание раз в сутки в 02:30 UTC удаляет записи старше 3 дней.
-- Скрипт безопасно запускать повторно. В SCHEMA_FILES не входит (в тестовой базе нет cron.job_run_details).

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule('cron-history-cleanup') where exists (select 1 from cron.job where jobname = 'cron-history-cleanup');
select cron.schedule(
  'cron-history-cleanup',
  '30 2 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '3 days' $$
);
