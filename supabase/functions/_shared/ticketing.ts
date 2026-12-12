// Чистая логика подбора билетов и меню Telegram-бота (без внешних зависимостей —
// можно тестировать в Node и запускать в Deno).

export interface Settings {
  testCount: number;
  matchingCount: number;
  openCount: number;
  ticketCount: number;
  shuffleOptions: boolean;
  shuffleMatching: boolean;
  title: string;
  /** Английский: сколько текстов для чтения и с пропусками в билете. Вопросы текстов входят в testCount (по PASSAGE_SIZE на текст) */
  readingCount?: number;
  clozeCount?: number;
}

/** Вопросов в одном тексте; текст с меньшим числом вопросов в билет не берётся */
export const PASSAGE_SIZE = 8;

/** Сколько отдельных тестов (без вопросов к текстам) в билете; без текстов — все testCount */
export function singleTests(s: Pick<Settings, 'testCount' | 'readingCount' | 'clozeCount'>): number {
  return s.testCount - PASSAGE_SIZE * ((s.readingCount ?? 0) + (s.clozeCount ?? 0));
}

export const DEFAULT_SETTINGS: Settings = {
  testCount: 10,
  matchingCount: 2,
  openCount: 3,
  ticketCount: 2,
  shuffleOptions: true,
  shuffleMatching: true,
  title: 'Экзаменационные билеты',
};

export const LIMITS = { perType: 100, tickets: 20 };

// Ограничения для обычных пользователей (сайт, бот и Mini App): билетов за раз, вопросов в одном билете, наборов в сутки.
// Администраторы не ограничены. На стороне базы то же проверяет триггер enforce_generation_limits.
export const TG_LIMITS = { perType: 50, tickets: 4, total: 50, perDay: 5 };

export type Rnd = () => number;

