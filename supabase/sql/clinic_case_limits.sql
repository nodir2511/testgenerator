-- Создано scripts/gen-clinic-limits.mjs из games-src/priem-patsienta/engine.js — не правьте вручную.
-- Пределы баллов за случай «Приёма пациента» в обычном режиме (в хардкоре вдвое больше), см. clinic_class_v4.sql.
-- Изменили случаи в игре — выполните npm run clinic:limits и примените этот файл. Повторный запуск безопасен.

create table if not exists public.clinic_case_limits (
  key text primary key,
  max_pts int not null check (max_pts >= 0),
  min_pts int not null check (min_pts <= 0)
);
alter table public.clinic_case_limits enable row level security;
revoke all on public.clinic_case_limits from anon, authenticated;

insert into public.clinic_case_limits (key, max_pts, min_pts) values
  ('hp', 200, -60),
  ('nsaid', 190, -50),
  ('bleed', 200, -70),
  ('perf', 200, -75),
  ('twin', 180, -55),
  ('graves', 270, -50),
  ('subac', 230, -45),
  ('ait', 240, -45),
  ('afib', 260, -45),
  ('relapse', 240, -40),
  ('storm', 290, -60),
  ('hypo1', 330, -110),
  ('hypo2', 350, -105),
  ('hypo3', 340, -105),
  ('kalm', 230, -50),
  ('kalm2', 240, -50),
  ('klin', 220, -55)
on conflict (key) do update set max_pts = excluded.max_pts, min_pts = excluded.min_pts;
