import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider, QueryCache, MutationCache } from '@tanstack/react-query';
import { AuthProvider, SIGNED_OUT_EVENT } from './hooks/useAuth';
import App from './App';
import ErrorToaster from './components/ErrorToaster';
import UpdateBanner from './components/UpdateBanner';
import ConfirmDialog from './components/ConfirmDialog';
import { notifyError, notifySuccess } from './lib/errors';
import { prefetchOnStartup } from './lib/startupPrefetch';
import { clearSavedQueryCache } from './lib/queryPersist';
import { installGlobalErrorReporting } from './lib/errorReporter';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { examScreenCode } from './lib/examScreen';
import { registerServiceWorker } from './lib/autoUpdate';
import './index.css';
import './dark.css';

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => notifyError(error, (query.meta?.action as string) || 'Не удалось загрузить данные'),
  }),
  mutationCache: new MutationCache({
    onSuccess: (_data, _vars, _ctx, mutation) => {
      const msg = mutation.meta?.success;
      if (typeof msg === 'string') notifySuccess(msg);
    },
    onError: (error, _vars, _ctx, mutation) => notifyError(error, (mutation.meta?.action as string) || 'Не удалось сохранить изменения'),
  }),
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 1000 * 60 * 5, // 5 минут
      refetchOnWindowFocus: false,
    },
  },
});

installGlobalErrorReporting();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

// Занятие «Приём пациента» на проекторе: /clinic/КОД, без входа
const clinicMatch = window.location.pathname.match(/^[/]clinic[/]([A-Za-z0-9]+)/);
const ClinicScreenPage = React.lazy(() => import('./components/ClinicScreen'));

// Своя игра: /game — ведущий, /game/screen/КОД — проектор, /play/КОД — команда
const path = window.location.pathname;
const screenMatch = path.match(/^[/]game[/]screen[/]([A-Za-z0-9]+)/);
const playMatch = path.match(/^[/]play[/]([A-Za-z0-9]+)/);
const GameHostPage = React.lazy(() => import('./game/GameHost').then((m) => ({ default: m.GameHost })));
const GameScreenPage = React.lazy(() => import('./game/GameScreen').then((m) => ({ default: m.GameScreen })));
const GamePlayPage = React.lazy(() => import('./game/GamePlay').then((m) => ({ default: m.GamePlay })));
if (screenMatch || playMatch || path === '/play' || path === '/play/' || path === '/game' || path.startsWith('/game/')) {
  const code = (screenMatch || playMatch)?.[1]?.toUpperCase() ?? '';
  root.render(
    <React.StrictMode>
      <AuthProvider>
        <React.Suspense fallback={null}>
          {screenMatch ? <GameScreenPage code={code} /> : path.startsWith('/play') ? <GamePlayPage code={code} /> : <GameHostPage />}
        </React.Suspense>
        <ConfirmDialog />
      </AuthProvider>
    </React.StrictMode>
  );
} else if (clinicMatch) {
  root.render(<React.StrictMode><QueryClientProvider client={queryClient}><React.Suspense fallback={null}><ClinicScreenPage code={clinicMatch[1].toUpperCase()} /></React.Suspense></QueryClientProvider></React.StrictMode>);
} else if (examScreenCode(path)) {
  // «Билеты классу» на проекторе: /exam/screen/КОД — под входом преподавателя (данные читаются по его правам);
  // без всплывающих сообщений: на общем экране ошибки связи показывает сама страница
  const ExamScreenPage = React.lazy(() => import('./components/exams/ExamScreen'));
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <React.Suspense fallback={null}>
            <ExamScreenPage code={examScreenCode(path)!} />
          </React.Suspense>
        </AuthProvider>
      </QueryClientProvider>
    </React.StrictMode>
  );
} else // /tg/exam — билет ученика в Telegram (отдельно от мини-приложения преподавателя; до общего /tg)
if (window.location.pathname === '/tg/exam' || window.location.pathname === '/tg/exam/') {
  const ExamApp = React.lazy(() => import('./exam/ExamApp'));
  root.render(
    <React.StrictMode>
      <React.Suspense fallback={null}>
        <ExamApp />
      </React.Suspense>
    </React.StrictMode>
  );
} else // /tg/diag — проверка экрана (что страница билета узнаёт о разделённом экране); на сервере её открывает tgMain.tsx
if (window.location.pathname === '/tg/diag' || window.location.pathname === '/tg/diag/') {
  const ExamDiag = React.lazy(() => import('./exam/ExamDiag'));
  root.render(
    <React.StrictMode>
      <React.Suspense fallback={null}>
        <ExamDiag />
      </React.Suspense>
    </React.StrictMode>
  );
} else // /tg — Telegram Mini App: лёгкая страница без входа через Supabase Auth
if (window.location.pathname === '/tg' || window.location.pathname.startsWith('/tg/')) {
  const TgApp = React.lazy(() => import('./tg/TgApp'));
  root.render(
    <React.StrictMode>
      <React.Suspense fallback={null}>
        <TgApp />
      </React.Suspense>
    </React.StrictMode>
  );
} else {
  // После выхода следующий пользователь этой вкладки не должен увидеть чужие данные из кэша
  window.addEventListener(SIGNED_OUT_EVENT, () => {
    queryClient.clear();
    clearSavedQueryCache();
    try { localStorage.removeItem('examiner_tg_generated_batch'); } catch { /* память недоступна */ }
  });
  prefetchOnStartup(queryClient);
  registerServiceWorker(); // при слабой связи сайт открывается из памяти браузера (public/sw.js)
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AppErrorBoundary>
            <App />
          </AppErrorBoundary>
          <ErrorToaster />
          <ConfirmDialog />
          <UpdateBanner />
        </AuthProvider>
      </QueryClientProvider>
    </React.StrictMode>
  );
}
