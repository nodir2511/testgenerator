-- Серая вырезка клетки 28×32 (base64, 896 байт → 1196 символов) для обучения основной сети + признак «сеть ошиблась, учитель исправил».
-- Фото бланков и имён по-прежнему не хранится: только маленькая вырезка одной клетки и метка. Повторный запуск безопасен.
alter table public.omr_digit_samples add column if not exists cell text;
alter table public.omr_digit_samples add column if not exists fixed boolean not null default false;
do $$ begin
  alter table public.omr_digit_samples add constraint omr_digit_samples_cell_len check (cell is null or length(cell) = 1196);
exception when duplicate_object then null; end $$;