export function shuffle<T>(arr: T[], rnd: Rnd = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** test — только отдельные тесты, вопросы к текстам считаются блоками в reading / cloze */
export function poolStats(all: Array<{ type: string; passage_id?: string | null }>) {
  const blocks = passageBlocks(all);
  return {
    total: all.length,
    test: all.filter((x) => x.type === 'test' && !x.passage_id).length,
    matching: all.filter((x) => x.type === 'matching').length,
    open: all.filter((x) => x.type === 'open').length,
    reading: blocks.reading.length,
    cloze: blocks.cloze.length,
  };
}

export function checkSettings(s: Settings, limits: { perType: number; tickets: number; total?: number } = LIMITS): string | null {
  if (s.testCount + s.matchingCount + s.openCount === 0) return 'Задайте хотя бы один вопрос в билете';
  if (singleTests(s) < 0) return 'Тестов в билете меньше, чем вопросов в выбранных текстах (в каждом тексте их 8)';
  if (s.ticketCount < 1) return 'Количество билетов должно быть не менее 1';
  if (s.testCount > limits.perType || s.matchingCount > limits.perType || s.openCount > limits.perType) {
    return `Не больше ${limits.perType} вопросов каждого типа в билете`;
  }
  if (limits.total && s.testCount + s.matchingCount + s.openCount > limits.total) return `Не больше ${limits.total} вопросов в одном билете`;
  if (s.ticketCount > limits.tickets) return `Не больше ${limits.tickets} билетов за один раз`;
  return null;
}

export type PoolStats = ReturnType<typeof poolStats>;
/** Статистика пула для fitSettings: счётчики текстов можно не указывать (предметы без текстов) */
export type FitStats = Omit<PoolStats, 'reading' | 'cloze'> & { reading?: number; cloze?: number };

// Подгоняет состав билета под то, что есть в выбранных темах: если вопросов какого-то
// вида меньше, чем запрошено, берём сколько есть (в билет попадёт меньше вопросов этого вида).
// error — только если подходящих вопросов нет вообще.
export function fitSettings(stats: FitStats, s: Settings): { settings: Settings; notes: string[]; error: string | null } {
  const notes: string[] = [];
  const fit = (want: number, have: number, label: string) => {
    if (want <= have) return want;
    notes.push(`${label}: в билете ${have} из ${want} (в выбранных темах их только ${have})`);
    return have;
  };
  const hasPassages = s.readingCount !== undefined || s.clozeCount !== undefined;
  const readingCount = fit(s.readingCount ?? 0, stats.reading ?? 0, 'Тексты для чтения');
  const clozeCount = fit(s.clozeCount ?? 0, stats.cloze ?? 0, 'Тексты с пропусками');
  const singles = fit(Math.max(0, singleTests(s)), stats.test, 'Тестовые вопросы');
  const testCount = PASSAGE_SIZE * (readingCount + clozeCount) + singles;
  const matchingCount = fit(s.matchingCount, stats.matching, 'Задания на соответствие');
  const openCount = fit(s.openCount, stats.open, 'Открытые вопросы');
  // Каждому варианту нужны свои вопросы: если на все варианты их не хватает, часть вопросов повторится
  const repeats = (count: number, have: number, label: string) => {
    if (s.ticketCount > 1 && count > 0 && count * s.ticketCount > have) {
      notes.push(`${label}: на ${s.ticketCount} вариантов нужно ${count * s.ticketCount}, а в выбранных темах их ${have} — часть вопросов повторится в разных вариантах (выберите больше тем или уменьшите число вариантов)`);
    }
  };
  const repeatsText = (count: number, have: number, label: string) => {
    if (s.ticketCount > 1 && count > 0 && count * s.ticketCount > have) {
      notes.push(`${label}: на ${s.ticketCount} вариантов нужно ${count * s.ticketCount}, а в выбранных темах их ${have} — текст повторится в разных вариантах (выберите больше тем или уменьшите число вариантов)`);
    }
  };
  repeatsText(readingCount, stats.reading ?? 0, 'Тексты для чтения');
  repeatsText(clozeCount, stats.cloze ?? 0, 'Тексты с пропусками');
  repeats(singles, stats.test, 'Тестовые вопросы');
  repeats(matchingCount, stats.matching, 'Задания на соответствие');
  repeats(openCount, stats.open, 'Открытые вопросы');
  const error = testCount + matchingCount + openCount === 0 ? 'В выбранных темах нет вопросов нужных видов' : null;
  return { settings: { ...s, testCount, matchingCount, openCount, ...(hasPassages ? { readingCount, clozeCount } : {}) }, notes, error };
}

// Ошибка только если составить билет вообще не из чего
export function checkPool(stats: FitStats, s: Settings): string | null {
  return fitSettings(stats, s).error;
}

// Снимок вопроса для билета (тот же формат, что у сайта)
export function toSnapshot(q: any, s: Pick<Settings, 'shuffleOptions' | 'shuffleMatching'>, rnd: Rnd = Math.random) {
  let options = q.options;
  if (q.type === 'test' && q.options && q.options.length > 0) {
    const sorted = [...q.options].sort((a: any, b: any) => (a.order_index || 0) - (b.order_index || 0));
    const used = s.shuffleOptions ? shuffle(sorted, rnd) : sorted;
    options = used.map((o: any, i: number) => ({
      id: o.id,
      text: o.text,
      text_ru: o.text_ru || o.text,
      text_tg: o.text_tg || o.text_ru || o.text,
      image_url: o.image_url,
      is_correct: !!o.is_correct,
      order_index: i + 1,
    }));
  }
  let matching = q.matching_items;
  if (q.type === 'matching' && q.matching_items && q.matching_items.length > 0) {
    const left = q.matching_items.filter((m: any) => m.side === 'left').sort((a: any, b: any) => (a.order_index || 0) - (b.order_index || 0));
    const right = q.matching_items.filter((m: any) => m.side === 'right');
    const rightUsed = s.shuffleMatching ? shuffle(right, rnd) : [...right].sort((a: any, b: any) => (a.order_index || 0) - (b.order_index || 0));
    const mapItem = (m: any, i: number) => ({
      id: m.id,
      side: m.side,
      text: m.text,
      text_ru: m.text_ru || m.text,
      text_tg: m.text_tg || m.text_ru || m.text,
      image_url: m.image_url,
      correct_match_id: m.correct_match_id ?? null,
      order_index: i + 1,
    });
    matching = [...left.map(mapItem), ...rightUsed.map(mapItem)];
  }
  // Вопрос к тексту (английский): снимок самодостаточен — текст лежит в нём. У остальных вопросов этих ключей нет.
  const passage = Array.isArray(q.passage) ? q.passage[0] : q.passage;
  const withPassage = q.passage_id && passage?.content !== undefined
    ? { passage: { id: passage.id ?? q.passage_id, kind: passage.kind, title: passage.title ?? '', content: passage.content }, passage_order: q.passage_order }
    : {};
  return {
    id: q.id,
    type: q.type,
    content: q.content,
    content_ru: q.content_ru || q.content,
    content_tg: q.content_tg || q.content_ru || q.content,
    image_url: q.image_url,
    correct_numeric_answer: q.correct_numeric_answer,
    chapter_name: q.chapter?.name,
    topic_name: q.topic?.name,
    options,
    matching_items: matching,
    ...withPassage,
  };
}

// Порядок вопросов внутри темы — как в исходном сборнике: num (номер в теме),
// затем seq (порядок вставки), дата создания и id (если этих колонок ещё нет).
function compareInTopic(a: any, b: any): number {
  const na = a.num ?? null, nb = b.num ?? null;
  if (na !== null && nb !== null && na !== nb) return Number(na) - Number(nb);
  const sa = a.seq ?? null, sb = b.seq ?? null;
  if (sa !== null && sb !== null && sa !== sb) return Number(sa) - Number(sb);
  const ca = a.created_at || '', cb = b.created_at || '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
}

const randInt = (n: number, rnd: Rnd) => Math.floor(rnd() * n);

/** Сколько раз вопрос уже попадал в билеты (question_usage.times_used; нет данных — 0) */
export function usageOf(q: any): number {
  const u = Array.isArray(q?.usage) ? q.usage[0] : q?.usage;
  const n = Number(u?.times_used);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Сколько случайных сдвигов сравнивается в запасном режиме при поиске наименее использованных вопросов */
export const FRESH_TRIES = 24;

/**
 * Начала `slots` непересекающихся полос по T соседних вопросов с наименьшим суммарным числом
 * использований (динамическое программирование). Целая часть стоимости — использования, поэтому
 * менее использованные вопросы всегда предпочтительнее; случайный шум меньше единицы лишь
 * разводит равные варианты. Результат — по возрастанию позиции.
 */
function freshestStrips(list: any[], slots: number, T: number, rnd: Rnd): number[] {
  const L = list.length;
  const starts = L - T + 1; // допустимые начала полос: 0..L-T
  const cost: number[] = [];
  for (let p = 0; p < starts; p++) {
    let c = 0;
    for (let k = 0; k < T; k++) c += usageOf(list[p + k]);
    cost.push(c + (rnd() * 0.999) / slots);
  }
  // f[s][i] — минимальная стоимость s полос с началами не раньше i
  const f: number[][] = Array.from({ length: slots + 1 }, () => new Array(starts + T + 1).fill(Infinity));
  for (let i = 0; i < f[0].length; i++) f[0][i] = 0;
  for (let s = 1; s <= slots; s++) {
    for (let i = starts - 1; i >= 0; i--) {
      const take = i + T < f[s - 1].length ? cost[i] + f[s - 1][i + T] : Infinity;
      f[s][i] = Math.min(f[s][i + 1], take);
    }
  }
  const out: number[] = [];
  let i = 0;
  for (let s = slots; s > 0; s--) {
    while (i < starts && f[s][i] === f[s][i + 1]) i++;
    out.push(i);
    i += T;
  }
  return out;
}

// Случайно делит total на parts неотрицательных частей
function randomComposition(total: number, parts: number, rnd: Rnd): number[] {
  const out = new Array(parts).fill(0);
  for (let i = 0; i < total; i++) out[randInt(parts, rnd)]++;
  return out;
}

// Делит quota целых позиций между элементами пропорционально весу w, не превышая cap.
// Дробные остатки разыгрываются случайно с вероятностью, пропорциональной остатку.
function allocateProportional(quota: number, items: Array<{ w: number; cap: number }>, rnd: Rnd): number[] {
  const alloc = items.map(() => 0);
  let remaining = quota;
  while (remaining > 0) {
    const active = items.map((_, i) => i).filter((i) => alloc[i] < items[i].cap);
    if (active.length === 0) break;
    const totalW = active.reduce((s, i) => s + items[i].w, 0);
    const frac: Array<{ i: number; f: number }> = [];
    let given = 0;
    for (const i of active) {
      const ideal = (remaining * items[i].w) / totalW;
      const add = Math.min(Math.floor(ideal), items[i].cap - alloc[i]);
      alloc[i] += add;
      given += add;
      if (alloc[i] < items[i].cap) frac.push({ i, f: ideal - Math.floor(ideal) });
    }
    remaining -= given;
    // Остаток: выбор без возвращения, шанс пропорционален дробной части (Efraimidis–Spirakis)
    const keyed = frac.map(({ i, f }) => ({ i, k: Math.pow(rnd() || 1e-12, 1 / (f + 1e-6)) })).sort((a, b) => b.k - a.k);
    for (const { i } of keyed) {
      if (remaining === 0) break;
      if (alloc[i] < items[i].cap) {
        alloc[i]++;
        remaining--;
      }
    }
  }
  return alloc;
}

// Глава с таким числом выбранных вопросов (одного вида) и больше выбирается случайно по всему пулу
export const LARGE_CHAPTER = 100;

// Позиции главы по темам. Сначала каждой теме по одной (если квоты хватает на все; иначе — случайным
// темам, шанс пропорционален размеру), остальное: в большой главе — случайно по вопросам пула
// (тема выпадает с шансом, пропорциональным числу её вопросов), в малой — пропорционально размеру.
function allocateInChapter(quota: number, items: Array<{ w: number; cap: number; f?: number }>, large: boolean, rnd: Rnd): number[] {
  const alloc = items.map(() => 0);
  const eligible = items.map((_, i) => i).filter((i) => items[i].cap > 0);
  if (quota >= eligible.length) {
    eligible.forEach((i) => { alloc[i] = 1; });
  } else {
    const keyed = eligible.map((i) => ({ i, k: Math.pow(rnd() || 1e-12, 1 / items[i].w) })).sort((a, b) => b.k - a.k);
    keyed.slice(0, quota).forEach(({ i }) => { alloc[i] = 1; });
  }
  let remaining = quota - alloc.reduce((a, b) => a + b, 0);
  if (remaining <= 0) return alloc;
  if (large) {
    while (remaining > 0) {
      const open = items.map((_, i) => i).filter((i) => alloc[i] < items[i].cap);
      if (open.length === 0) break;
      const wt = (i: number) => items[i].w * (items[i].f ?? 1);
      let r = rnd() * open.reduce((s, i) => s + wt(i), 0);
      let pick = open[open.length - 1];
      for (const i of open) {
        r -= wt(i);
        if (r < 0) { pick = i; break; }
      }
      alloc[pick]++;
      remaining--;
    }
    return alloc;
  }
  const rest = allocateProportional(remaining, items.map((it, i) => ({ w: it.w, cap: it.cap - alloc[i] })), rnd);
  return alloc.map((a, i) => a + rest[i]);
}

/**
 * Параллельный подбор вопросов одного вида для ticketCount билетов.
 * Возвращает матрицу [билет][позиция] -> вопрос.
 *
 * Основной режим (в темах хватает вопросов, чтобы раздать всем билетам разные):
 * - позиции делятся между главами пропорционально охвату (выбранные / все вопросы главы; при
 *   полном выборе — поровну); внутри большой главы (от LARGE_CHAPTER вопросов) вопросы берутся
 *   случайно из всего пула главы, в малой — темы делят позиции пропорционально размеру; каждой
 *   выбранной теме достаётся хотя бы одна позиция, если квоты главы хватает;
 * - позиция j во всех билетах берётся из одной темы соседними вопросами:
 *   билет 1 — вопрос №35, билет 2 — №36, билет 3 — №37 и т.д.;
 * - ни один вопрос не повторяется ни внутри билета, ни между билетами.
 *
 * Запасной режим (тем слишком мало вопросов для основного):
 * весь пул по порядку сборника, позиции — равномерно разнесённые «полосы» соседних вопросов,
 * билет k берёт k-й вопрос полосы. Внутри билета повторов нет никогда; между билетами вопросы
 * повторяются только когда пул исчерпан (и тогда используются все вопросы пула).
 */
export function pickParallel(
  pool: any[], count: number, ticketCount: number, rnd: Rnd = Math.random,
  /** Все вопросы этого вида в каждой главе (chapter_id → число); без него охват глав считается равным */
  totals?: Record<string, number>,
): any[][] {
  const T = ticketCount;
  const tickets: any[][] = Array.from({ length: T }, () => []);
  const P = Math.min(count, pool.length);
  if (P <= 0 || T <= 0) return tickets;

  // Группировка по темам, темы — по порядку глав и параграфов, вопросы — по порядку сборника
  const byTopic = new Map<string, any[]>();
  for (const q of pool) {
    const key = q.topic_id || '—';
    if (!byTopic.has(key)) byTopic.set(key, []);
    byTopic.get(key)!.push(q);
  }
  const topics = [...byTopic.entries()].map(([id, list]) => {
    const sorted = [...list].sort(compareInTopic);
    const f = sorted[0];
    return { id, list: sorted, chapterOrder: f?.chapter?.order_index ?? 0, topicOrder: f?.topic?.order_index ?? 0, slots: 0 };
  }).sort((a, b) => a.chapterOrder - b.chapterOrder || a.topicOrder - b.topicOrder || (a.id < b.id ? -1 : 1));

  const capacity = topics.reduce((sum, t) => sum + Math.floor(t.list.length / T), 0);

  if (capacity < P) {
    // Запасной режим
    const W = topics.flatMap((t) => t.list);
    const n = W.length;
    let r = randInt(n, rnd);
    if (W.some((q) => usageOf(q) > 0)) {
      // Из нескольких случайных сдвигов берётся тот, что даёт меньше уже использованных вопросов
      let bestCost = Infinity;
      for (let a = 0; a < Math.min(n, FRESH_TRIES); a++) {
        const cand = a === 0 ? r : randInt(n, rnd);
        let cost = 0;
        for (let j = 0; j < P; j++) {
          const off = cand + Math.floor((j * n) / P);
          for (let k = 0; k < T; k++) cost += usageOf(W[(off + k) % n]);
        }
        if (cost < bestCost) { bestCost = cost; r = cand; }
      }
    }
    for (let j = 0; j < P; j++) {
      const off = r + Math.floor((j * n) / P); // равномерно по кругу; соседние полосы не короче n/P
      for (let k = 0; k < T; k++) tickets[k].push(W[(off + k) % n]);
    }
    return tickets;
  }

  // Основной режим.
  // 1) Позиции делятся между главами пропорционально охвату главы (выбранные вопросы / все вопросы
  //    главы этого вида); при полном выборе охват 100% у всех и деление поровну. Если в главе
  //    вопросов не хватает, её доля уходит остальным.
  // 2) Внутри главы: в большой главе (от LARGE_CHAPTER вопросов) вопросы берутся случайно из всего
  //    пула главы, в малой — темы делят позиции пропорционально размеру. В обоих случаях каждой теме
  //    даётся хотя бы одна позиция, если квота главы позволяет. Потолок темы — floor(вопросов / T).
  const chapters = new Map<string, typeof topics>();
  for (const t of topics) {
    const f = t.list[0];
    const key = f?.chapter_id ?? `ch${f?.chapter?.order_index ?? 0}:${f?.chapter?.name ?? ''}`;
    if (!chapters.has(key)) chapters.set(key, []);
    chapters.get(key)!.push(t);
  }
  const chList = [...chapters.entries()].map(([key, ts]) => {
    const size = ts.reduce((sum, t) => sum + t.list.length, 0);
    const total = totals?.[key];
    return {
      topics: ts,
      size,
      w: total && total > 0 ? Math.min(1, size / total) : 1,
      cap: ts.reduce((sum, t) => sum + Math.floor(t.list.length / T), 0),
    };
  }).filter((c) => c.cap > 0);
  const quotas = allocateProportional(P, chList.map((c) => ({ w: c.w, cap: c.cap })), rnd);
  chList.forEach((c, ci) => {
    const alloc = allocateInChapter(
      quotas[ci],
      c.topics.map((t) => ({
        w: t.list.length,
        cap: Math.floor(t.list.length / T),
        // свежесть темы: у реже использованных тем больше шансов получить лишние позиции
        f: 1 / (1 + t.list.reduce((s, q) => s + usageOf(q), 0) / t.list.length),
      })),
      c.size >= LARGE_CHAPTER,
      rnd,
    );
    c.topics.forEach((t, i) => { t.slots = alloc[i]; });
  });

  for (const t of topics) {
    if (t.slots === 0) continue;
    // Полосы длиной T со случайными промежутками между ними. Если в теме есть статистика
    // использования, из нескольких случайных раскладок берётся та, где вопросов, уже бывших
    // в билетах, меньше всего (при равенстве — случайная).
    if (t.list.some((q) => usageOf(q) > 0)) {
      for (const pos of freshestStrips(t.list, t.slots, T, rnd)) {
        for (let k = 0; k < T; k++) tickets[k].push(t.list[pos + k]);
      }
      continue;
    }
    const gaps = randomComposition(t.list.length - t.slots * T, t.slots + 1, rnd);
    let pos = gaps[0];
    for (let j = 0; j < t.slots; j++) {
      for (let k = 0; k < T; k++) tickets[k].push(t.list[pos + k]);
      pos += T + gaps[j + 1];
    }
  }
  return tickets;
}

/** Текст с его вопросами (ровно PASSAGE_SIZE, по passage_order) */
export interface PassageBlock { id: string; kind: 'reading' | 'cloze'; topic_id: string; chapter_id: string; questions: any[] }

/** Группирует вопросы пула по тексту. Тексты, где вопросов меньше PASSAGE_SIZE, отбрасываются; лишние вопросы сверх восьми не берутся. */
export function passageBlocks(pool: Array<{ passage_id?: string | null }>): { reading: PassageBlock[]; cloze: PassageBlock[] } {
  const byId = new Map<string, any[]>();
  for (const q of pool as any[]) {
    if (!q.passage_id) continue;
    if (!byId.has(q.passage_id)) byId.set(q.passage_id, []);
    byId.get(q.passage_id)!.push(q);
  }
  const out: { reading: PassageBlock[]; cloze: PassageBlock[] } = { reading: [], cloze: [] };
  for (const [id, list] of byId) {
    if (list.length < PASSAGE_SIZE) continue;
    const sorted = [...list].sort((a, b) => Number(a.passage_order ?? 0) - Number(b.passage_order ?? 0)).slice(0, PASSAGE_SIZE);
    const p = Array.isArray(sorted[0].passage) ? sorted[0].passage[0] : sorted[0].passage;
    const kind = p?.kind === 'cloze' ? 'cloze' : 'reading';
    out[kind].push({ id, kind, topic_id: sorted[0].topic_id, chapter_id: sorted[0].chapter_id, questions: sorted });
  }
  return out;
}

/**
 * Подбор текстов для `ticketCount` билетов: матрица [билет][место]. Место делят билеты одной темы, пока в какой-нибудь
 * теме хватает ещё не взятых текстов (по одному на билет); иначе текст берётся для каждого билета отдельно — не из
 * уже стоящих в этом билете, сначала реже взятые в этом подборе, затем реже использованные в билетах.
 */
export function pickBlocks(blocks: PassageBlock[], count: number, ticketCount: number, rnd: Rnd = Math.random): PassageBlock[][] {
  const T = ticketCount;
  const tickets: PassageBlock[][] = Array.from({ length: T }, () => []);
  if (count <= 0 || T <= 0 || blocks.length === 0) return tickets;
  const use = (b: PassageBlock) => b.questions.reduce((s, q) => s + usageOf(q), 0);
  const taken = new Map<string, number>();
  for (let slot = 0; slot < count; slot++) {
    const free = blocks.filter((b) => !taken.has(b.id));
    const byTopic = new Map<string, PassageBlock[]>();
    for (const b of free) {
      if (!byTopic.has(b.topic_id)) byTopic.set(b.topic_id, []);
      byTopic.get(b.topic_id)!.push(b);
    }
    const eligible = [...byTopic.values()].filter((l) => l.length >= T);
    if (eligible.length > 0) {
      let r = rnd() * eligible.reduce((s, l) => s + l.length, 0);
      let group = eligible[eligible.length - 1];
      for (const l of eligible) { r -= l.length; if (r < 0) { group = l; break; } }
      const sorted = shuffle(group, rnd).sort((a, b) => use(a) - use(b));
      for (let k = 0; k < T; k++) { tickets[k].push(sorted[k]); taken.set(sorted[k].id, 1); }
      continue;
    }
    for (let k = 0; k < T; k++) {
      const have = new Set(tickets[k].map((b) => b.id));
      const cand = shuffle(blocks.filter((b) => !have.has(b.id)), rnd)
        .sort((a, b) => (taken.get(a.id) ?? 0) - (taken.get(b.id) ?? 0) || use(a) - use(b));
      if (cand.length === 0) continue;
      tickets[k].push(cand[0]);
      taken.set(cand[0].id, (taken.get(cand[0].id) ?? 0) + 1);
    }
  }
  return tickets;
}

/**
 * Развод связанных вопросов: открытый вопрос, сделанный из теста (или задание на соответствие,
 * собранное из тестов), не должен попадать в один билет с этим тестом. Связь хранится в
 * questions.linked_ids у производного вопроса; здесь она читается в обе стороны.
 * Порядок видов: тесты остаются на местах, затем заменяются соответствия, затем открытые.
 * Замена — любой не использованный ни в одном билете вопрос того же вида (сначала из той же темы),
 * не связанный с остальными вопросами билета. Если замены нет, вопрос остаётся как есть.
 */
export function separateLinked(kinds: any[][][], pool: any[], rnd: Rnd = Math.random): void {
  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!links.has(a)) links.set(a, new Set());
    links.get(a)!.add(b);
  };
  for (const q of pool) for (const id of q.linked_ids ?? []) { link(q.id, id); link(id, q.id); }
  if (links.size === 0) return;
  const clash = (q: any, ids: Set<string>) => {
    const l = links.get(q.id);
    if (!l) return false;
    for (const id of l) if (ids.has(id)) return true;
    return false;
  };
  const used = new Set<string>();
  for (const kind of kinds) for (const t of kind) for (const q of t) used.add(q.id);
  const T = kinds[0]?.length ?? 0;
  for (let k = 0; k < T; k++) {
    for (let ki = 1; ki < kinds.length; ki++) {
      const list = kinds[ki][k];
      for (let i = 0; i < list.length; i++) {
        const others = new Set<string>();
        kinds.forEach((kind, kj) => kind[k].forEach((q, j) => { if (!(kj === ki && j === i)) others.add(q.id); }));
        if (!clash(list[i], others)) continue;
        const type = list[i].type;
        const fits = pool.filter((c) => c.type === type && !used.has(c.id) && !clash(c, others));
        if (fits.length === 0) continue;
        const same = fits.filter((c) => c.topic_id === list[i].topic_id);
        const from = same.length ? same : fits;
        const pick = from[randInt(from.length, rnd)];
        used.delete(list[i].id);
        used.add(pick.id);
        list[i] = pick;
      }
    }
  }
}

