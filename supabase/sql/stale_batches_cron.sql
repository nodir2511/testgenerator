-- Ночное расписание автоочистки наборов билетов (функции — в `stale_batches.sql`, его применяют первым).
-- Раз в сутки в 02:40 UTC (07:40 по Душанбе) удаляет забытые наборы старше 15 дней, не больше 200 за запуск.
-- Скрипт безопасно запускать повторно. В SCHEMA_FILES не входит (в тестовой базе нет pg_cron).

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule('stale-batches-cleanup') where exists (select 1 from cron.job where jobname = 'stale-batches-cleanup');
select cron.schedule(
  'stale-batches-cleanup',
  '40 2 * * *',
  $$ select public.cleanup_stale_ticket_batches(15, 200) $$
);
