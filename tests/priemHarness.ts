// Прогон игры «Приём пациента» без браузера: настоящий app.js в vm с заглушками DOM.
// Сценарий «нажимает» кнопки так же, как игрок (обработчики onclick из bind), поэтому проверяется
// именно то, что видит игрок. Случай выбирается каноническими номерами (до перемешивания),
// чтобы сценарий не зависел от порядка кнопок. Используют tests/priemGolden.test.ts и tests/priemEngine.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { buildSync } from 'esbuild';

const root = path.resolve(__dirname, '..');
export const GAME_SRC = path.join(root, 'games-src/priem-patsienta/app.js');
export const ENGINE_SRC = path.join(root, 'games-src/priem-patsienta/engine.js');

/** Детерминированный генератор (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Скрипты игры в порядке index.html: engine.js (если уже есть) как глобальный PRIEM, затем app.js */
export function gameScripts(built = false): string[] {
  if (built) {
    // Как в браузере: собранные npm run games:build файлы из public
    const pub = path.join(root, 'public/games/priem-patsienta');
    return ['engine.js', 'app.js'].map((f) => fs.readFileSync(path.join(pub, f), 'utf8'));
  }
  const out: string[] = [];
  if (fs.existsSync(ENGINE_SRC)) {
    const r = buildSync({ entryPoints: [ENGINE_SRC], bundle: true, format: 'iife', globalName: 'PRIEM', write: false, target: 'es2017', charset: 'utf8' });
    out.push(r.outputFiles[0].text);
  }
  out.push(fs.readFileSync(GAME_SRC, 'utf8'));
  return out;
}

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

class El {
  dataset: Record<string, string>;
  style: Any = {};
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  onclick: Any = null;
  innerHTML = '';
  textContent = '';
  id = '';
  className = '';
  value = '';
  disabled = false;
  parentNode: Any = null;
  constructor(private g: Game, dataset: Record<string, string> = {}) { this.dataset = dataset; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  querySelectorAll(sel: string) { const l = this.g.synth(sel); this.g.reg.set(sel, l); return l; }
  querySelector() { return new El(this.g); }
  appendChild(x: Any) { return x; }
  insertBefore(x: Any) { return x; }
  remove() {}
  setAttribute() {}
  getAttribute() { return null; }
  addEventListener() {}
  contains() { return false; }
  closest() { return null; }
  focus() {}
  scrollIntoView() {}
}

/** Одна загрузка игры (свой vm-контекст, свой Math.random) */
export class Game {
  ctx: Any;
  reg = new Map<string, El[]>();
  byId = new Map<string, El>();
  timers: { id: number; f: () => void }[] = [];
  reports: Any[] = [];
  private tid = 0;

  constructor(seed: number, opts: { classKeys?: string[]; built?: boolean } = {}) {
    const store = new Map<string, string>();
    const doc = {
      getElementById: (id: string) => {
        let e = this.byId.get(id);
        if (!e) { e = new El(this); e.id = id; this.byId.set(id, e); }
        return e;
      },
      createElement: () => new El(this),
      querySelector: () => new El(this),
      querySelectorAll: () => [],
      addEventListener() {},
      body: new El(this),
      head: new El(this),
      fonts: null,
      elementFromPoint: () => null,
    };
    const ctx: Any = {
      document: doc,
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => { store.set(k, String(v)); },
        removeItem: (k: string) => { store.delete(k); },
      },
      setTimeout: (f: () => void) => { const id = ++this.tid; this.timers.push({ id, f }); return id; },
      clearTimeout: (id: number) => { this.timers = this.timers.filter((t) => t.id !== id); },
      setInterval: () => 0,
      clearInterval() {},
      innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1, scrollY: 0,
      scrollTo() {},
      navigator: { userAgent: 'test' },
      location: { search: '', href: 'http://test/', pathname: '/' },
      XMLHttpRequest: class { open() {} setRequestHeader() {} send() {} },
      getComputedStyle: () => ({}),
      Element: El,
      addEventListener() {},
      console,
    };
    ctx.window = ctx;
    if (opts.classKeys) {
      ctx.CLASS = {
        code: 'TEST', keys: opts.classKeys, modes: ['norm', 'hard'], ready: true,
        homeView: () => '',
        report: (...a: Any[]) => { this.reports.push(a); },
      };
    }
    vm.createContext(ctx);
    ctx.__rnd = rng(seed);
    vm.runInContext('Math.random = __rnd; Date.now = (function(){ var t = 1700000000000; return function(){ return t += 1000; }; })();', ctx);
    this.ctx = ctx;
    for (const src of gameScripts(opts.built)) vm.runInContext(src, ctx);
    this.timers = []; // проверка «главный экран не виден» и прочее при загрузке не нужны
  }

