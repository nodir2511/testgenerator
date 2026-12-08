// Лёгкий вход для Telegram: /tg (мини-приложение преподавателя), /tg/exam (билет ученика) и /tg/diag (проверка экрана).
// Клиент базы, библиотека запросов и код сайта сюда не входят — страница на телефоне открывается быстрее.
// На сервере /tg отдаёт tg.html (vercel.json); при локальной разработке те же страницы открывает main.tsx.
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './dark.css';

const path = window.location.pathname;
const isExam = path === '/tg/exam' || path === '/tg/exam/';
const isDiag = path === '/tg/diag' || path === '/tg/diag/';
const Page = React.lazy(() => (isExam ? import('./exam/ExamApp') : isDiag ? import('./exam/ExamDiag') : import('./tg/TgApp')));

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <React.Suspense fallback={null}>
      <Page />
    </React.Suspense>
  </React.StrictMode>
);

// Отчёты об ошибках — лёгкие, без клиента базы; подключаем их после показа страницы, чтобы не задерживать её
const later = () => { void import('./lib/errorReporterLite').then((m) => m.installGlobalErrorReporting()).catch(() => undefined); };
window.setTimeout(later, 4000);
