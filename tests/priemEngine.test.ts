// Движок «Приёма пациента» (games-src/priem-patsienta/engine.js) и проверка журнала на сервере (replayLog,
// Edge Function clinic-report). Журнал снимается с настоящей игры (tests/priemHarness.ts): сервер обязан насчитать
// столько же, сколько показала игра, а подделки — отклонить.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { transformSync } from 'esbuild';
// @ts-expect-error — модуль на JS без описания типов
import * as E from '../games-src/priem-patsienta/engine.js';
// @ts-expect-error — то же, сборка для Edge Function
import * as Shared from '../supabase/functions/_shared/priemEngine.js';
import { Game, playCase, scenarios, type GoldenRow, type PlayResult } from './priemHarness';

const root = path.resolve(__dirname, '..');
const gold: GoldenRow[] = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/priem-golden.json'), 'utf8'));

type Proof = { key: string; vi: number; hard: boolean; log: [string, unknown, number][] };
const proofOf = (r: PlayResult): Proof => ({ key: r.key, vi: r.vi, hard: r.hard, log: r.log });

// Все эталонные сценарии через игру: журнал и баллы
const plays = scenarios().map((sc) => ({ sc, r: playCase(sc.bi, sc.strategy, sc.seed, sc.hard) }));
const byKey = (key: string, strategy: string, hard = false) => plays.find((p) => p.r.key === key && p.sc.strategy === strategy && p.sc.hard === hard)!.r;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('сервер пересчитывает баллы по журналу так же, как игра', () => {
  it('каждый эталонный сценарий: replayLog = баллы игры = эталон (лучшая и худшая игра, ошибки, хардкор, события по времени)', () => {
    const bad: string[] = [];
    for (const { sc, r } of plays) {
      const g = gold.find((x) => x.id === sc.id)!;
      const v = E.replayLog(proofOf(r));
      if (!v.ok || v.pts !== r.pts || r.pts !== g.pts) bad.push(`${sc.id}: игра ${r.pts}, эталон ${g.pts}, сервер ${JSON.stringify(v)}`);
    }
    expect(bad).toEqual([]);
    expect(plays.length).toBe(gold.length);
  });

  it('сборка для Edge Function (_shared/priemEngine.js) считает так же', () => {
    for (const { r } of plays.slice(0, 40)) expect(Shared.replayLog(proofOf(r))).toEqual(E.replayLog(proofOf(r)));
  });

  it('хардкор удваивает: тот же журнал в обычном режиме — ровно половина', () => {
    for (const { r } of plays.filter((p) => p.sc.hard)) {
      const half = E.replayLog({ ...proofOf(r), hard: false });
      expect(half.ok).toBe(true);
      expect(half.pts * 2).toBe(r.pts);
    }
  });

  it('лучшая игра даёт максимум случая (cxMax), то есть не больше пределов clinic_case_limits', () => {
    const sql = fs.readFileSync(path.join(root, 'supabase/sql/clinic_case_limits.sql'), 'utf8');
    for (const { r } of plays.filter((p) => p.sc.strategy === 'best')) {
      const C = E.buildCase(E.BASE.findIndex((b: any) => b.key === r.key), { vi: r.vi, fixed: true });
      expect(r.pts).toBe(E.cxMax(C, { hard: r.hard }));
      const lim = new RegExp(`\\('${r.key}', (\\d+), (-?\\d+)\\)`).exec(sql)!;
      expect(r.pts).toBeLessThanOrEqual(Number(lim[1]) * (r.hard ? 2 : 1));
    }
  });

  it('в события экстренных случаев журнал попадает: время идёт, события срабатывают посреди этапов', () => {
    const emer = plays.filter((p) => E.BASE.find((b: any) => b.key === p.r.key).emer);
    expect(emer.length).toBeGreaterThan(0);
    expect(emer.every((p) => p.r.log.some((x: any) => x[0] === 'e'))).toBe(true);
    // хотя бы одно событие случилось не по «Далее», а от хода времени
    expect(emer.some((p) => p.r.log.some((x: any, i: number) => x[0] === 'e' && p.r.log[i - 1][0] !== 'n'))).toBe(true);
  });

  it('в занятии игра отдаёт классу баллы и журнал (CLASS.report)', () => {
    const r = playCase(11, 'rand', 4242, true, { classMode: true });
    expect(r.reports).toHaveLength(1);
    const [key, pts, proof] = r.reports[0];
    expect(key).toBe(r.key);
    expect(pts).toBe(r.pts);
    expect(proof).toMatchObject({ v: 1, vi: r.vi, hard: true });
    expect(E.replayLog({ key, ...proof })).toMatchObject({ ok: true, pts });
  });

  it('собранная игра (public, минифицированная) играет и считает так же', () => {
    for (const { sc, r } of plays.filter((_, i) => i % 9 === 0)) {
      const b = playCase(sc.bi, sc.strategy, sc.seed, sc.hard, { built: true });
      expect([b.pts, b.name, b.log]).toEqual([r.pts, r.name, r.log]);
    }
  });

  it('журнал монотонен по времени и короткий', () => {
    for (const { r } of plays) {
      const ms = r.log.map((x: any) => x[2]);
      expect(ms.every((m: number, i: number) => Number.isInteger(m) && m >= 0 && (i === 0 || m >= ms[i - 1]))).toBe(true);
      expect(r.log.length).toBeLessThan(E.MAX_LOG);
      expect(JSON.stringify(proofOf(r)).length).toBeLessThan(8 * 1024);
    }
  });
});