  run(code: string): Any { return vm.runInContext(code, this.ctx); }

  /** Кнопки по селектору [data-…] — сколько бы их ни было в настоящей разметке */
  synth(sel: string): El[] {
    const m = /^\[data-(\w+)\]$/.exec(sel);
    if (!m) return [];
    const k = m[1];
    const mk = (d: Record<string, string>) => new El(this, d);
    const range = (n: number) => [...Array(n).keys()];
    switch (k) {
      case 'i': case 'x': return range(80).map((i) => mk({ [k]: String(i) }));
      case 'ev': case 'fu': return range(12).map((i) => mk({ [k]: String(i) }));
      case 'z': return (this.run('Object.keys(ZONES)') as string[]).map((z) => mk({ z }));
      case 't': return (this.run('TESTS.map(function(t){return t[0]})') as string[]).map((t) => mk({ t }));
      case 'r': return range(8).flatMap((r) => range(12).map((j) => mk({ r: String(r), j: String(j) })));
      case 'mode': return ['norm', 'hard'].map((mode) => mk({ mode }));
      default: return [];
    }
  }

  flush() {
    for (let n = 0; n < 100 && this.timers.length; n++) {
      const t = this.timers.shift()!;
      t.f();
    }
  }

  click(sel: string, key: string, val: string | number) {
    const l = this.reg.get(sel) || [];
    const e = l.find((x) => x.dataset[key] === String(val));
    if (!e || !e.onclick) throw new Error(`нет кнопки ${sel} ${key}=${val}`);
    e.onclick({ target: e });
    this.flush();
  }

  clickId(id: string) {
    const e = this.byId.get(id);
    if (!e || !e.onclick) throw new Error(`нет кнопки #${id}`);
    e.onclick({ target: e });
    this.flush();
  }
}

export type Strategy = 'best' | 'worst' | 'rand';

export interface PlayResult {
  key: string;
  name: string;
  pts: number;
  ph: number;
  hard: boolean;
  /** Журнал действий из состояния случая (появляется после выделения движка) */
  log: Any;
  vi: Any;
  reports: Any[];
}

const EVP: Record<string, number> = { best: 10, ok: 0, bad: -5, danger: -10 };

/**
 * Пройти случай bi от выбора режима до «Что было дальше». Выбор действий — по стратегии:
 * best — всё нужное и лучшие решения, worst — ненужное и худшие, rand — случайно (с повторами и лишними нажатиями).
 */
