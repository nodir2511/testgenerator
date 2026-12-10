-- Билеты классу в Telegram: запуск набора (exam_links) и попытки учеников (exam_attempts).
-- Преподаватель запускает свой набор билетов -> получает 6-значный код; ученики проходят билет в боте.
-- Запись идёт только через функции exam_link_create / exam_link_close и сервисный ключ (бот);
-- ответы и сдачу попытки tg-exam пишет функциями exam_attempt_save / exam_attempt_close (только service_role);
-- из приложения таблицы можно только читать: свой запуск (created_by = auth.uid()) или всё — главный админ.
-- Ученики попытки через RLS не читают никогда (только сервисный ключ). У anon прав нет.
-- Кластерные наборы (generation_params.source = 'cluster') классу запускать нельзя.
-- Набор с запуском менять нельзя: update_batch_questions отказывает (см. update_batch_questions.sql и security_round5.sql).
-- Сессия: ученики заходят в «зал ожидания», автор нажимает «Начать» (exam_session_start) — у всех общий старт
-- (session_start_at) и общий срок (session_start_at + duration_min). Вариант до старта может сменить автор.
-- Режим «Домашка» (mode = 'homework'): общей сессии нет, у каждой попытки свой срок — с нажатия «Начать билет»
-- (started_at) до deadline_at. Когда попытка «идёт», решают exam_attempt_begin_at / exam_attempt_end_at.
-- Поля срока домашки, приглашения и функции домашки — в exam_homework.sql (запускать после этого файла).
-- Повторный запуск безопасен.
-- Применить: supabase db query --linked -f supabase/sql/exam_links.sql

create table if not exists public.exam_links (
  code text primary key,
  batch_id uuid not null references public.ticket_batches(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  closes_at timestamptz not null,
  closed_at timestamptz,
  duration_min int not null default 30,
  review_sent_at timestamptz
);

create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.exam_links(code) on delete cascade,
  tg_user_id bigint not null,
  tg_username text,
  tg_name text,
  student_name text not null,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  started_at timestamptz not null default now(),
  deadline_at timestamptz,
  finished_at timestamptz,
  answers jsonb not null default '{}',
  score int,
  max_score int,
  unique (code, tg_user_id)
);

-- Язык билета выбирает ученик перед началом: ru или tg (на нём вопросы, разбор и сообщения бота)
alter table public.exam_attempts add column if not exists lang text not null default 'ru';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_attempts_lang_check' and conrelid = 'public.exam_attempts'::regclass) then
    alter table public.exam_attempts add constraint exam_attempts_lang_check check (lang in ('ru', 'tg'));
  end if;
end $$;

-- Срок попытки теперь на уровне запуска (session_start_at + duration_min), у попытки он не обязателен
alter table public.exam_attempts alter column deadline_at drop not null;

-- Старт общей сессии: пусто = ожидание («зал ожидания»); длительность 5..45 минут
alter table public.exam_links add column if not exists session_start_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_links_duration_check' and conrelid = 'public.exam_links'::regclass) then
    alter table public.exam_links add constraint exam_links_duration_check check (duration_min between 5 and 45);
  end if;
end $$;

-- Режим запуска: class — «В классе» (зал ожидания, «Начать», общий срок), homework — «Домашка» (свой срок у попытки).
-- Поле здесь, а не в exam_homework.sql: на нём стоят проверки «попытка идёт» ниже.
alter table public.exam_links add column if not exists mode text not null default 'class';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_links_mode_check' and conrelid = 'public.exam_links'::regclass) then
    alter table public.exam_links add constraint exam_links_mode_check check (mode in ('class', 'homework'));
  end if;
end $$;

-- Уходы со страницы билета во время сессии (ученик свернул Telegram, открыл другое окно или приложение):
-- away_count — сколько раз уходил, away_ms — сколько всего был не на странице (законченные уходы),
-- away_since — с какого момента не на странице сейчас (пусто = на странице). Пишет только exam_attempt_focus.
alter table public.exam_attempts add column if not exists away_count int not null default 0;
alter table public.exam_attempts add column if not exists away_ms bigint not null default 0;
alter table public.exam_attempts add column if not exists away_since timestamptz;

