// Ежедневные тесты: чистая логика (ключи по снимкам, правка ключа, статистика по местам). Без Deno/npm-импортов — тестируется vitest.
import { matchingAnswer, openAnswer, testAnswer } from './answerKey.ts';
import { MATCHING_ROWS, sameComposition, type Answers, type Composition, type TicketKey } from './omrScore.ts';

const byOrder = (a: any, b: any) => (a.order_index || 0) - (b.order_index || 0);
const LETTERS = 'ABCDE';

/** Ключ билета по уже упорядоченным снимкам; у соответствия всегда четыре пункта A–D */
export function keyOfSnapshots(snaps: any[]): { key: TicketKey; comp: Composition } {
  const of = (t: string) => snaps.filter((s) => s.type === t);
  const tests = of('test'), matching = of('matching'), open = of('open');
  const key: TicketKey = {
    tests: tests.map((s) => testAnswer(s)),
    matching: matching.map((s) => {
      const a = matchingAnswer(s);
      return Array.from({ length: MATCHING_ROWS }, (_, i) => a[i] ?? null);
    }),
    open: open.map((s) => openAnswer(s)),
  };
  return { key, comp: { test: tests.length, matching: matching.length, open: open.length } };
}

type Item = { variant: number; position: number; snapshot: any };

function groupVariants<T extends Item>(items: T[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const it of items) {
    if (!m.has(it.variant)) m.set(it.variant, []);
    m.get(it.variant)!.push(it);
  }
  for (const list of m.values()) list.sort((a, b) => a.position - b.position);
  return m;
}

/** Ключи всех вариантов теста; составы вариантов обязаны совпадать */
export function dailyKeys(items: Item[]): { comp: Composition; keys: Record<number, TicketKey> } {
  const keys: Record<number, TicketKey> = {};
  let comp: Composition | null = null;
  for (const [variant, list] of groupVariants(items)) {
    const rank = (t: string) => (t === 'test' ? 0 : t === 'matching' ? 1 : 2);
    for (let i = 1; i < list.length; i++) {
      if (rank(list[i].snapshot.type) < rank(list[i - 1].snapshot.type)) {
        throw new Error(`Порядок мест в варианте ${variant}: сначала тесты, затем соответствия, затем открытые`);
      }
    }
    const r = keyOfSnapshots(list.map((i) => i.snapshot));
    if (comp && !sameComposition(comp, r.comp)) throw new Error('Варианты теста разного состава');
    comp = r.comp;
    keys[variant] = r.key;
  }
  return { comp: comp ?? { test: 0, matching: 0, open: 0 }, keys };
}

/** Снимки с подставленным ключом (вход не меняется): порядок, id и тексты прежние */
export function withKey(snaps: any[], key: TicketKey): any[] {
  let t = 0, m = 0, o = 0;
  return snaps.map((s) => {
    const c = JSON.parse(JSON.stringify(s));
    c.key_edited = true;
    if (c.type === 'test') {
      const letter = key.tests[t++] ?? null;
      const idx = letter ? LETTERS.indexOf(letter) : -1;
      const sorted = [...(c.options || [])].sort(byOrder);
      const target = idx >= 0 ? sorted[idx] : undefined;
      for (const op of c.options || []) op.is_correct = !!target && op === target;
    } else if (c.type === 'matching') {
      const row = key.matching[m++] ?? [];
      const items = c.matching_items || [];
      const left = items.filter((x: any) => x.side === 'left').sort(byOrder);
      const right = items.filter((x: any) => x.side === 'right').sort(byOrder);
      left.forEach((l: any, i: number) => {
        const d = row[i];
        const r = d ? right[Number(d) - 1] : undefined;
        l.correct_match_id = r ? r.id : null;
      });
    } else if (c.type === 'open') {
      const v = key.open[o++] ?? null;
      c.correct_numeric_answer = v === null || v === '' ? null : v;
    }
    return c;
  });
}

export function canEditDailyKey(user: { role?: string }, subjectId: string, assigned: string[] | null): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'subject_admin') return !!assigned?.includes(subjectId);
  return false;
}

export type DailyStatRow = {
  position: number; variants: number[]; questionId: string | null; snapshot: any;
  answered: number; wrong: number; topWrong: string | null; noKey: boolean;
};

