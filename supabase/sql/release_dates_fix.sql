-- Даты версий «Что нового» уходили в будущее: файлам релизов ставили «следующий день после
-- последнего файла» (0.50.0–0.78.0, 1.16.0–1.19.0 — до 24 дней вперёд). Дата версии = момент
-- её рассылки в Telegram, если записанная дата позже рассылки больше чем на час.
-- Новые даты из будущего не пропускает add_site_release (telegram_release_notify.sql).
-- Повторный запуск безопасен.
update public.site_releases
set released_at = notified_at
where notified_at is not null
  and released_at > notified_at + interval '1 hour';
