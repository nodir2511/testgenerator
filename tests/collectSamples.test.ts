import { describe, expect, it } from 'vitest';
import { collectSamples, type OpenHint } from '../src/lib/omr/model';
import { CELL_NN_CONFIG } from '../src/lib/omr/cellWeights.generated';

const box = (gray?: Uint8Array) => ({ ink: 1, hasDigit: true, heightMm: 5, widthMm: 4, cols: 4, rows: 4, bitmap: new Uint8Array(16).fill(1), gray });
const open = (gray?: Uint8Array) => ({ boxes: [box(gray)] }) as never;
const hint = (digit: number, unsure: boolean): OpenHint => ({ text: String(digit), unsure, digits: [{ digit, unsure }] });

describe('collectSamples: вырезка 28×32 и признак исправления', () => {
  const gray = new Uint8Array(CELL_NN_CONFIG.w * CELL_NN_CONFIG.h).fill(200);

  it('кладёт серую вырезку и помечает цифру, которую сеть назвала иначе', () => {
    const [s] = collectSamples([open(gray)], ['7'], [hint(1, true)]);
    expect(s.d).toBe(7);
    expect(s.w).toBe(true);
    expect(s.g).toHaveLength(1196);
  });

  it('без исправления признака нет; без серой вырезки поля g нет', () => {
    const [a] = collectSamples([open(gray)], ['4'], [hint(4, false)]);
    expect(a.w).toBeUndefined();
    const [b] = collectSamples([open()], ['4'], [hint(4, false)]);
    expect(b.g).toBeUndefined();
  });

  it('принятая «с сомнением» цифра не берётся', () => {
    expect(collectSamples([open(gray)], ['4'], [hint(4, true)])).toHaveLength(0);
  });
});
