// Собирает скрипты игр: games-src/<игра>/app.js → public/games/<игра>/app.js (минифицированный).
// У «Приёма пациента» ещё движок games-src/priem-patsienta/engine.js (случаи и подсчёт баллов, без DOM):
//   → public/games/priem-patsienta/engine.js — глобальный PRIEM, index.html подключает его до app.js;
//   → supabase/functions/_shared/priemEngine.js — тот же код модулем для Edge Function clinic-report.
// Запуск: npm run games:build. Править нужно исходники в games-src, а не файлы в public и _shared.
// node scripts/build-games.mjs --check — только сверка (код выхода 1, если собранные файлы устарели).
import { build } from 'esbuild';
import { readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'games-src');
const check = process.argv.includes('--check');

const SHARED_BANNER = '// АВТОГЕНЕРАЦИЯ: npm run games:build из games-src/priem-patsienta/engine.js — руками не править.\n'
  + '// Движок «Приёма пациента» для Edge Function clinic-report (сервер пересчитывает баллы по журналу приёма).\n'
  + '// deno-lint-ignore-file\n';

/** Все выходные файлы: [путь, параметры esbuild] */
function jobs() {
  const out = [];
  for (const game of readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const dir = path.join(src, game.name);
    const entry = path.join(dir, 'app.js');
    if (!existsSync(entry)) continue;
    // Обычный скрипт, не модуль: class.js обращается к его верхним именам (home, cur, render…), поэтому имена не сжимаем
    out.push([path.join(root, 'public', 'games', game.name, 'app.js'), {
      entryPoints: [entry], minify: true, charset: 'utf8', target: 'es2017', legalComments: 'none',
    }]);
    const engine = path.join(dir, 'engine.js');
    if (existsSync(engine)) {
      out.push([path.join(root, 'public', 'games', game.name, 'engine.js'), {
        entryPoints: [engine], bundle: true, format: 'iife', globalName: 'PRIEM', minify: true, charset: 'utf8', target: 'es2017', legalComments: 'none',
      }]);
      out.push([path.join(root, 'supabase', 'functions', '_shared', 'priemEngine.js'), {
        entryPoints: [engine], bundle: true, format: 'esm', charset: 'utf8', target: 'es2020', legalComments: 'none', banner: { js: SHARED_BANNER },
      }]);
    }
  }
  return out;
}

let stale = 0;
for (const [file, opts] of jobs()) {
  const r = await build({ ...opts, write: false });
  const text = r.outputFiles[0].text;
  const rel = path.relative(root, file);
  if (check) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) { console.error(`${rel} устарел: выполните npm run games:build`); stale++; }
  } else {
    writeFileSync(file, text);
    console.log(`${rel}: собран`);
  }
}
if (stale) process.exit(1);
