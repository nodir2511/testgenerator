// Классификатор цифр для экрана проверки: микро-нейросеть + запасная синтетика + собранные примеры.
import { boxToPix, pixFromBase64, pixToBase64 } from './digits';
import { DigitKnn, bootstrapKnn, type DigitSample } from './knn';
import { predictDigitNnBox } from './digitNn';
import { CELL_NN_CONFIG } from './cellWeights.generated';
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
  const h = hintOf(o.boxes.filter((b) => b.hasDigit).map((b) => guessBox(knn, b)));
  // точка или запятая среди клеток: число могло быть дробным — решает учитель
  return h && o.boxes.some((b) => b.extra) ? { ...h, unsure: true } : h;
}

/**
 * Картинки цифр с метками для сбора. Метка — число, которое подтвердил проверяющий.
 * Если цифры подставлены подсказкой и не правились, берём только те, в которых подсказка была уверена.
 */
export interface DigitSampleOut {
  d: number;
  /** 14×14 для подсказок (kNN) */
  px: string;
  /** Серая вырезка клетки 28×32 для обучения основной сети (base64); нет, если фото не дало серой вырезки */
  g?: string;
  /** Сеть назвала другую цифру, а учитель исправил */
  w?: boolean;
}

export function collectSamples(open: Open[], typed: string[], hints: Array<OpenHint | null>): DigitSampleOut[] {
  const out: DigitSampleOut[] = [];
  open.forEach((o, i) => {
    const boxes = o.boxes.filter((b) => b.hasDigit);
    const text = (typed[i] ?? '').trim();
    if (!boxes.length || text.length !== boxes.length || !/^\d+$/.test(text)) return;
    const h = hints[i];
    boxes.forEach((b, j) => {
      if (h && h.digits[j] && h.text === text && h.digits[j].unsure) return; // принято подсказкой «с сомнением» — не берём
      const d = Number(text[j]);
      const s: DigitSampleOut = { d, px: pixToBase64(boxToPix(b)) };
      if (b.gray && b.gray.length === CELL_NN_CONFIG.w * CELL_NN_CONFIG.h) s.g = pixToBase64(b.gray);
      if (h?.digits[j] && h.digits[j].digit !== d) s.w = true;
      out.push(s);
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