export function playCase(bi: number, strategy: Strategy, seed: number, hard: boolean, opts: { classMode?: boolean; built?: boolean } = {}): PlayResult {
  const g0 = new Game(seed, { built: opts.built });
  const key: string = g0.run(`BASE[${bi}].key`);
  const g = opts.classMode ? new Game(seed, { classKeys: [key], built: opts.built }) : g0;
  const R = rng(seed * 7919 + 17);
  const pick = <T>(a: T[]): T => a[Math.floor(R() * a.length)];
  const perm = <T>(a: T[]): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

  g.run(`home = false; cur = ${bi}; render();`);
  const C = () => g.run('CS[cur]');
  const S = () => g.run('ST[cur]');
  g.click('[data-mode]', 'mode', hard ? 'hard' : 'norm');

  const choose = (opts: Any[]): number => {
    const idx = opts.map((_: Any, j: number) => j);
    if (strategy === 'rand') return pick(idx);
    const score = (j: number) => EVP[opts[j][1]];
    const sorted = [...idx].sort((a, b) => (strategy === 'best' ? score(b) - score(a) : score(a) - score(b)) || a - b);
    return sorted[0];
  };
  const events = () => {
    for (let n = 0; n < 20 && S().ev; n++) {
      const s = S();
      if (!s.fb) {
        const e = C().events.find((x: Any) => x.id === s.ev.id);
        g.click('[data-ev]', 'ev', choose(e.opts));
      }
      g.clickId('evOk');
    }
  };

  // Расспрос: кнопки по каноническому номеру вопроса
  {
    const c = C();
    const ix = (canon: number) => c.ask.findIndex((q: Any) => q[3] === canon);
    const canon = c.ask.map((q: Any) => q[3]).sort((a: number, b: number) => a - b);
    const key = (k: number) => !!c.ask[ix(k)][2];
    let list: number[];
    if (strategy === 'best') list = canon.filter(key);
    else if (strategy === 'worst') list = [...canon.filter((k: number) => !key(k)), ...canon.filter(key)];
    else list = perm(canon).slice(0, Math.floor(R() * (canon.length + 1))).flatMap((k) => (R() < 0.15 ? [k, k] : [k]));
    for (const k of list) {
      if (S().ph !== 0) break;
      const s = S();
      if (s.asked.includes(ix(k)) || (c.askLimit != null && s.asked.length >= c.askLimit)) { if (strategy !== 'rand') continue; }
      g.click('[data-i]', 'i', ix(k));
      events();
    }
    g.clickId('cxNext'); events();
  }
  // Осмотр
  {
    const c = C();
    const zs = Object.keys(c.exam);
    const isK = (z: string) => !!c.exam[z][1];
    let list: string[];
    if (strategy === 'best') list = zs.filter(isK);
    else if (strategy === 'worst') list = [...zs.filter((z) => !isK(z)), ...zs.filter(isK)];
    else list = perm(zs).slice(0, Math.floor(R() * (zs.length + 1)));
    for (const z of list) {
      const s = S();
      if (strategy !== 'rand' && (s.exam.includes(z) || s.exam.length >= c.examLimit)) continue;
      g.click('[data-z]', 'z', z);
      events();
    }
    g.clickId('cxNext'); events();
  }
  // Обследование
  {
    const c = C();
    const ids = Object.keys(c.tests);
    const k = (id: string) => c.tests[id][1];
    let list: string[];
    if (strategy === 'best') list = ids.filter((id) => k(id) === 1);
    else if (strategy === 'worst') list = [...ids.filter((id) => k(id) < 0), ...ids.filter((id) => k(id) === 0)];
    else list = perm(ids).slice(0, Math.floor(R() * (ids.length + 1)));
    for (const id of list) {
      if (strategy !== 'rand' && S().tests.includes(id)) continue;
      g.click('[data-t]', 't', id);
      events();
    }
    for (let n = 0; n < 20 && S().ph === 2; n++) { g.clickId('cxNext'); events(); }
  }
  // Диагноз
  {
    const c = C();
    c.dx.forEach((row: Any, r: number) => {
      const ok = row[2];
      const wrong = row[1].map((_: Any, j: number) => j).filter((j: number) => j !== ok);
      const j = strategy === 'best' ? ok : strategy === 'worst' ? wrong[0] : pick(row[1].map((_: Any, jj: number) => jj));
      const press = (jj: number) => {
        const btn = (g.reg.get('[data-r]') || []).find((b) => b.dataset.r === String(r) && b.dataset.j === String(jj))!;
        btn.onclick({ target: btn }); g.flush();
      };
      // В случайной стратегии игрок иногда передумывает: сначала другой вариант, потом окончательный
      if (strategy === 'rand' && R() < 0.3) press(pick(row[1].map((_: Any, jj: number) => jj)));
      press(j);
    });
    g.clickId('cxDx'); events();
    g.clickId('cxNext'); events();
  }
  // Назначения
  {
    const c = C();
    const idx = c.rx.map((_: Any, i: number) => i);
    const good = (i: number) => c.rx[i][1] === 1;
    let list: number[];
    if (strategy === 'best') list = idx.filter(good);
    else if (strategy === 'worst') list = idx.filter((i: number) => !good(i));
    else { list = perm(idx).slice(0, 1 + Math.floor(R() * idx.length)); if (R() < 0.3) list.push(list[0], list[0]); }
    if (!list.length) list = [idx[0]];
    for (const i of list) g.click('[data-x]', 'x', i);
    if (!S().rx.length) g.click('[data-x]', 'x', idx[0]);
    g.clickId('cxRx'); events();
  }
  // Повторный визит или итог
  {
    const fl = () => g.run('fuList(CS[cur], ST[cur])') as Any[];
    if (fl().length && !S().fuDone) {
      g.clickId('cxFu');
      for (let n = 0; n < 10 && S().ph < 5; n++) {
        const f = fl()[S().fu];
        g.click('[data-fu]', 'fu', choose(f.opts));
        g.clickId('cxFuNext');
      }
    } else g.clickId('cxEnd');
  }
  const s = S();
  return { key, name: C().name, pts: s.pts, ph: s.ph, hard: !!s.hard, log: s.log ?? null, vi: C().vi ?? null, reports: g.reports };
}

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