describe('подделки журнала отклоняются', () => {
  const base = proofOf(byKey('hypo1', 'rand'));
  const ok = E.replayLog(base);
  const err = (p: unknown) => E.replayLog(p).err;

  it('исходный журнал проходит', () => {
    expect(ok.ok).toBe(true);
  });

  it('неизвестное действие, лишнее поле, неверный аргумент', () => {
    const a = clone(base); a.log.splice(2, 0, ['bonus', 100, a.log[1][2]]);
    expect(err(a)).toBe('bad_action');
    const b = clone(base); (b.log[0] as any).push('x');
    expect(err(b)).toBe('bad_action');
    const c = clone(base); c.log[0][1] = 'много';
    expect(err(c)).toBe('bad_arg');
    const d = clone(base); d.log[0] = ['a', -1, 0];
    expect(err(d)).toBe('bad_arg');
    expect(err({ ...base, log: 'a,a,a' })).toBe('bad_log');
    expect(err(null)).toBe('bad_request');
  });

  it('вариант пациента вне списка, неизвестный случай, режим не true/false', () => {
    const B = E.BASE.find((b: any) => b.key === base.key);
    expect(err({ ...base, vi: B.variants.length })).toBe('bad_variant');
    expect(err({ ...base, vi: -1 })).toBe('bad_variant');
    expect(err({ ...base, vi: 0.5 })).toBe('bad_variant');
    expect(err({ ...base, key: 'nope' })).toBe('unknown_case');
    expect(err({ ...base, hard: 'yes' })).toBe('bad_mode');
  });

  it('слишком длинный журнал', () => {
    const long = clone(base);
    while (long.log.length <= E.MAX_LOG) long.log.unshift(['a', 0, 0]);
    expect(err(long)).toBe('log_too_long');
  });

  it('время назад и неправдоподобное время', () => {
    const a = clone(base); a.log[3][2] = -5;
    expect(err(a)).toBe('bad_time');
    const b = clone(base); b.log[b.log.length - 1][2] = 0; b.log[0][2] = 10;
    expect(err(b)).toBe('bad_time');
    const c = clone(base); c.log[c.log.length - 1][2] = E.MAX_LOG_MS + 1;
    expect(err(c)).toBe('bad_time');
  });

  it('повтор вопроса, вопрос сверх лимита, анализ сверх бюджета, действие не на своём этапе', () => {
    const best = proofOf(byKey('hp', 'best'));
    const firstAsk = best.log.findIndex((x) => x[0] === 'a');
    const dup = clone(best); dup.log.splice(firstAsk + 1, 0, [...dup.log[firstAsk]] as any);
    expect(err(dup)).toBe('impossible_action');
    // все вопросы случая подряд: лимит askLimit не даст задать лишние
    const B = E.BASE.find((b: any) => b.key === 'hp');
    const many = clone(best);
    const asks = B.ask.map((_: unknown, i: number) => ['a', i, 0]);
    many.log = [...asks, ...many.log.filter((x) => x[0] !== 'a')].map((x: any) => [x[0], x[1], 0]);
    expect(E.replayLog(many).ok).toBe(false);
    // все анализы подряд: бюджет кончится
    const tests = clone(best);
    const at = tests.log.findIndex((x) => x[0] === 't');
    tests.log = [...tests.log.slice(0, at).filter((x) => x[0] !== 't'), ...Object.keys(B.tests).map((id) => ['t', id, 0] as any), ...tests.log.slice(at).filter((x) => x[0] !== 't')].map((x: any) => [x[0], x[1], 0]);
    expect(E.replayLog(tests).ok).toBe(false);
    // назначения до диагноза
    const early = clone(best);
    const rx = early.log.find((x) => x[0] === 'r')!;
    early.log.splice(1, 0, [...rx] as any);
    early.log = early.log.map((x: any) => [x[0], x[1], 0]);
    expect(err(early)).toBe('impossible_action');
  });

  it('решение по событию без события, пропуск событий, повторное назначение, лишние действия после конца', () => {
    const ev = clone(base);
    ev.log.splice(1, 0, ['e', 0, ev.log[0][2]]);
    expect(err(ev)).toBe('impossible_action');
    // убрать все решения по событиям: игра не пустит дальше обследования
    const skip = clone(base); skip.log = skip.log.filter((x) => x[0] !== 'e' && x[0] !== 'o');
    expect(E.replayLog(skip).ok).toBe(false);
    const rx = clone(base); const i = rx.log.findIndex((x) => x[0] === 'r'); (rx.log[i][1] as number[]).push((rx.log[i][1] as number[])[0]);
    expect(err(rx)).toBe('bad_arg');
    const tail = clone(base); tail.log.push(['z', 0, tail.log[tail.log.length - 1][2]]);
    expect(err(tail)).toBe('impossible_action');
  });

  it('незаконченный приём не засчитывается', () => {
    const cut = clone(base); cut.log = cut.log.slice(0, -1);
    expect(err(cut)).toBe('not_finished');
  });

  it('диагноз неверной длины или вне вариантов', () => {
    const a = clone(base); const i = a.log.findIndex((x) => x[0] === 'd'); (a.log[i][1] as number[]).push(0);
    expect(err(a)).toBe('impossible_action');
    const b = clone(base); const j = b.log.findIndex((x) => x[0] === 'd'); (b.log[j][1] as number[])[0] = 99;
    expect(err(b)).toBe('impossible_action');
  });
});

