// Классификатор цифр для экрана проверки: микро-нейросеть + запасная синтетика + собранные примеры.
import { boxToPix, pixFromBase64, pixToBase64 } from './digits';
import { DigitKnn, bootstrapKnn, type DigitSample } from './knn';
import { predictDigitNnBox } from './digitNn';
import type { OmrResult } from './types';

type Open = Extract<OmrResult, { ok: true }>['open'][number];

export interface OpenHint { text: string; unsure: boolean; digits: Array<{ digit: number; unsure: boolean }> }

let cached: Promise<DigitKnn> | null = null;

/** Загружает собранные примеры один раз за сеанс; если не вышло — остаётся запасной набор */
export function loadDigitModel(fetchSamples: () => Promise<Array<{ d: number; px: string }>>): Promise<DigitKnn> {
  if (!cached) {
    cached = (async () => {
      const knn = bootstrapKnn();
      try {
        const real: DigitSample[] = [];
        for (const s of await fetchSamples()) {
          const px = pixFromBase64(s.px);
          if (px) real.push({ d: s.d, px });
        }
        knn.add(real, true);
      } catch { /* без сети — только запасной набор */ }
      return knn;
    })();
  }
  return cached;
}

type Box = Open['boxes'][number];
type Guess = OpenHint['digits'][number];

/** Одна клетка: микро-нейросеть + валидация через kNN */
function guessBox(knn: DigitKnn | null, b: Box): Guess {
  const nnPred = predictDigitNnBox(b);
  let digit = nnPred.digit;
  let unsure = nnPred.unsure;

  if (knn) {
    const g = knn.predictBox(b);
    if (g) {
      if (!g.unsure && !nnPred.unsure && g.digit === nnPred.digit) {
        digit = g.digit;
        unsure = false;
      } else if (!nnPred.unsure && nnPred.strong) {
        digit = nnPred.digit;
        unsure = false;
      } else if (!g.unsure && knn.real > 40) {
        digit = g.digit;
        unsure = g.digit !== nnPred.digit;
      }
    }
  }
  return { digit, unsure };
}

const hintOf = (digits: Guess[]): OpenHint | null =>
  (digits.length ? { text: digits.map((d) => d.digit).join(''), unsure: digits.some((d) => d.unsure), digits } : null);

/** Подсказка по одному открытому вопросу */
export function guessOpen(knn: DigitKnn | null, o: Open): OpenHint | null {
  return hintOf(o.boxes.filter((b) => b.hasDigit).map((b) => guessBox(knn, b)));
}

/**
 * Память клеток для живой камеры. Сеть читает клетку около 3 мс на ноутбуке, а кадры идут один за другим, поэтому за кадр
 * читается не больше LIVE_CELLS клеток: сначала ещё не читанные и сомнительные, остаток — уверенные, читанные раньше всех
 * (лист того же варианта могли сменить, не убирая бланк из кадра). Остальные берутся из памяти.
 */
export interface LiveDigits { key: string; turn: number; cells: Map<string, Guess & { turn: number }> }
export const newLiveDigits = (): LiveDigits => ({ key: '', turn: 0, cells: new Map() });
export const LIVE_CELLS = 8;
/** Столько мест из LIVE_CELLS всегда остаётся уверенным клеткам, чтобы они перечитывались и при многих сомнительных */
const LIVE_REFRESH = 2;

/**
 * Подсказки для кадра живой камеры. key — бланк и вариант: сменился — память очищается.
 * Вопрос, в котором прочитаны ещё не все клетки, подсказки не получает (null) — она появится через кадр-другой.
 */
export function guessOpenLive(memo: LiveDigits, key: string, knn: DigitKnn | null, opens: Open[], limit = LIVE_CELLS): Array<OpenHint | null> {
  if (memo.key !== key) { memo.key = key; memo.cells.clear(); }
  memo.turn++;
  const now: Array<{ id: string; b: Box }> = [];
  opens.forEach((o, i) => o.boxes.forEach((b, j) => { if (b.hasDigit) now.push({ id: `${i}:${j}`, b }); }));
  const ids = new Set(now.map((c) => c.id));
  for (const id of [...memo.cells.keys()]) if (!ids.has(id)) memo.cells.delete(id); // клетка опустела

  const age = (id: string) => memo.cells.get(id)?.turn ?? -1;
  const byAge = (a: { id: string }, b: { id: string }) => age(a.id) - age(b.id);
  const sure = now.filter((c) => memo.cells.get(c.id)?.unsure === false).sort(byAge);
  const rest = now.filter((c) => memo.cells.get(c.id)?.unsure !== false).sort(byAge); // не читанные (возраст −1) идут первыми
  const first = rest.slice(0, Math.max(0, limit - Math.min(LIVE_REFRESH, sure.length)));
  for (const c of [...first, ...sure.slice(0, limit - first.length)]) memo.cells.set(c.id, { ...guessBox(knn, c.b), turn: memo.turn });

  return opens.map((o, i) => {
    const digits: Guess[] = [];
    for (let j = 0; j < o.boxes.length; j++) {
      if (!o.boxes[j].hasDigit) continue;
      const m = memo.cells.get(`${i}:${j}`);
      if (!m) return null;
      digits.push({ digit: m.digit, unsure: m.unsure });
    }
    return hintOf(digits);
  });
}

/**
 * Картинки цифр с метками для сбора. Метка — число, которое подтвердил проверяющий.
 * Если цифры подставлены подсказкой и не правились, берём только те, в которых подсказка была уверена.
 */
export function collectSamples(open: Open[], typed: string[], hints: Array<OpenHint | null>): Array<{ d: number; px: string }> {
  const out: Array<{ d: number; px: string }> = [];
  open.forEach((o, i) => {
    const boxes = o.boxes.filter((b) => b.hasDigit);
    const text = (typed[i] ?? '').trim();
    if (!boxes.length || text.length !== boxes.length || !/^\d+$/.test(text)) return;
    const h = hints[i];
    boxes.forEach((b, j) => {
      if (h && h.digits[j] && h.text === text && h.digits[j].unsure) return; // принято подсказкой «с сомнением» — не берём
      out.push({ d: Number(text[j]), px: pixToBase64(boxToPix(b)) });
    });
  });
  return out;
}

const COLLECT_KEY = 'omr_collect_v1';
export const collectEnabled = (): boolean => {
  try { return localStorage.getItem(COLLECT_KEY) !== '0'; } catch { return true; }
};
export const setCollectEnabled = (on: boolean) => {
  try { localStorage.setItem(COLLECT_KEY, on ? '1' : '0'); } catch { /* память недоступна */ }
};
