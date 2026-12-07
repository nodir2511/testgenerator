// Пределы баллов за случай игры «Приём пациента» для занятий (clinic_report не принимает невозможные баллы).
// Читает случаи из движка игры games-src/priem-patsienta/engine.js и пишет supabase/sql/clinic_case_limits.sql.
// Запуск: npm run clinic:limits (после любого изменения случаев в engine.js), затем примените файл к базе.
// npm run clinic:limits -- --check — только сверка: код выхода 1, если файл устарел.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(root, 'games-src/priem-patsienta/engine.js');
const OUT = path.join(root, 'supabase/sql/clinic_case_limits.sql');

/** Случаи и баллы из движка игры (модуль без DOM) */
const { BASE, PTS, EVP } = await import(pathToFileURL(ENGINE).href);

/**
 * Баллы за случай в обычном режиме (в хардкоре игра удваивает итог: finishCase).
 * max — как cxBase в игре: все нужные вопросы, зоны осмотра, анализы, части диагноза, верные назначения,
 * лучший ответ в каждом событии и повторном визите. min — все возможные штрафы сразу.
 * У вариантов пациента может быть свой повторный визит, поэтому берётся крайнее значение по вариантам.
 */
export function clinicLimits() {
  const evBest = Math.max(...Object.values(EVP)), evWorst = Math.min(...Object.values(EVP));
  return BASE.map((B) => {
    const good = B.ask.filter((q) => q[2]).length + Object.values(B.exam).filter((z) => z[1]).length
      + Object.values(B.tests).filter((t) => t[1] === 1).length + B.dx.length + B.rx.filter((r) => r[1] === 1).length;
    const bad = Object.values(B.tests).filter((t) => t[1] < 0).length + B.dx.length + B.rx.filter((r) => r[1] !== 1).length;
    const ev = (B.events || []).length;
    const fus = (B.variants || [{}]).map((V) => (V.follow || B.follow || []).length);
    const fu = Math.max(...fus);
    return {
      key: B.key,
      max: good * PTS.ok + (ev + fu) * evBest,
      min: bad * PTS.err + (ev + fu) * evWorst,
    };
  });
}

export function limitsSql(limits) {
  const rows = limits.map((l) => `  ('${l.key}', ${l.max}, ${l.min})`).join(',\n');
  return `-- Создано scripts/gen-clinic-limits.mjs из games-src/priem-patsienta/engine.js — не правьте вручную.
-- Пределы баллов за случай «Приёма пациента» в обычном режиме (в хардкоре вдвое больше), см. clinic_class_v4.sql.
-- Изменили случаи в игре — выполните npm run clinic:limits и примените этот файл. Повторный запуск безопасен.

create table if not exists public.clinic_case_limits (
  key text primary key,
  max_pts int not null check (max_pts >= 0),
  min_pts int not null check (min_pts <= 0)
);
alter table public.clinic_case_limits enable row level security;
revoke all on public.clinic_case_limits from anon, authenticated;

insert into public.clinic_case_limits (key, max_pts, min_pts) values
${rows}
on conflict (key) do update set max_pts = excluded.max_pts, min_pts = excluded.min_pts;
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sql = limitsSql(clinicLimits());
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur !== sql) {
      console.error('supabase/sql/clinic_case_limits.sql устарел: выполните npm run clinic:limits');
      process.exit(1);
    }
    console.log('clinic_case_limits.sql совпадает с игрой');
  } else {
    fs.writeFileSync(OUT, sql);
    console.log(`clinic_case_limits.sql: ${clinicLimits().length} случаев`);
  }
}
