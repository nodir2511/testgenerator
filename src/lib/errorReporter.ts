import { supabase, isSupabaseConfigured } from './supabase';
import { setShownErrorSink } from './errors';
import { appVersion, createErrorReporter } from './errorReportCore';

// Отчёты об ошибках сайта (общая часть — errorReportCore.ts). Кроме необработанных пишутся и ошибки, показанные
// пользователю окном (notifyError → isReportableError), с пометкой «[окно: что не получилось]».
// Сайт отправляет через клиент базы: у вошедшего пользователя в журнал попадает его id (auth.uid()).

const reporter = createErrorReporter(
  async (p) => {
    if (!isSupabaseConfigured) return;
    await supabase.rpc('report_client_error', p);
  },
  { path: () => window.location.pathname, version: appVersion() },
);

export const reportError = reporter.reportError;

export function installGlobalErrorReporting(): void {
  window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message, 'window'));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'promise'));
  setShownErrorSink((err, action) => reportError(err, `окно: ${action}`));
}
