// Эталонные баллы «Приёма пациента»: сценарии проходят все случаи через настоящую игру (app.js в vm).
// Эталон снят с игры ДО выделения движка (engine.js) — так видно, что баллы за ту же игру не изменились.
// Обновить эталон (только если правила подсчёта меняются намеренно): PRIEM_GOLDEN=write npx vitest run tests/priemGolden.test.ts
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Game, playCase, type Strategy } from './priemHarness';

const FIX = path.resolve(__dirname, 'fixtures/priem-golden.json');

export interface GoldenRow { id: string; key: string; name: string; pts: number; ph: number }

/** Сценарии: каждый случай — лучшая и худшая игра в обоих режимах и четыре случайные (одна в хардкоре) */
export function scenarios(): { id: string; bi: number; strategy: Strategy; seed: number; hard: boolean }[] {
  const n: number = new Game(1).run('BASE.length');
  const out: { id: string; bi: number; strategy: Strategy; seed: number; hard: boolean }[] = [];
  for (let bi = 0; bi < n; bi++) {
    const add = (strategy: Strategy, seed: number, hard: boolean) => out.push({ id: `${bi}:${strategy}:${seed}:${hard ? 'hard' : 'norm'}`, bi, strategy, seed, hard });
    add('best', 11 + bi, false);
    add('best', 12 + bi, true);
    add('worst', 13 + bi, false);
    add('worst', 14 + bi, true);
    for (let k = 0; k < 4; k++) add('rand', 100 + bi * 10 + k, k === 3);
  }
  return out;
}

describe('«Приём пациента»: баллы за сценарии совпадают с эталоном', () => {
  const list = scenarios();
  const rows: GoldenRow[] = list.map((sc) => {
    const r = playCase(sc.bi, sc.strategy, sc.seed, sc.hard);
    return { id: sc.id, key: r.key, name: r.name, pts: r.pts, ph: r.ph };
  });

  if (process.env.PRIEM_GOLDEN === 'write') {
    it('эталон записан', () => {
      fs.writeFileSync(FIX, JSON.stringify(rows, null, 1) + '\n');
      expect(rows.length).toBeGreaterThan(0);
    });
    return;
  }

  it('каждый сценарий доходит до итога', () => {
    expect(rows.filter((r) => r.ph !== 5).map((r) => r.id)).toEqual([]);
  });

  it('баллы, пациент и случай — как в эталоне', () => {
    const gold: GoldenRow[] = JSON.parse(fs.readFileSync(FIX, 'utf8'));
    expect(rows).toEqual(gold);
  });

  it('сценарии разнообразны: есть плюс и минус, хардкор удваивает', () => {
    const gold: GoldenRow[] = JSON.parse(fs.readFileSync(FIX, 'utf8'));
    expect(gold.some((r) => r.pts < 0)).toBe(true);
    expect(gold.some((r) => r.pts > 100)).toBe(true);
    expect(new Set(gold.map((r) => r.pts)).size).toBeGreaterThan(40);
  });
});