export type ChapterTotals = Record<string, { test: number; matching: number; open: number }>;

/** Считает все вопросы по главам и видам из строк { chapter_id, type } */
export function chapterTotals(rows: Array<{ chapter_id: string; type: string }>): ChapterTotals {
  const out: ChapterTotals = {};
  for (const r of rows) {
    const c = (out[r.chapter_id] ??= { test: 0, matching: 0, open: 0 });
    if (r.type === 'test' || r.type === 'matching' || r.type === 'open') c[r.type]++;
  }
  return out;
}

/** То же из готовых счётчиков { chapter_id, type, cnt } (функция базы question_counts) */
export function chapterTotalsFromCounts(rows: Array<{ chapter_id: string | null; type: string; cnt: number }>, chapterIds?: string[]): ChapterTotals {
  const only = chapterIds ? new Set(chapterIds) : null;
  const out: ChapterTotals = {};
  for (const r of rows) {
    if (!r.chapter_id || (only && !only.has(r.chapter_id))) continue;
    const c = (out[r.chapter_id] ??= { test: 0, matching: 0, open: 0 });
    if (r.type === 'test' || r.type === 'matching' || r.type === 'open') c[r.type] += r.cnt;
  }
  return out;
}

export const totalsOf = (t: ChapterTotals | undefined, type: 'test' | 'matching' | 'open') =>
  t ? Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v[type]])) : undefined;