-- Открытое правило о выходах (ученик видит его до и во время билета): если у запуска away_strict = true, попытка
-- закрывается сама после 3-го выхода или когда вне страницы набралось больше 10 секунд (пороги задаёт tg-exam:
-- AWAY_LIMIT_COUNT и AWAY_LIMIT_MS в _shared/exam.ts). away_strict ставит exam_session_start (галочка преподавателя).
-- away_closed_at — когда попытку закрыло правило (пусто — не закрывало); away_base_count / away_base_ms — счётчики
-- на момент, когда преподаватель вернул ученика в билет (exam_attempt_reopen): правило считает только то, что сверх них.
-- copy_count — попытки скопировать текст билета (копирование, вырезание, меню по долгому нажатию); пишет exam_attempt_copy.
alter table public.exam_links add column if not exists away_strict boolean not null default false;
alter table public.exam_attempts add column if not exists away_closed_at timestamptz;
alter table public.exam_attempts add column if not exists away_base_count int not null default 0;
alter table public.exam_attempts add column if not exists away_base_ms bigint not null default 0;
alter table public.exam_attempts add column if not exists copy_count int not null default 0;

-- Режим «без возврата к вопросам» (галочка преподавателя при «Начать», exam_links.no_back): ученик идёт только вперёд.
-- exam_attempts.pos — номер (с нуля, по порядку в билете) самого дальнего вопроса, до которого он дошёл; пишет только
-- exam_attempt_advance, назад не уменьшается. tg-exam не принимает ответы на вопросы раньше pos.
alter table public.exam_links add column if not exists no_back boolean not null default false;
alter table public.exam_attempts add column if not exists pos int not null default 0;

-- Защита от списывания (декабрь 2026).
-- Одно устройство: device_id — случайная метка телефона, на котором ученик первым открыл идущий билет (пусто — ещё
--   не привязан); с другого устройства tg-exam билет не отдаёт и ответы не принимает; device_conflicts — сколько раз
--   билет пытались открыть с другого устройства. Привязку снимает автор запуска (exam_attempt_device_reset).
-- Откуда открыт: platform — что сообщило приложение Telegram (android, ios, tdesktop, macos, web…); при
--   exam_links.phone_only («только с телефона») билет отдаётся только android и ios.
-- Связь: страница билета раз в 15 с подаёт сигнал (exam_attempt_ping): last_seen_at — последний сигнал,
--   seen_away_ms — away_ms на тот момент; разрыв между сигналами больше порога, не объяснённый записанными уходами,
--   идёт в offline_count / offline_ms («не на связи»: нет интернета или страницу закрыли). Билет за это не закрывается.
-- exam_links.no_late — после начала сессии новые ученики не входят (галочка преподавателя, меняется и во время сессии).
alter table public.exam_links add column if not exists phone_only boolean not null default false;
alter table public.exam_links add column if not exists no_late boolean not null default false;
alter table public.exam_attempts add column if not exists device_id text;
alter table public.exam_attempts add column if not exists device_conflicts int not null default 0;
alter table public.exam_attempts add column if not exists platform text;
alter table public.exam_attempts add column if not exists last_seen_at timestamptz;
alter table public.exam_attempts add column if not exists seen_away_ms bigint not null default 0;
alter table public.exam_attempts add column if not exists offline_count int not null default 0;
alter table public.exam_attempts add column if not exists offline_ms bigint not null default 0;

-- Окно и сигналы страницы билета (декабрь 2026).
-- client_info — последний замер окна Telegram с телефона ученика: w, h — область страницы; sw, sh, dpr — экран;
--   a — поворот; fs — полный экран Telegram; s = 1 — окно меньше, чем было (плавающее окно, экран пополам: страница
--   засчитывает это уходом, как сворачивание); mw, mh — наибольший размер в этой ориентации. Пишет tg-exam (cleanWin),
--   когда замер изменился; преподаватель видит по нему «окно уменьшено» и «окно меньше экрана».
-- signals — журнал сигналов страницы (скрыта, без фокуса, размер окна, «заморозка»): записи [время телефона, имя, числа…],
--   последние 600; пишет только exam_attempt_signals. Нужен, чтобы разобрать, что сообщает каждый телефон; на уходы
--   и баллы не влияет, на сайте не показывается.
-- win_epoch — номер замера окна: страница сравнивает окно с наибольшим размером, который видела при этом номере.
--   Растёт, когда преподаватель возвращает ученика в билет (exam_attempt_reopen) или сбрасывает замер кнопкой
--   (exam_attempt_win_reset): страница узнаёт новый номер из ответа на сигнал связи и начинает замер заново —
--   так снимается ошибочное «окно уменьшено».
alter table public.exam_attempts add column if not exists client_info jsonb;
alter table public.exam_attempts add column if not exists signals jsonb;
alter table public.exam_attempts add column if not exists win_epoch int not null default 0;
-- burned — вопросы, «сгоревшие» при выходе из билета (id мест в билете). Правило о выходах включено: каждый выход
--   закрывает вопрос, который был на экране (exam_attempt_burn, вызывает tg-exam); ответ на него остаётся каким был,
--   exam_attempt_save его больше не меняет. «Вернуть в билет» сгоревшие вопросы не открывает.
alter table public.exam_attempts add column if not exists burned jsonb not null default '[]'::jsonb;

