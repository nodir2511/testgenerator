-- «Приём пациента»: закрыть старый clinic_report (баллы от игры без проверки).
-- Применять ПОСЛЕДНИМ шагом выкладки clinic_class_v5.sql: после деплоя clinic-report и новой игры и после того,
-- как закончились занятия, открытые старой игрой (старая вкладка шлёт баллы в clinic_report; после этого файла
-- она получит отказ, уберёт результат из очереди и покажет сообщение, а ординатор пройдёт случай после F5).
-- Функция остаётся (подпись та же), но ничего не записывает и вызвать её из браузера нельзя. Повторный запуск безопасен.

create or replace function public.clinic_report(p_code text, p_n int, p_secret text, p_key text, p_pts int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Игра обновилась: обновите страницу (F5) и пройдите случай заново';
end;
$$;
revoke all on function public.clinic_report(text, int, text, text, int) from public, anon, authenticated, service_role;