/** Результат подбора: kinds = [тесты, соответствия, открытые], каждый — матрица [билет][позиция] -> вопрос */
export interface PickedTickets { kinds: any[][][]; ticketCount: number }

// Физика, тема «Расчёт по формулам»: задачи на подстановку в формулу, которую дальше проходят в своей теме.
// Отмечена та тема — из «Расчёта по формулам» вопросы с этой меткой типа в билет не идут.
const PHYS_CALC_TOPIC = 'd06134b7-4b16-472b-8768-9fd9476b0d55';
const COVERED_FORMULAS: Array<{ tag: string; by: string[] }> = [
  { tag: 'PHYS_KIN_UNIFORM', by: ['00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0002-000000000002'] }, // v = S/t
  { tag: 'PHYS_ROT', by: ['00000000-0000-0000-0002-000000000006'] }, // a = ω²R
  { tag: 'PHYS_HOOKE', by: ['a113492f-77cb-4573-a316-c8bd94a87143', '41d52591-f608-4c9a-8b12-e30e9cb0b8a2'] }, // f = kx
  { tag: 'PHYS_EL_Q', by: ['0f341323-e3e6-4b49-ba46-993852d9d4ec'] }, // Q = I²Rt
];

/** Убирает из пула формулы, темы которых отмечены. topicIds — отмеченные темы (по умолчанию темы самого пула). */
export function dropCoveredFormulas<Q extends { topic_id?: string | null; nct_type?: string | null }>(pool: Q[], topicIds?: Iterable<string | null | undefined>): Q[] {
  const selected = new Set(topicIds ?? pool.map((q) => q.topic_id));
  const tags = new Set(COVERED_FORMULAS.filter((f) => f.by.some((id) => selected.has(id))).map((f) => f.tag));
  if (!tags.size) return pool;
  return pool.filter((q) => !(q.topic_id === PHYS_CALC_TOPIC && q.nct_type && tags.has(q.nct_type)));
}

