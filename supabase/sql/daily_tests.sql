-- Ежедневные тесты (мини-приложение, раздел «Проверка»): готовые тесты по предмету, разделу и составу группы,
-- варианты 1–4 и их вопросы (со снимком на момент импорта). Повторный запуск безопасен.
-- Читает и пишет только Edge Function tg-app (сервисным ключом): RLS включён, политик нет, доступ с сайта закрыт.
create table if not exists public.daily_tests (
  id              uuid primary key default gen_random_uuid(),
  subject_id      uuid not null references public.subjects(id) on delete cascade,
  group_kind      text not null check (group_kind in ('intensive', 'standard')),
  section         text not null,
  title           text not null,
  order_index     int not null default 0,
  comp            jsonb not null,
  is_active       boolean not null default true,
  import_batch_id uuid references public.import_batches(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (subject_id, group_kind, section, title)
);

drop trigger if exists set_daily_tests_updated_at on public.daily_tests;
create trigger set_daily_tests_updated_at before update on public.daily_tests
  for each row execute function public.handle_updated_at();

-- Время группы интенсива (подпапка «14:00» / «19:00» или «Тест 1» / «Тест 2»); пусто — без подпапки (химия, физика)
alter table public.daily_tests add column if not exists slot text;
alter table public.daily_tests drop constraint if exists daily_tests_subject_id_group_kind_section_title_key;
create unique index if not exists daily_tests_unique_title
  on public.daily_tests (subject_id, group_kind, coalesce(slot, ''), section, title);

create table if not exists public.daily_test_items (
  test_id     uuid not null references public.daily_tests(id) on delete cascade,
  variant     smallint not null check (variant between 1 and 4),
  position    smallint not null check (position >= 1),
  question_id uuid references public.questions(id) on delete set null,
  snapshot    jsonb not null,
  primary key (test_id, variant, position)
);

alter table public.daily_tests enable row level security;
alter table public.daily_test_items enable row level security;
revoke all on public.daily_tests from anon, authenticated;
revoke all on public.daily_test_items from anon, authenticated;

-- Проверки ежедневного теста: какой тест и одна сессия (несколько фото одного теста)
alter table public.omr_checks add column if not exists daily_test_id uuid references public.daily_tests(id) on delete set null;
alter table public.omr_checks add column if not exists daily_session uuid;
create index if not exists idx_omr_checks_user_daily_session on public.omr_checks (user_id, daily_session);
