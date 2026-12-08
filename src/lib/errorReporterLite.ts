import { setShownErrorSink } from './errors';
import { appVersion, createErrorReporter, restErrorSender } from './errorReportCore';

// Отчёты об ошибках для лёгкого входа /tg (мини-приложение, билет ученика, /tg/diag): без клиента базы.
// Клиент базы весит около 230 КБ; на слабом телефоне во время билета докачивать и разбирать его ради отчётов незачем.
// В Telegram вход на сайт не выполнен, поэтому отправка с ключом anon ничего не теряет.

const url = import.meta.env.VITE_SUPABASE_URL || '';
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const configured = Boolean(url && key && !url.includes('your-project-id'));

const reporter = createErrorReporter(
  configured ? restErrorSender(url, key) : async () => undefined,
  { path: () => window.location.pathname, version: appVersion() },
);

export const reportError = reporter.reportError;

export function installGlobalErrorReporting(): void {
  window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message, 'window'));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'promise'));
  setShownErrorSink((err, action) => reportError(err, `окно: ${action}`));
}