/**
 * Подбор вопросов без снимков. Пул может быть «лёгким» (только поля для подбора: id, type, topic_id,
 * chapter_id, num, seq, created_at, linked_ids, chapter/topic.order_index); полные вопросы догружаются
 * между подбором и snapshotTickets (см. pool.ts).
 */
export function pickTickets(pool: any[], s: Settings, rnd: Rnd = Math.random, totals?: ChapterTotals): PickedTickets {
  const T = s.ticketCount;
  // Тесты билета: тексты целиком (чтение, затем пропуски), потом отдельные тесты. Вопросы с passage_id поодиночке не берутся никогда.
  const blocks = passageBlocks(pool);
  const readingPicked = pickBlocks(blocks.reading, s.readingCount ?? 0, T, rnd);
  const clozePicked = pickBlocks(blocks.cloze, s.clozeCount ?? 0, T, rnd);
  const singles = pickParallel(pool.filter((q) => q.type === 'test' && !q.passage_id), Math.max(0, singleTests(s)), T, rnd, totalsOf(totals, 'test'));
  const tests = singles.map((list, k) => [
    ...readingPicked[k].flatMap((b) => b.questions),
    ...clozePicked[k].flatMap((b) => b.questions),
    ...list,
  ]);
  const matching = pickParallel(pool.filter((q) => q.type === 'matching'), s.matchingCount, T, rnd, totalsOf(totals, 'matching'));
  const open = pickParallel(pool.filter((q) => q.type === 'open'), s.openCount, T, rnd, totalsOf(totals, 'open'));
  separateLinked([tests, matching, open], pool, rnd);
  return { kinds: [tests, matching, open], ticketCount: T };
}