create index if not exists exam_links_batch_idx on public.exam_links (batch_id);
create index if not exists exam_links_created_by_idx on public.exam_links (created_by);
create index if not exists exam_attempts_ticket_idx on public.exam_attempts (ticket_id);

alter table public.exam_links enable row level security;
alter table public.exam_attempts enable row level security;

revoke all on public.exam_links from public, anon, authenticated;
revoke all on public.exam_attempts from public, anon, authenticated;
grant select on public.exam_links to authenticated;
grant select on public.exam_attempts to authenticated;

drop policy if exists "Просмотр своих запусков" on public.exam_links;
create policy "Просмотр своих запусков" on public.exam_links
  for select to authenticated
  using (created_by = (select auth.uid()) or (select public.is_owner()));

drop policy if exists "Просмотр попыток своих запусков" on public.exam_attempts;
create policy "Просмотр попыток своих запусков" on public.exam_attempts
  for select to authenticated
  using (exists (
    select 1 from public.exam_links l
    where l.code = exam_attempts.code
      and (l.created_by = (select auth.uid()) or (select public.is_owner()))
  ));

-- Начало и конец идущей попытки (внутренние: их вызывают функции этого файла и exam_homework.sql, снаружи — только
-- сервисный ключ). «В классе» — общая сессия: session_start_at .. session_start_at + duration_min (пусто — сессия
-- не начата, попытка не идёт). «Домашка» — своё время попытки: started_at .. deadline_at (started_at + duration_min).
-- Закрытие ссылки (closed_at, closes_at) проверяют сами вызывающие, как и раньше.
create or replace function public.exam_attempt_begin_at(l public.exam_links, a public.exam_attempts)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  select case when l.mode = 'homework' then a.started_at else l.session_start_at end;
$$;

create or replace function public.exam_attempt_end_at(l public.exam_links, a public.exam_attempts)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  select case when l.mode = 'homework' then a.deadline_at
              else l.session_start_at + make_interval(mins => l.duration_min) end;
$$;

-- Новый запуск набора с проверками и свободным 6-значным кодом (внутренняя: вызывают exam_link_create и
-- exam_homework_create). Автор набора или главный админ, набор не кластерный. Запуск создаётся в режиме «В классе»;
-- поля домашки дописывает exam_homework_create.
create or replace function public.exam_link_insert(p_batch_id uuid, p_closes_at timestamptz)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.ticket_batches;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  r public.exam_links;
  i int;
begin
  select * into b from public.ticket_batches where id = p_batch_id;
  if not found then raise exception 'Набор билетов не найден'; end if;
  if b.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Запустить набор может только его автор';
  end if;
  if public.is_cluster_batch(b.generation_params) then
    raise exception 'Кластерный набор запустить классу нельзя';
  end if;

  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    begin
      insert into public.exam_links (code, batch_id, created_by, closes_at)
      values (v_code, p_batch_id, auth.uid(), p_closes_at)
      returning * into r;
      return r;
    exception when unique_violation then
      null; -- такой код уже есть, пробуем другой
    end;
  end loop;
end;
$$;

-- Создать запуск набора «В классе»: автор набора или главный админ, набор не кластерный; ссылка живёт 24 часа
create or replace function public.exam_link_create(p_batch_id uuid)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.exam_link_insert(p_batch_id, now() + interval '24 hours');
end;
$$;