const normOpen = (s: string | null | undefined) => (s ?? '').trim().replace(/^0+(?=\d)/, '');

export function dailyStats(
  checks: Array<{ ticket: number; answers: Answers; ok: { tests: boolean[]; matching: boolean[][]; open: boolean[] } }>,
  items: Array<{ variant: number; position: number; question_id: string | null; snapshot: any }>,
): DailyStatRow[] {
  type Acc = DailyStatRow & { counts: Map<string, number>; noKeyAll: boolean };
  const rows = new Map<string, Acc>();
  const byVariant = groupVariants(items);

  for (const [variant, list] of byVariant) {
    const ordered = [
      ...list.filter((i) => i.snapshot.type === 'test'),
      ...list.filter((i) => i.snapshot.type === 'matching'),
      ...list.filter((i) => i.snapshot.type === 'open'),
    ];
    const { key } = keyOfSnapshots(list.map((i) => i.snapshot));
    const mine = checks.filter((c) => c.ticket === variant);
    const nT = key.tests.length, nM = key.matching.length;

    ordered.forEach((it, place) => {
      const rk = it.question_id ?? `${variant}:${it.position}`;
      let acc = rows.get(rk);
      if (!acc) {
        acc = { position: it.position, variants: [], questionId: it.question_id, snapshot: it.snapshot, answered: 0, wrong: 0, topWrong: null, noKey: true, counts: new Map(), noKeyAll: true };
        rows.set(rk, acc);
      }
      if (!acc.variants.includes(variant)) acc.variants.push(variant);
      acc.position = Math.min(acc.position, it.position);

      const t = place < nT ? 'test' : place < nT + nM ? 'matching' : 'open';
      const i = t === 'test' ? place : t === 'matching' ? place - nT : place - nT - nM;
      const miss = t === 'test' ? key.tests[i] === null
        : t === 'matching' ? key.matching[i].every((k) => k === null)
        : key.open[i] === null;
      if (miss) return;
      acc.noKeyAll = false;

      for (const c of mine) {
        let answered = false, wrong = false, shown: string | null = null;
        if (t === 'test') {
          const a = c.answers.tests[i];
          answered = a !== null && a !== undefined;
          wrong = answered && !c.ok.tests[i];
          shown = a ?? null;
        } else if (t === 'matching') {
          const row = c.answers.matching[i] ?? [];
          answered = row.some((x) => x !== null && x !== undefined);
          wrong = answered && key.matching[i].some((k, r) => k !== null && !c.ok.matching[i]?.[r]);
          shown = Array.from({ length: MATCHING_ROWS }, (_, r) => row[r] ?? '·').join('');
        } else {
          const a = normOpen(c.answers.open[i]);
          answered = a !== '';
          wrong = answered && !c.ok.open[i];
          shown = a;
        }
        if (!answered) continue;
        acc.answered++;
        if (wrong) {
          acc.wrong++;
          acc.counts.set(shown!, (acc.counts.get(shown!) ?? 0) + 1);
        }
      }
    });
  }

  const out: DailyStatRow[] = [];
  for (const a of rows.values()) {
    let top: string | null = null, best = 0;
    for (const [v, n] of a.counts) if (n > best || (n === best && top !== null && v < top)) { top = v; best = n; }
    const { counts: _c, noKeyAll, ...row } = a;
    out.push({ ...row, variants: [...row.variants].sort((x, y) => x - y), topWrong: top, noKey: noKeyAll });
  }
  const rate = (r: DailyStatRow) => (r.answered ? r.wrong / r.answered : 0);
  return out.sort((a, b) => Number(a.noKey) - Number(b.noKey) || rate(b) - rate(a) || a.position - b.position);
}

/** Место в билете набора: у каждого ученика свои вопросы, но место (а с ним тема) общее — свод считается по месту */
/** Местный день съёмки `YYYY-MM-DD`; tzMin — смещение как у `Date.getTimezoneOffset()` (UTC+5 → -300). */
function localDay(iso: string, tzMin: number): string {
  return new Date(new Date(iso).getTime() - tzMin * 60000).toISOString().slice(0, 10);
}