/** Билеты со снимками вопросов; в picked должны быть полные вопросы (с вариантами и парами) */
export function snapshotTickets(picked: PickedTickets, s: Pick<Settings, 'shuffleOptions' | 'shuffleMatching'>, rnd: Rnd = Math.random) {
  const [tests, matching, open] = picked.kinds;
  const out: Array<{ ticketNumber: number; questions: any[] }> = [];
  for (let k = 0; k < picked.ticketCount; k++) {
    const qs = [...tests[k], ...matching[k], ...open[k]];
    out.push({ ticketNumber: k + 1, questions: qs.map((q, i) => ({ order_index: i + 1, question_id: q.id, question_snapshot: toSnapshot(q, s, rnd) })) });
  }
  return out;
}

export function buildTickets(pool: any[], s: Settings, rnd: Rnd = Math.random, totals?: ChapterTotals) {
  return snapshotTickets(pickTickets(pool, s, rnd, totals), s, rnd);
}

export function parseCount(text: string, max: number, min = 0): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = parseInt(t, 10);
  return n < min || n > max ? null : n;
}

export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Билеты';
}

// ---------------- Клавиатуры ----------------
export type Btn = { text: string; callback_data: string };
export type Kb = Btn[][];

const chunk = <T,>(a: T[], n: number): T[][] => {
  const r: T[][] = [];
  for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n));
  return r;
};
export const clip = (s: string, n = 48) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function kbSubjects(subjects: Array<{ name: string }>): Kb {
  return subjects.map((s, i) => [{ text: clip(s.name), callback_data: `S:${i}` }]);
}

