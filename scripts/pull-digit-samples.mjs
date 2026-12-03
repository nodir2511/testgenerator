// Забирает собранные в приложении вырезки цифр (omr_digit_samples.cell) в scripts/real-cells.json.
// Запуск: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/pull-digit-samples.mjs [--batch app-2026-12] [--go]
// Без --go — только счёт. Уже забранные не повторяются (по id, список в scripts/.pulled-digit-ids.json, в git не идёт).
// Метка пачки по умолчанию app-ГГГГ-ММ. Метка цифры — та, что подтвердил учитель; «исправленные» (fixed) тоже берутся.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CELLS = path.join(HERE, 'real-cells.json');
const SEEN = path.join(HERE, '.pulled-digit-ids.json');
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Нужны SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const go = process.argv.includes('--go');
const batch = arg('--batch') ?? `app-${new Date().toISOString().slice(0, 7)}`;

const seen = new Set(fs.existsSync(SEEN) ? JSON.parse(fs.readFileSync(SEEN, 'utf8')) : []);
const rows = [];
for (let from = 0; ; from += 1000) {
  const r = await fetch(`${url}/rest/v1/omr_digit_samples?select=id,digit,cell,fixed&cell=not.is.null&order=id.asc&offset=${from}&limit=1000`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!r.ok) { console.error('Ошибка запроса', r.status, await r.text()); process.exit(1); }
  const part = await r.json();
  rows.push(...part);
  if (part.length < 1000) break;
}
const fresh = rows.filter((x) => !seen.has(x.id));
const cells = JSON.parse(fs.readFileSync(CELLS, 'utf8'));
const have = new Set(cells.map((c) => c.g));
const add = fresh.filter((x) => !have.has(x.cell));
const dist = Array(10).fill(0);
for (const x of add) dist[x.digit]++;
console.log(`В базе с вырезками: ${rows.length}, новых: ${fresh.length}, без повторов по картинке: ${add.length}, из них исправленных учителем: ${add.filter((x) => x.fixed).length}`);
console.log('По цифрам 0–9:', dist.join(' '));
if (!go) { console.log('Это пробный прогон. Добавить в real-cells.json — запустите с --go.'); process.exit(0); }
for (const x of add) cells.push({ d: x.digit, g: x.cell, batch });
fs.writeFileSync(CELLS, JSON.stringify(cells));
fs.writeFileSync(SEEN, JSON.stringify([...seen, ...fresh.map((x) => x.id)]));
console.log(`Добавлено ${add.length} в пачку ${batch}. Теперь проверьте метки (особенно исправленные) и переобучите: train-cell-nn.py --all-holdouts.`);