/** Дни съёмки набора с числом работ, свежие первыми (чтобы разделить классы, которым давали один набор). */
export function checkDays(createdAts: string[], tzMin: number): Array<{ day: string; count: number }> {
  const m = new Map<string, number>();
  for (const t of createdAts) { const d = localDay(t, tzMin); m.set(d, (m.get(d) ?? 0) + 1); }
  return [...m.entries()].map(([day, count]) => ({ day, count })).sort((a, b) => (a.day < b.day ? 1 : -1));
}

export function inCheckDay(createdAt: string, day: string, tzMin: number): boolean {
  return localDay(createdAt, tzMin) === day;
}

export type BatchStatRow = {
  position: number; topic: string | null; answered: number; wrong: number; noKey: boolean;
  /** Вопросы этого места, где были ошибки (самые «ошибочные» первыми) */
  questions: DailyStatRow[];
};

export function batchStats(
  checks: Parameters<typeof dailyStats>[0],
  items: Parameters<typeof dailyStats>[1],
): BatchStatRow[] {
  const by = new Map<number, BatchStatRow & { topics: Map<string, number> }>();
  for (const r of dailyStats(checks, items)) {
    let b = by.get(r.position);
    if (!b) {
      b = { position: r.position, topic: null, answered: 0, wrong: 0, noKey: true, questions: [], topics: new Map() };
      by.set(r.position, b);
    }
    b.answered += r.answered;
    b.wrong += r.wrong;
    if (!r.noKey) b.noKey = false;
    if (r.wrong > 0) b.questions.push(r);
    const name = r.snapshot?.topic_name;
    if (typeof name === 'string' && name) b.topics.set(name, (b.topics.get(name) ?? 0) + 1);
  }
  const out: BatchStatRow[] = [];
  for (const { topics, ...b } of by.values()) {
    let top: string | null = null, best = 0;
    for (const [n, c] of topics) if (c > best || (c === best && top !== null && n < top)) { top = n; best = c; }
    b.questions.sort((x, y) => y.wrong - x.wrong || x.position - y.position);
    out.push({ ...b, topic: top });
  }
  const rate = (r: BatchStatRow) => (r.answered ? r.wrong / r.answered : 0);
  return out.sort((a, b) => Number(a.noKey) - Number(b.noKey) || rate(b) - rate(a) || a.position - b.position);
}

/** Строка daily_tests для каталога */
export interface DailyTreeRow { id: string; group_kind: 'intensive' | 'standard'; slot: string | null; section: string; title: string; order_index: number; comp: Composition }
export interface DailyTreeSection { name: string; tests: Array<{ id: string; title: string; comp: Composition }> }
/** Вид группы → время группы (slot; null — без времени, шаг не показывается) → раздел → тесты */
export interface DailyTreeGroup { kind: 'intensive' | 'standard'; slots: Array<{ slot: string | null; sections: DailyTreeSection[] }> }

/** Каталог одного предмета: виды групп (интенсив, стандарт), в них время группы по порядку (без времени — последним), разделы и тесты по order_index */
export function dailyGroups(rows: DailyTreeRow[]): DailyTreeGroup[] {
  const sections = (list: DailyTreeRow[]): DailyTreeSection[] => {
    const secs = new Map<string, { min: number; tests: DailyTreeRow[] }>();
    for (const t of list) {
      const e = secs.get(t.section) ?? { min: t.order_index, tests: [] };
      e.min = Math.min(e.min, t.order_index);
      e.tests.push(t);
      secs.set(t.section, e);
    }
    return [...secs.entries()].sort((a, b) => a[1].min - b[1].min || a[0].localeCompare(b[0], 'ru')).map(([name, e]) => ({
      name,
      tests: e.tests.sort((a, b) => a.order_index - b.order_index || a.title.localeCompare(b.title, 'ru')).map((t) => ({ id: t.id, title: t.title, comp: t.comp })),
    }));
  };
  const slotOf = (t: DailyTreeRow) => (t.slot ?? '').trim() || null;
  return (['intensive', 'standard'] as const).map((kind) => {
    const list = rows.filter((x) => x.group_kind === kind);
    const names = [...new Set(list.map(slotOf))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'ru', { numeric: true })));
    return { kind, slots: names.map((slot) => ({ slot, sections: sections(list.filter((t) => slotOf(t) === slot)) })) };
  }).filter((g) => g.slots.length);
}