// Короткое имя: берём русскую часть «Рус / Тоҷикӣ»
export const shortName = (s: string, n = 60) => clip((s.split(' / ')[0] || s).trim(), n);

// Разбор «1-3, 5 8» или «все» -> номера (1-based), без дублей. null — не разобрать
export function parseNumbers(text: string, max: number): number[] | 'all' | null {
  const t = text.trim().toLowerCase();
  if (/^(все|всё|all|ҳама)$/.test(t)) return 'all';
  if (!/^[\d\s,;.\-–—]+$/.test(t)) return null;
  const out = new Set<number>();
  for (const part of t.split(/[\s,;.]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:[-–—](\d+))?$/);
    if (!m) return null;
    const a = +m[1], z = m[2] ? +m[2] : a;
    if (a < 1 || z > max || a > z) return null;
    for (let i = a; i <= z; i++) out.add(i);
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}

// Названия уходят в Telegram с разметкой HTML: знаки < > & в них экранируем, иначе сообщение не отправится
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function numberedList(items: Array<{ id: string; name: string }>, selected: string[]): string {
  return items.map((c, i) => `${selected.includes(c.id) ? '✅' : '▫️'} ${i + 1}. ${escHtml(shortName(c.name))}`).join('\n');
}

export function chaptersText(chapters: Array<{ id: string; name: string }>, selected: string[]): string {
  return `Выберите главы: отправьте номера сообщением — например 1-4 или 1,2,3,4 (или «все»).\n\n${numberedList(chapters, selected)}`;
}