describe('движок и сохранения', () => {
  it('экраны игры (выбор темы, ответы, общий итог, справка, достижения, сохранение и загрузка) открываются без ошибок', () => {
    for (const built of [false, true]) {
      const g = new Game(5, { built });
      expect(() => g.run(`home = false; cur = 3; render(); revealed = true; render(); revealed = false; finished = true; render();
        finished = false; home = true; render(); openRef(); openAch(); closeModal(); save(); load();`)).not.toThrow();
      // после загрузки сохранения случай остаётся тем же и номера вариантов на месте
      expect(g.run('CS.every(function (C) { return C.vi >= 0 && C.dxI && C.rxI; })')).toBe(true);
    }
  });

  it('сохранение прежней версии (без номеров до перемешивания) даёт тот же журнал', () => {
    for (let bi = 0; bi < E.BASE.length; bi++) {
      const C = E.buildCase(bi, {});
      const old = { ...C, dxI: undefined, rxI: undefined, vi: undefined };
      E.fixLoaded(old);
      expect(old.vi).toBe(C.vi);
      C.dx.forEach((row: any, r: number) => row[1].forEach((_: unknown, j: number) => expect(E.dxCanon(old, r, j)).toBe(E.dxCanon(C, r, j))));
      C.rx.forEach((_: unknown, i: number) => expect(E.rxCanon(old, i)).toBe(E.rxCanon(C, i)));
    }
  });

  it('собранные файлы игры и движка для сервера не устарели (npm run games:build)', () => {
    const r = spawnSync(process.execPath, ['scripts/build-games.mjs', '--check'], { cwd: root, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('Edge Function clinic-report разбирается как TypeScript', () => {
    const src = fs.readFileSync(path.join(root, 'supabase/functions/clinic-report/index.ts'), 'utf8');
    expect(() => transformSync(src, { loader: 'ts' })).not.toThrow();
    expect(src).toMatch(/replayLog/);
    expect(src).toMatch(/clinic_report_verified/);
  });
});