-- Закрыть запуск: автор запуска или главный админ
create or replace function public.exam_link_close(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.exam_links;
begin
  select * into l from public.exam_links where code = p_code;
  if not found then raise exception 'Запуск не найден'; end if;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Закрыть запуск может только его автор';
  end if;
  update public.exam_links set closed_at = now() where code = p_code and closed_at is null;
end;
$$;

-- Сохранить один ответ ученика (вызывает только tg-exam сервисным ключом).
-- Одно атомарное обновление: ответ дописывается к уже сохранённым (два сохранения подряд не теряют друг друга),
-- и только пока попытка идёт: не сдана, её время идёт (exam_attempt_begin_at <= now < exam_attempt_end_at: в классе —
-- общая сессия, в домашке — свой срок попытки), ссылка не закрыта и не истекла. null стирает ответ.
-- Возвращает, записан ли ответ.
create or replace function public.exam_attempt_save(p_attempt_id uuid, p_tq_id text, p_answer jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  update public.exam_attempts a
     set answers = case
       when p_answer is null or p_answer = 'null'::jsonb then a.answers - p_tq_id
       else a.answers || jsonb_build_object(p_tq_id, p_answer)
     end
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and a.finished_at is null
     and not (a.burned ? p_tq_id) -- вопрос сгорел при выходе из билета
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now();
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Выход из билета сжигает вопрос (правило о выходах включено; решает tg-exam — burnTarget в _shared/exam.ts):
-- id места в билете дописывается в burned, если его там ещё нет. Только пока попытка идёт (как exam_attempt_save).
-- Возвращает список сгоревших вопросов; null — попытка не идёт (ничего не изменено).
create or replace function public.exam_attempt_burn(p_attempt_id uuid, p_tq_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  update public.exam_attempts a
     set burned = case when a.burned ? p_tq_id or jsonb_array_length(a.burned) >= 500 then a.burned
                       else a.burned || jsonb_build_array(p_tq_id) end
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and a.finished_at is null
     and p_tq_id is not null
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now()
  returning a.burned into r;
  return r;
end;
$$;

-- Сдать попытку (вызывает только tg-exam сервисным ключом): finished_at = раньшее из «сейчас», конца попытки
-- (exam_attempt_end_at: в классе — session_start_at + duration_min, если сессия запущена; в домашке — deadline_at)
-- и закрытия ссылки. После этого exam_attempt_save ответы не меняет, поэтому балл, посчитанный по возвращённым
-- ответам, всегда соответствует сохранённым. Уже сданная попытка не меняется — возвращаются её ответы;
-- нет попытки — null. Незавершённый уход со страницы (away_since) закрывается моментом сдачи.
create or replace function public.exam_attempt_close(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  -- Конец попытки зависит и от самой попытки (deadline_at в домашке), а на обновляемую строку нельзя сослаться
  -- из FROM, поэтому момент сдачи считается прямо в SET (одно и то же выражение дважды).
  update public.exam_attempts a
     set finished_at = least(
           now(),
           coalesce(public.exam_attempt_end_at(l, a), 'infinity'::timestamptz),
           coalesce(l.closed_at, 'infinity'::timestamptz)
         ),
         away_ms = a.away_ms + case
           when a.away_since is null then 0
           else greatest(0, (extract(epoch from (least(
             now(),
             coalesce(public.exam_attempt_end_at(l, a), 'infinity'::timestamptz),
             coalesce(l.closed_at, 'infinity'::timestamptz)
           ) - a.away_since)) * 1000)::bigint)
         end,
         away_since = null
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and a.finished_at is null
  returning a.answers into r;
  if not found then
    select answers into r from public.exam_attempts where id = p_attempt_id;
  end if;
  return r;
end;
$$;

-- Ученик ушёл со страницы билета или вернулся (вызывает только tg-exam сервисным ключом). Одно атомарное обновление.
-- p_away = true: уход считается только пока попытка идёт (как в exam_attempt_save) и только если ученик сейчас «на странице»:
--   away_since = сейчас, away_count + 1. Повторный уход без возвращения ничего не меняет.
-- p_away = false: возвращение. Уход был записан — к away_ms добавляется время по часам базы. Не был (сообщение об уходе
--   не дошло: не было связи) и p_ms > 0 — уход засчитывается сейчас: away_count + 1, а длительность берётся у клиента,
--   но не больше времени от начала попытки (в классе — старт сессии, в домашке — «Начать билет»).
-- Возвращает, изменилась ли попытка.
create or replace function public.exam_attempt_focus(p_attempt_id uuid, p_away boolean, p_ms bigint default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if p_away then
    update public.exam_attempts a
       set away_since = now(), away_count = a.away_count + 1
      from public.exam_links l
     where a.id = p_attempt_id
       and l.code = a.code
       and a.finished_at is null
       and a.away_since is null
       and now() >= public.exam_attempt_begin_at(l, a)
       and now() < public.exam_attempt_end_at(l, a)
       and l.closed_at is null
       and l.closes_at > now();
  else
    update public.exam_attempts a
       set away_ms = a.away_ms + case
             when a.away_since is not null then greatest(0, (extract(epoch from (now() - a.away_since)) * 1000)::bigint)
             else least(p_ms, greatest(0, (extract(epoch from (now() - public.exam_attempt_begin_at(l, a))) * 1000)::bigint))
           end,
           away_count = a.away_count + case when a.away_since is null then 1 else 0 end,
           away_since = null
      from public.exam_links l
     where a.id = p_attempt_id
       and l.code = a.code
       and a.finished_at is null
       and now() >= public.exam_attempt_begin_at(l, a)
       and (a.away_since is not null or coalesce(p_ms, 0) > 0);
  end if;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Правило о выходах (вызывает только tg-exam сервисным ключом, после exam_attempt_focus и при открытии билета).
-- Если у запуска away_strict и попытка идёт, а выходов сверх away_base_count набралось p_max_count или времени вне
-- страницы сверх away_base_ms (вместе с текущим незаконченным выходом) больше p_max_ms — попытка закрывается одним
-- атомарным обновлением: finished_at, away_closed_at, незаконченный выход закрыт. Возвращает, закрыта ли попытка сейчас.
-- Балл после этого ставит tg-exam (finalize), как при обычной сдаче.
create or replace function public.exam_attempt_away_check(p_attempt_id uuid, p_max_count int, p_max_ms bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  update public.exam_attempts a
     set finished_at = now(),
         away_closed_at = now(),
         away_ms = a.away_ms + case
           when a.away_since is null then 0
           else greatest(0, (extract(epoch from (now() - a.away_since)) * 1000)::bigint)
         end,
         away_since = null
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and l.away_strict
     and a.finished_at is null
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now()
     and (a.away_count - a.away_base_count >= p_max_count
          or a.away_ms - a.away_base_ms + case
               when a.away_since is null then 0
               else greatest(0, (extract(epoch from (now() - a.away_since)) * 1000)::bigint)
             end > p_max_ms);
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Попытка скопировать текст билета (вызывает только tg-exam сервисным ключом): счётчик растёт, только пока попытка идёт.
create or replace function public.exam_attempt_copy(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  update public.exam_attempts a
     set copy_count = a.copy_count + 1
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and a.finished_at is null
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now();
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Ученик перешёл к вопросу p_pos (вызывает только tg-exam сервисным ключом): pos только растёт и только пока попытка идёт.
-- Возвращает pos после обновления (null — попытка не идёт).
create or replace function public.exam_attempt_advance(p_attempt_id uuid, p_pos int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r int;
begin
  update public.exam_attempts a
     set pos = greatest(a.pos, least(greatest(coalesce(p_pos, 0), 0), 1000))
    from public.exam_links l
   where a.id = p_attempt_id
     and l.code = a.code
     and a.finished_at is null
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now()
  returning a.pos into r;
  return r;
end;
$$;

-- Вернуть в билет ученика, которого закрыло правило о выходах (ложное срабатывание: звонок, шторка уведомлений):
-- автор запуска или главный админ, и только пока время попытки идёт (в классе — сессия, в домашке — до deadline_at
-- попытки и до выдачи итогов). Ответы остаются, балл стирается (посчитается при сдаче),
-- счётчики выходов видны как были, но правило начинает счёт заново (away_base_*), замер окна — тоже (win_epoch).
create or replace function public.exam_attempt_reopen(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.exam_attempts;
  l public.exam_links;
begin
  select * into a from public.exam_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка не найдена'; end if;
  select * into l from public.exam_links where code = a.code for share;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Вернуть ученика в билет может только автор запуска';
  end if;
  if a.away_closed_at is null or a.finished_at is null then
    raise exception 'Этот билет не закрыт за выходы';
  end if;
  if l.closed_at is not null or l.closes_at <= now() or public.exam_attempt_end_at(l, a) is null
     or now() >= public.exam_attempt_end_at(l, a) then
    raise exception 'Сессия уже закончилась — вернуть в билет нельзя';
  end if;
  if l.mode = 'homework' then
    -- results_sent_at есть только после exam_homework.sql (как и сами домашки), поэтому проверка — во вложенном if
    if l.results_sent_at is not null then
      raise exception 'Итоги уже выданы — вернуть в билет нельзя';
    end if;
  end if;
  update public.exam_attempts
     set finished_at = null, score = null, max_score = null, away_closed_at = null, away_since = null,
         away_base_count = away_count, away_base_ms = away_ms,
         win_epoch = win_epoch + 1,
         last_seen_at = null -- пока билет был закрыт, сигналов не было: это не «нет связи»
   where id = p_attempt_id;
end;
$$;

-- Сбросить замер окна у идущей попытки (страница ошибочно считает окно уменьшенным и закрыла билет заставкой):
-- автор запуска или главный админ. Номер замера растёт — страница ученика узнаёт его из ответа на сигнал связи
-- (до 15 секунд) и начинает замер заново с того размера, который есть сейчас; отметка «уменьшено» снимается сразу.
create or replace function public.exam_attempt_win_reset(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.exam_attempts;
  l public.exam_links;
begin
  select * into a from public.exam_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка не найдена'; end if;
  select * into l from public.exam_links where code = a.code for share;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Сбросить замер окна может только автор запуска';
  end if;
  if a.finished_at is not null then raise exception 'Билет уже сдан'; end if;
  update public.exam_attempts
     set win_epoch = win_epoch + 1,
         client_info = case when jsonb_typeof(client_info) = 'object' then client_info || '{"s":0}'::jsonb else client_info end
   where id = p_attempt_id;
end;
$$;

-- Начать сессию: автор запуска или главный админ. Старт через 6 секунд (EXAM_START_LEAD_SEC в _shared/exam.ts):
-- отсчёт 3 с + один интервал опроса клиента (3 с) — каждый ученик успевает увидеть цифры 3, 2, 1.
-- Сессия должна закончиться до закрытия ссылки (closes_at), иначе отказ.
-- Уже начатую сессию не трогает (идемпотентно: возвращает строку как есть).
-- p_away_strict — правило о выходах (away_strict), p_no_back — без возврата к вопросам (no_back),
-- p_phone_only — только с телефона (phone_only), p_no_late — после начала новых не пускать (no_late);
-- по умолчанию все выключены: прежняя версия сайта последние два не передаёт.
drop function if exists public.exam_session_start(text, int);
drop function if exists public.exam_session_start(text, int, boolean);
drop function if exists public.exam_session_start(text, int, boolean, boolean);
create or replace function public.exam_session_start(p_code text, p_minutes int, p_away_strict boolean default false, p_no_back boolean default false, p_phone_only boolean default false, p_no_late boolean default false)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.exam_links;
begin
  select * into l from public.exam_links where code = p_code for update;
  if not found then raise exception 'Запуск не найден'; end if;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Начать сессию может только автор запуска';
  end if;
  if l.mode = 'homework' then raise exception 'У домашки нет общего начала: каждый ученик начинает сам'; end if;
  if l.session_start_at is not null then return l; end if;
  if l.closed_at is not null or l.closes_at <= now() then raise exception 'Запуск закрыт'; end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 45 then raise exception 'Длительность от 5 до 45 минут'; end if;
  if not exists (select 1 from public.exam_attempts where code = p_code) then
    raise exception 'Пока никто не зашёл — начинать некому';
  end if;
  if now() + interval '6 seconds' + make_interval(mins => p_minutes) > l.closes_at then
    raise exception 'Ссылка закроется раньше конца сессии: выберите меньше минут';
  end if;
  update public.exam_links
     set session_start_at = now() + interval '6 seconds', duration_min = p_minutes, away_strict = coalesce(p_away_strict, false), no_back = coalesce(p_no_back, false),
         phone_only = coalesce(p_phone_only, false), no_late = coalesce(p_no_late, false)
   where code = p_code
  returning * into l;
  return l;
end;
$$;

-- Сменить вариант ученика до начала сессии: автор запуска или главный админ, билет — из набора запуска.
-- В домашке вариант случайный и попытка сразу идёт — менять нельзя.
create or replace function public.exam_attempt_set_variant(p_attempt_id uuid, p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.exam_attempts;
  l public.exam_links;
begin
  select * into a from public.exam_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка не найдена'; end if;
  select * into l from public.exam_links where code = a.code for share;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Сменить вариант может только автор запуска';
  end if;
  if l.mode = 'homework' then raise exception 'В домашке вариант выбирается случайно — сменить нельзя'; end if;
  if l.session_start_at is not null or a.finished_at is not null then
    raise exception 'Сменить вариант можно только до начала сессии';
  end if;
  if l.closed_at is not null or l.closes_at <= now() then raise exception 'Запуск закрыт'; end if;
  if not exists (select 1 from public.tickets t where t.id = p_ticket_id and t.batch_id = l.batch_id) then
    raise exception 'Этого билета нет в наборе';
  end if;
  update public.exam_attempts set ticket_id = p_ticket_id where id = p_attempt_id;
end;
$$;

-- Одно устройство. Первая метка привязывается к идущей попытке; дальше true — только для неё.
-- p_count — считать отказ в device_conflicts (tg-exam передаёт true только при открытии билета, не при каждом запросе).
create or replace function public.exam_attempt_device(p_attempt_id uuid, p_device text, p_count boolean default false)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  cur text;
begin
  if p_device is null or length(p_device) < 16 or length(p_device) > 64 then return false; end if;
  update public.exam_attempts set device_id = p_device
   where id = p_attempt_id and device_id is null and finished_at is null;
  select device_id into cur from public.exam_attempts where id = p_attempt_id;
  if not found then return false; end if;
  if cur = p_device then return true; end if;
  if p_count then
    update public.exam_attempts set device_conflicts = device_conflicts + 1 where id = p_attempt_id;
  end if;
  return false;
end;
$$;

-- Разрешить другое устройство (телефон сломался, ученик пересел): автор запуска или главный админ.
-- Привязка снимается, билет привяжется к тому устройству, с которого его откроют следующим.
create or replace function public.exam_attempt_device_reset(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.exam_attempts;
  l public.exam_links;
begin
  select * into a from public.exam_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Попытка не найдена'; end if;
  select * into l from public.exam_links where code = a.code for share;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Разрешить другое устройство может только автор запуска';
  end if;
  update public.exam_attempts set device_id = null where id = p_attempt_id;
end;
$$;

-- Сигнал связи от страницы билета (раз в 15 с), только пока попытка идёт (в классе — сессия, в домашке — свой срок).
-- Разрыв с прошлого сигнала больше p_gap_ms, не объяснённый записанными уходами (законченными с прошлого сигнала
-- и идущим сейчас), — «не на связи».
create or replace function public.exam_attempt_ping(p_attempt_id uuid, p_gap_ms bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  gap bigint := 0;
begin
  select a.last_seen_at, a.away_ms, a.seen_away_ms, a.away_since, public.exam_attempt_begin_at(l, a) as begin_at
    into r
    from public.exam_attempts a
    join public.exam_links l on l.code = a.code
   where a.id = p_attempt_id
     and a.finished_at is null
     and now() >= public.exam_attempt_begin_at(l, a)
     and now() < public.exam_attempt_end_at(l, a)
     and l.closed_at is null
     and l.closes_at > now()
     for update of a;
  if not found then return; end if;
  if r.last_seen_at is not null then
    gap := greatest(0,
      (extract(epoch from (now() - greatest(r.last_seen_at, r.begin_at))) * 1000)::bigint
      - greatest(0, r.away_ms - r.seen_away_ms)
      - coalesce((extract(epoch from (now() - r.away_since)) * 1000)::bigint, 0));
  end if;
  update public.exam_attempts
     set offline_count = offline_count + case when gap > p_gap_ms then 1 else 0 end,
         offline_ms = offline_ms + case when gap > p_gap_ms then gap else 0 end,
         last_seen_at = now(),
         seen_away_ms = away_ms
   where id = p_attempt_id;
end;
$$;

-- Журнал сигналов страницы билета (вызывает только tg-exam сервисным ключом, вместе с сигналом связи): записи
-- дописываются в конец, хранятся последние 600. Не массив и сданная попытка — ничего не пишется.
create or replace function public.exam_attempt_signals(p_attempt_id uuid, p_events jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  update public.exam_attempts a
     set signals = (
       select coalesce(jsonb_agg(t.e order by t.i), '[]'::jsonb)
         from (
           select x.e, x.i
             from jsonb_array_elements(coalesce(a.signals, '[]'::jsonb) || p_events) with ordinality as x(e, i)
            order by x.i desc
            limit 600
         ) t
     )
   where a.id = p_attempt_id
     and a.finished_at is null
     and jsonb_typeof(p_events) = 'array';
$$;

-- Впускать ли новых учеников после начала сессии: автор запуска или главный админ, пока запуск открыт.
create or replace function public.exam_link_set_late(p_code text, p_no_late boolean)
returns public.exam_links
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.exam_links;
begin
  select * into l from public.exam_links where code = p_code for update;
  if not found then raise exception 'Запуск не найден'; end if;
  if l.created_by is distinct from auth.uid() and not public.is_owner() then
    raise exception 'Менять вход опоздавших может только автор запуска';
  end if;
  if l.closed_at is not null or l.closes_at <= now() then raise exception 'Запуск закрыт'; end if;
  update public.exam_links set no_late = coalesce(p_no_late, false) where code = p_code returning * into l;
  return l;
end;
$$;

revoke all on function public.exam_attempt_device(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.exam_attempt_device(uuid, text, boolean) to service_role;
revoke all on function public.exam_attempt_ping(uuid, bigint) from public, anon, authenticated;
grant execute on function public.exam_attempt_ping(uuid, bigint) to service_role;
revoke all on function public.exam_attempt_signals(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.exam_attempt_signals(uuid, jsonb) to service_role;
revoke all on function public.exam_attempt_device_reset(uuid) from public, anon;
grant execute on function public.exam_attempt_device_reset(uuid) to authenticated;
revoke all on function public.exam_link_set_late(text, boolean) from public, anon;
grant execute on function public.exam_link_set_late(text, boolean) to authenticated;
revoke all on function public.exam_attempt_save(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.exam_attempt_save(uuid, text, jsonb) to service_role;
revoke all on function public.exam_attempt_close(uuid) from public, anon, authenticated;
grant execute on function public.exam_attempt_close(uuid) to service_role;
revoke all on function public.exam_attempt_focus(uuid, boolean, bigint) from public, anon, authenticated;
grant execute on function public.exam_attempt_focus(uuid, boolean, bigint) to service_role;
revoke all on function public.exam_attempt_away_check(uuid, int, bigint) from public, anon, authenticated;
grant execute on function public.exam_attempt_away_check(uuid, int, bigint) to service_role;
revoke all on function public.exam_attempt_copy(uuid) from public, anon, authenticated;
grant execute on function public.exam_attempt_copy(uuid) to service_role;
revoke all on function public.exam_attempt_advance(uuid, int) from public, anon, authenticated;
grant execute on function public.exam_attempt_advance(uuid, int) to service_role;
revoke all on function public.exam_attempt_reopen(uuid) from public, anon;
grant execute on function public.exam_attempt_reopen(uuid) to authenticated;
revoke all on function public.exam_attempt_burn(uuid, text) from public, anon, authenticated;
grant execute on function public.exam_attempt_burn(uuid, text) to service_role;
revoke all on function public.exam_attempt_win_reset(uuid) from public, anon;
grant execute on function public.exam_attempt_win_reset(uuid) to authenticated;

revoke all on function public.exam_attempt_begin_at(public.exam_links, public.exam_attempts) from public, anon, authenticated;
grant execute on function public.exam_attempt_begin_at(public.exam_links, public.exam_attempts) to service_role;
revoke all on function public.exam_attempt_end_at(public.exam_links, public.exam_attempts) from public, anon, authenticated;
grant execute on function public.exam_attempt_end_at(public.exam_links, public.exam_attempts) to service_role;
revoke all on function public.exam_link_insert(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.exam_link_insert(uuid, timestamptz) to service_role;
revoke all on function public.exam_link_create(uuid) from public, anon;
grant execute on function public.exam_link_create(uuid) to authenticated;
revoke all on function public.exam_link_close(text) from public, anon;
grant execute on function public.exam_link_close(text) to authenticated;
revoke all on function public.exam_session_start(text, int, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.exam_session_start(text, int, boolean, boolean, boolean, boolean) to authenticated;
revoke all on function public.exam_attempt_set_variant(uuid, uuid) from public, anon;
grant execute on function public.exam_attempt_set_variant(uuid, uuid) to authenticated;