export function kbChapters(chapters: Array<{ id: string; name: string }>, selected: string[]): Kb {
  const rows: Kb = [];
  rows.push([{ text: 'Все главы', callback_data: 'CA' }, { text: 'Сбросить', callback_data: 'CR' }]);
  rows.push([{ text: 'Далее ▶', callback_data: 'CN' }]);
  return rows;
}

export function topicsText(chapterName: string, pos: number, total: number, topics: Array<{ id: string; name: string }>, selected: string[]): string {
  const head = `${escHtml(shortName(chapterName, 40))} — темы (глава ${pos + 1} из ${total})`;
  if (!topics.length) return `${head}\n\nВ этой главе нет тем — будут взяты все вопросы главы.`;
  const n = topics.filter((t) => selected.includes(t.id)).length;
  const note = n ? `Выбрано: ${n} из ${topics.length}.` : 'Ничего не выбрано — возьмутся все темы главы.';
  return `${head}\n${note}\nОтправьте номера тем сообщением — например 1-4 или 1,2,3,4 (или «все»).\n\n${numberedList(topics, selected)}`;
}

export function kbTopics(topics: Array<{ id: string; name: string }>, selected: string[], isLast: boolean): Kb {
  const rows: Kb = [];
  rows.push([{ text: 'Все темы главы', callback_data: 'TX' }]);
  rows.push([{ text: '◀ Назад', callback_data: 'TB' }, { text: isLast ? 'Далее ▶' : 'След. глава ▶', callback_data: 'TN' }]);
  return rows;
}

export function kbSettings(s: Settings): Kb {
  return [
    [{ text: `Тесты: ${s.testCount}`, callback_data: 'V:test' }, { text: `Соответствия: ${s.matchingCount}`, callback_data: 'V:matching' }],
    [{ text: `Открытые: ${s.openCount}`, callback_data: 'V:open' }, { text: `Билетов: ${s.ticketCount}`, callback_data: 'V:tickets' }],
    [{ text: `${s.shuffleOptions ? '✅' : '⬜'} Перемешать варианты`, callback_data: 'O:opt' }],
    [{ text: `${s.shuffleMatching ? '✅' : '⬜'} Перемешать соответствия`, callback_data: 'O:mat' }],
    [{ text: `Название: ${clip(s.title, 30)}`, callback_data: 'V:title' }],
    [{ text: '◀ Темы', callback_data: 'BT' }, { text: 'Далее ▶', callback_data: 'SN' }],
  ];
}

export function kbLang(): Kb {
  return [
    [{ text: 'Русский', callback_data: 'L:ru' }, { text: 'Тоҷикӣ', callback_data: 'L:tg' }],
    [{ text: 'Оба языка', callback_data: 'L:both' }],
    [{ text: '◀ Настройки', callback_data: 'BS' }],
  ];
}

export function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function settingsText(subject: string, chapters: string[], topicCount: number, s: Settings, stats?: ReturnType<typeof poolStats>): string {
  const lines = [
    `Предмет: ${escHtml(subject)}`,
    `Главы: ${escHtml(chapters.join(', ')) || '—'}`,
    `Темы: ${topicCount > 0 ? topicCount + ' выбрано' : 'все темы выбранных глав'}`,
  ];
  if (stats) lines.push(`Доступно вопросов: тестов ${stats.test}, соответствий ${stats.matching}, открытых ${stats.open}`);
  lines.push('', 'Нажмите на параметр, чтобы изменить его. Затем «Далее».');
  return lines.join('\n');
}

/**
 * Для экзамена-кластера: если вопросов, не использованных в прошлых экзаменах, хватает на need разных
 * (вопросов в билете × вариантов), берём только их; иначе — весь пул (повторы неизбежны).
 */
export function preferUnused<Q extends { id: string }>(pool: Q[], used: Set<string>, need: number): { pool: Q[]; fresh: boolean } {
  if (used.size === 0) return { pool, fresh: true };
  const fresh = pool.filter((q) => !used.has(q.id));
  return fresh.length >= need ? { pool: fresh, fresh: true } : { pool, fresh: false };
}
