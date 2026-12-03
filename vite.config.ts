/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync, rmSync } from 'fs';

const pkg = JSON.parse(readFileSync(path.resolve(__dirname, './package.json'), 'utf-8'));

// Идентификатор сборки: сайт сверяет его с /version.json и предлагает обновиться, когда вышла новая версия
const BUILD_ID = String(Date.now());

// Долгие тесты (распознавание бланков, архивы кластера): на сервере сборки Vercel (2 ядра) они шли около пяти минут
// и задерживали выкладку. Там они пропускаются; целиком тесты идут локально (npm test, npm run build) и в GitHub Actions.
const SLOW_TESTS = ['omr', 'omrFold', 'omrCovered', 'omrOtherBlank', 'omrReadPhoto', 'omrDigits', 'omrRectify', 'omrHard', 'cluster', 'clusterArchive']
  .map((name) => `tests/${name}.test.ts`);

export default defineConfig(({ command }) => ({
  define: {
    __BUILD_ID__: JSON.stringify(command === 'build' ? BUILD_ID : 'dev'),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    {
      // Бланки PDF бот берёт с GitHub (public/blanks), самому сайту они не нужны: в сборку не входят
      name: 'drop-blanks',
      apply: 'build',
      closeBundle() {
        rmSync(path.resolve(__dirname, 'dist/blanks'), { recursive: true, force: true });
      },
    },
    {
      name: 'emit-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Тесты прав доступа (tests-db) поднимают встроенный Postgres и запускаются отдельно: npm run test:db
  test: {
    // Общий код Edge Functions импортирует npm:-пакеты по-деноиному; в vitest они берутся из node_modules
    alias: { 'npm:jszip@3': 'jszip' },
    exclude: ['**/node_modules/**', '**/dist/**', 'tests-db/**', '.claude/**', ...(process.env.VERCEL ? SLOW_TESTS : [])],
    // Сборка на Vercel запускает тесты на медленном сервере: тесты распознавания бланков там не укладываются в 5 секунд
    testTimeout: 60000,
  },
  server: {
    watch: {
      ignored: ['**/temp_docs/**', '**/node_modules/**', '**/dist/**'],
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      // tg.html — отдельный лёгкий вход для /tg и /tg/exam (без клиента базы и кода сайта)
      input: { main: path.resolve(__dirname, 'index.html'), tg: path.resolve(__dirname, 'tg.html') },
      output: {
        // Функция, а не список: при списке сам React попадал в файл библиотеки запросов, и её тянули страницы,
        // которым она не нужна (мини-приложение, билет ученика). Здесь каждая библиотека лежит строго в своём файле.
        manualChunks(id) {
          const n = id.replace(/\\/g, '/');
          if (n.includes('commonjsHelpers')) return 'vendor';
          if (!n.includes('/node_modules/')) return undefined;
          // react-dom в vendor: иначе он уходит в основной файл и скачивается заново после каждого деплоя
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(n)) return 'vendor';
          if (n.includes('/node_modules/@tanstack/')) return 'query';
          if (n.includes('/node_modules/@supabase/')) return 'supabase';
          if (n.includes('/node_modules/docx/')) return 'docx';
          if (/\/node_modules\/(read-excel-file|write-excel-file|papaparse)\//.test(n)) return 'sheets';
          return undefined;
        },
      },
    },
  },
}));
