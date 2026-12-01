// Распознавание бланка по снимку одной полоски. Без зависимостей: работает над серым изображением.
// Порядок: строгая бинаризация (при неудаче мягче) → четыре угловые метки → выравнивание (гомография) →
// код бланка (он же определяет поворот снимка) → вариант, тесты, соответствия, клетки открытых.
// Распознавание самих цифр здесь нет: для открытых вопросов отдаётся, есть ли в клетке цифра, и её рисунок.
import type { GrayImage, OmrCircle, OmrLayout, OmrResult, OpenBox, Picked } from './types';

type H3 = number[];

// ---------- геометрия ----------
export function solveHomography(src: number[][], dst: number[][]): H3 | null {
  const A: number[][] = [];
  const B: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    [B[i], B[p]] = [B[p], B[i]];
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      B[r] -= f * B[i];
    }
  }
  const h = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = B[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * h[c];
    h[i] = s / A[i][i];
  }
  return [...h, 1];
}

export const applyH = (H: H3, x: number, y: number): [number, number] => {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
};

// ---------- бинаризация и пятна ----------
/** Пиксель «тёмный», если он темнее k · (среднее в окне). k = 0,8 — чернила, 0,4 — почти чёрные метки */
export function adaptiveBinary(img: GrayImage, win: number, k: number): Uint8Array {
  const { w, h, data } = img;
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  const half = win >> 1;
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1);
      const sum = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      bin[y * w + x] = data[y * w + x] < mean * k ? 1 : 0;
    }
  }
  return bin;
}

interface Blob { area: number; cx: number; cy: number; x0: number; y0: number; x1: number; y1: number; iso: number; solid: number }

function components(bin: Uint8Array, w: number, h: number): Blob[] {
  const lab = new Uint8Array(w * h);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!bin[i] || lab[i]) continue;
    let area = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack.push(i);
    lab[i] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % w, y = (p / w) | 0;
      area++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && bin[p - 1] && !lab[p - 1]) { lab[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && bin[p + 1] && !lab[p + 1]) { lab[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && bin[p - w] && !lab[p - w]) { lab[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && bin[p + w] && !lab[p + w]) { lab[p + w] = 1; stack.push(p + w); }
    }
    const cx = sx / area, cy = sy / area;
    const vxx = sxx / area - cx * cx + 1 / 12, vyy = syy / area - cy * cy + 1 / 12, vxy = sxy / area - cx * cy;
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
    out.push({ area, cx, cy, x0, y0, x1, y1, iso: l2 / l1, solid: area / (12 * Math.sqrt(l1 * l2)) });
  }
  return out;
}

interface Corners { TL: Blob; TR: Blob; BL: Blob; BR: Blob }

/** Четыре угловые метки: самый большой согласованный четырёхугольник из квадратных пятен */
function findMarkers(bin: Uint8Array, w: number, h: number, want: number): Corners[] {
  const minArea = w * h * 0.00007;
  // Квадрат при любом повороте: равные главные оси и площадь ≈ 12·σ² (кольца и линии отсеиваются)
  const sq = components(bin, w, h).filter((c) => {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    return c.area >= minArea && c.iso > 0.45 && c.solid > 0.8 && c.solid < 1.35 && Math.max(bw, bh) < w * 0.12;
  });
  if (sq.length < 4) return [];
  // Закрашенные кружки и квадратики кода по размеру близки к меткам: берём для каждого угла
  // несколько самых крайних кандидатов и ищем четырёхугольник наибольшей площади, остальное лежит внутри него
  const K = 6;
  const best = (f: (c: Blob) => number) => sq.slice().sort((p, q) => f(q) - f(p)).slice(0, K);
  const TLs = best((c) => -(c.cx + c.cy)), BRs = best((c) => c.cx + c.cy);
  const TRs = best((c) => c.cx - c.cy), BLs = best((c) => -(c.cx - c.cy));
  const found: Array<Corners & { area2: number; fit: number }> = [];
  const seen = new Set<string>();
  for (const TL of TLs) for (const TR of TRs) for (const BL of BLs) for (const BR of BRs) {
    if (new Set([TL, TR, BL, BR]).size < 4) continue;
    const areas = [TL.area, TR.area, BL.area, BR.area];
    if (Math.max(...areas) > Math.min(...areas) * 2.6) continue;
    const P = [TL, TR, BR, BL];
    let area2 = 0;
    for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4]; area2 += p.cx * q.cy - q.cx * p.cy; }
    area2 = Math.abs(area2);
    const d1 = Math.hypot(TL.cx - BR.cx, TL.cy - BR.cy), d2 = Math.hypot(TR.cx - BL.cx, TR.cy - BL.cy);
    const mid = Math.hypot((TL.cx + BR.cx - TR.cx - BL.cx) / 2, (TL.cy + BR.cy - TR.cy - BL.cy) / 2);
    if (mid > 0.15 * Math.min(d1, d2)) continue;
    // Форма: длинная сторона к короткой должна быть как у бланка (на листе три полоски — в кадр может попасть соседняя)
    const dd = (a: Blob, b: Blob) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
    const long = (dd(TL, TR) + dd(BL, BR)) / 2, short = (dd(TL, BL) + dd(TR, BR)) / 2;
    const ratio = Math.max(long, short) / Math.min(long, short);
    const fit = Math.abs(Math.log(ratio / want));
    const key = [TL, TR, BL, BR].map((b) => `${b.cx | 0},${b.cy | 0}`).join(';');
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ area2, fit, TL, TR, BL, BR });
  }
  // Сначала те, чья форма ближе к бланку, при равной форме — больше по площади
  found.sort((a, b) => (Math.abs(a.fit - b.fit) > 0.04 ? a.fit - b.fit : b.area2 - a.area2));
  return found.slice(0, 8).map(({ TL, TR, BL, BR }) => ({ TL, TR, BL, BR }));
}

/**
 * Запасной поиск меток — когда обычный (самые крайние квадраты кадра) не дал бланка. На снимке стопки в кадр попадают
 * соседние листы: их метки и квадратики кода лежат ближе к углам кадра, чем метки своего бланка, и вытесняют их из
 * кандидатов. Здесь четвёрка собирается по форме: две диагонали с общей серединой и длиной, которая соответствует
 * размеру самих меток (диагональ бланка = diagPerSide сторон метки), стороны — как у бланка. Подходящих четвёрок бывает
 * много (метки нижних листов рядом со своими), поэтому отдаётся до 80 самых больших: какая из них настоящая, решают
 * код бланка и кружки. В последней попытке (last) допуски шире, первыми идут самые похожие на прямоугольник бланка.
 */
function findMarkersWide(sq: Blob[], want: number, diagPerSide: number, last = false): Corners[] {
  if (sq.length < 4 || sq.length > 140) return [];
  const areaMax = last ? LAST_AREA_MAX : 2.6;
  const dist = (p: Blob, q: Blob) => Math.hypot(p.cx - q.cx, p.cy - q.cy);
  const diags: Array<{ p: Blob; q: Blob; d: number }> = [];
  for (let i = 0; i < sq.length; i++) for (let j = i + 1; j < sq.length; j++) {
    const p = sq[i], q = sq[j];
    if (Math.max(p.area, q.area) > Math.min(p.area, q.area) * areaMax) continue;
    const d = dist(p, q), rel = d / (Math.sqrt((p.area + q.area) / 2) * diagPerSide);
    if (rel > 0.6 && rel < 1.7) diags.push({ p, q, d });
  }
  const found: Array<Corners & { area2: number; off: number }> = [];
  for (let i = 0; i < diags.length; i++) for (let j = i + 1; j < diags.length; j++) {
    const A = diags[i], B = diags[j];
    if (A.p === B.p || A.p === B.q || A.q === B.p || A.q === B.q) continue;
    const mid = Math.hypot((A.p.cx + A.q.cx - B.p.cx - B.q.cx) / 2, (A.p.cy + A.q.cy - B.p.cy - B.q.cy) / 2);
    if (mid > 0.15 * Math.min(A.d, B.d)) continue;
    const areas = [A.p.area, A.q.area, B.p.area, B.q.area];
    if (Math.max(...areas) > Math.min(...areas) * areaMax) continue;
    // Обход по часовой стрелке (ось y вниз), иначе гомография получится зеркальной
    const cw = (B.p.cx - A.p.cx) * (A.q.cy - B.p.cy) - (B.p.cy - A.p.cy) * (A.q.cx - B.p.cx) > 0;
    let P = cw ? [A.p, B.p, A.q, B.q] : [A.p, B.q, A.q, B.p];
    // Насколько четвёрка похожа на прямоугольник бланка: противоположные стороны равны, стороны относятся как у бланка,
    // диагонали делят друг друга пополам. Снимок под углом всё это немного нарушает, случайная четвёрка — сильно.
    const e = [dist(P[0], P[1]), dist(P[1], P[2]), dist(P[2], P[3]), dist(P[3], P[0])];
    const s1 = (e[0] + e[2]) / 2, s2 = (e[1] + e[3]) / 2;
    const off = Math.abs(Math.log(e[0] / e[2])) + Math.abs(Math.log(e[1] / e[3])) + Math.abs(Math.log(Math.max(s1, s2) / Math.min(s1, s2) / want)) + mid / Math.min(A.d, B.d);
    if (off > (last ? LAST_OFF_MAX : WIDE_OFF_MAX)) continue;
    // Первым идёт левый верхний угол кадра — как в обычном поиске, чтобы поворот снимка считался одинаково
    let first = 0;
    for (let n = 1; n < 4; n++) if (P[n].cx + P[n].cy < P[first].cx + P[first].cy) first = n;
    P = [0, 1, 2, 3].map((n) => P[(first + n) % 4]);
    let area2 = 0;
    for (let n = 0; n < 4; n++) area2 += P[n].cx * P[(n + 1) % 4].cy - P[(n + 1) % 4].cx * P[n].cy;
    found.push({ TL: P[0], TR: P[1], BR: P[2], BL: P[3], area2: Math.abs(area2), off });
  }
  found.sort((x, y) => (last ? x.off - y.off : y.area2 - x.area2));
  return found.slice(0, last ? LAST_LIMIT : 80).map(({ TL, TR, BL, BR }) => ({ TL, TR, BL, BR }));
}
/** Наибольшее отклонение четвёрки от прямоугольника бланка в запасном поиске (сумма долей, см. findMarkersWide) */
const WIDE_OFF_MAX = 0.35;
/**
 * Последняя попытка, когда бланк так и не нашёлся: бледная печать (порог меток 0,8 — при строгом часть метки выпадает
 * и она уже не квадрат), сильный наклон камеры и лист рядом с чужими (четвёрок больше). Отбирают те же код и кружки.
 * Порог 0,9 — серые метки на листе, лежащем на тёмном столе: тёмный фон в окне усреднения опускает среднее, и при 0,8
 * часть меток уже не квадрат.
 */
const LAST_KS = [0.8, 0.9];
const LAST_OFF_MAX = 0.6, LAST_AREA_MAX = 3, LAST_LIMIT = 600;
/** Сдвиги квадратиков кода в последней попытке (мм): у поднятого края листа они уезжают; до соседнего квадратика 5 мм */
const CODE_SHIFTS = [0, -0.6, 0.6, -1.2, 1.2];

// ---------- чтение отметок ----------
/** Доля закрашенной площади кружка, начиная с которой он считается отмеченным */
export const FILL_ON = 0.40;
const UNSURE_LO = 0.18;
/**
 * Бледная отметка в пустом ряду (заполнение от FAINT_ON при остальных кружках не больше FAINT_CLEAN) — ответ с сомнением.
 * На 315 реальных бланках такие ряды встречались только с бледной ручкой или карандашом и были ответом ученика.
 */
const FAINT_ON = 0.15, FAINT_CLEAN = 0.05;
/**
 * Ровная серая заливка (карандаш, бледная копия бланка): кружок темнее бумаги всего на 15–35 %, и двоичный порог видит
 * из него обрывки или ничего. В ряду, где по порогу отметки нет, сравниваем яркость кружков с бумагой вокруг: отмеченный
 * — не светлее GRAY_ON и темнее всех остальных хотя бы на GRAY_GAP. На 343 бланках прежних снимков пустые кружки
 * 0,92–1,0 от бумаги, а правило ни разу не сработало; на двух серых бланках таджикского отмеченные 0,64–0,85.
 */
const GRAY_ON = 0.88, GRAY_GAP = 0.08;

type At = (x: number, y: number) => number;
/** Яркость снимка в точке бланка (мм); -1 — за краем кадра */
type Gray = (x: number, y: number) => number;

/** Яркость кружка относительно бумаги вокруг: средняя в середине кружка / светлая (80-й процентиль) в кольце снаружи */
function grayRel(g: Gray, cx: number, cy: number, R: number): number {
  let s = 0, n = 0;
  const r = R * 0.62;
  for (let dy = -r; dy <= r; dy += 0.25) for (let dx = -r; dx <= r; dx += 0.25) {
    if (dx * dx + dy * dy > r * r) continue;
    const v = g(cx + dx, cy + dy);
    if (v >= 0) { s += v; n++; }
  }
  const ring: number[] = [];
  const r0 = R + 0.6, r1 = R + 1.6;
  for (let dy = -r1; dy <= r1; dy += 0.3) for (let dx = -r1; dx <= r1; dx += 0.3) {
    const q = dx * dx + dy * dy;
    if (q < r0 * r0 || q > r1 * r1) continue;
    const v = g(cx + dx, cy + dy);
    if (v >= 0) ring.push(v);
  }
  if (!n || !ring.length) return 1;
  ring.sort((a, b) => a - b);
  return s / n / Math.max(1, ring[Math.floor(ring.length * 0.8)]);
}

function sampler(bin: Uint8Array, w: number, h: number, H: H3): At {
  return (x, y) => {
    const [u, v] = applyH(H, x, y);
    const ix = Math.round(u), iy = Math.round(v);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return -1;
    return bin[iy * w + ix];
  };
}

function discFill(at: At, cx: number, cy: number, r: number): number {
  let on = 0, tot = 0;
  const step = 0.3;
  for (let dy = -r; dy <= r; dy += step) for (let dx = -r; dx <= r; dx += step) {
    if (dx * dx + dy * dy > r * r) continue;
    const v = at(cx + dx, cy + dy);
    if (v < 0) continue;
    tot++; on += v;
  }
  return tot ? on / tot : 0;
}

function squareFill(at: At, cx: number, cy: number, size: number): number {
  let on = 0, tot = 0;
  const r = size / 2 * 0.7, step = 0.25;
  for (let dy = -r; dy <= r; dy += step) for (let dx = -r; dx <= r; dx += step) {
    const v = at(cx + dx, cy + dy);
    if (v < 0) continue;
    tot++; on += v;
  }
  return tot ? on / tot : 0;
}

/** Оценка совпадения контура кружка с напечатанным кольцом при небольшом смещении (dx, dy) */
function circleRingMatch(at: At, c: OmrCircle, dx: number, dy: number): number {
  const R = c.d / 2;
  const N = 8;
  let ring = 0, out = 0, tot = 0;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    let hit = 0, bad = false;
    for (const dr of [-0.2, 0, 0.2]) {
      const v = at(c.x + dx + (R + dr) * ca, c.y + dy + (R + dr) * sa);
      if (v < 0) { bad = true; break; }
      if (v > 0) hit = 1;
    }
    const o = at(c.x + dx + (R + 0.6) * ca, c.y + dy + (R + 0.6) * sa);
    if (bad || o < 0) continue;
    tot++; ring += hit; out += o;
  }
  return tot ? (ring - out) / tot : 0;
}

/** Смещения ряда, которые перебирает подстройка (мм). Сначала нулевое: при равной оценке выбирается меньший сдвиг */
const ROW_SHIFTS = [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9];

/**
 * Локальная адаптивная автоподстройка ряда: компенсирует изгиб бумаги. На реальных снимках печатные
 * рамки уезжают относительно раскладки до 0,9 мм (лист изогнут, рука держит полоску), поэтому ±0,3 мм мало.
 */
function refineRowOffset(options: OmrCircle[], at: At, shifts: number[] = ROW_SHIFTS): { dx: number; dy: number; score: number } {
  let bestDx = 0, bestDy = 0, bestScore = -999;
  for (const dy of shifts) for (const dx of shifts) {
    let sum = 0;
    for (const o of options) sum += circleRingMatch(at, o, dx, dy);
    if (sum > bestScore + 1e-9) {
      bestScore = sum;
      bestDx = dx;
      bestDy = dy;
    }
  }
  return bestScore > 0 ? { dx: bestDx, dy: bestDy, score: bestScore } : { dx: 0, dy: 0, score: bestScore };
}

/**
 * Дальний поиск ряда: у края приподнятого листа столбец кружков уезжает на 1,2–2,1 мм, обычная подстройка до него не
 * достаёт, и в кружок попадает само кольцо — пустой выглядит на 20 % закрашенным. Нужен только для чтения отметок:
 * проверка раскладки (ringParts) остаётся с обычной подстройкой, чтобы не стать мягче к чужим бланкам. До соседнего
 * кружка не меньше 4,8 мм, поэтому 2,1 мм чужой ряд не захватывают.
 */
const ROW_SHIFTS_FAR = [0, ...[0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1].flatMap((v) => [-v, v])];
/** Доля совпадения колец ряда, при которой обычной подстройке можно верить; ниже — включается дальний поиск */
const ROW_SURE = 0.8;

function rowOffset(options: OmrCircle[], at: At): { dx: number; dy: number } {
  const near = refineRowOffset(options, at);
  if (near.score >= ROW_SURE * options.length) return near;
  const far = refineRowOffset(options, at, ROW_SHIFTS_FAR);
  // Дальний сдвиг берём, только если кольца совпали заметно лучше: у небрежно закрашенного ряда разница — шум
  return far.score > near.score + 0.1 * options.length ? far : near;
}

/** Средняя по рядам доля совпавших колец с дальним поиском ряда */
function ringsFar(at: At, layout: OmrLayout): number {
  const groups = [layout.variant, ...layout.tests.map((t) => t.options), ...layout.matching.flatMap((m) => m.rows.map((r) => r.options))];
  return groups.reduce((a, g) => a + refineRowOffset(g, at, ROW_SHIFTS_FAR).score / g.length, 0) / groups.length;
}
/** На 27 фото бланка taj у настоящей четвёрки меток ringsFar 0,94–0,96, у четвёрки с меткой нижнего листа — до 0,79 */
const RINGS_FAR_MIN = 0.87;

function pickOne(options: OmrCircle[], at: At, far: boolean, g?: Gray): Picked {
  const { dx, dy } = far ? rowOffset(options, at) : refineRowOffset(options, at);
  const fills = options.map((o) => discFill(at, o.x + dx, o.y + dy, o.d / 2 * 0.62));
  const on: number[] = [];
  fills.forEach((f, i) => { if (f >= FILL_ON) on.push(i); });
  const unsure = fills.some((f) => f >= UNSURE_LO && f < FILL_ON + 0.1);
  if (on.length === 0) {
    // Бледная штриховка карандашом: ни один кружок не дотянул до порога, но закрашен ровно один, а остальные чисты
    const top = fills.indexOf(Math.max(...fills));
    if (fills[top] >= FAINT_ON && fills.every((f, i) => i === top || f <= FAINT_CLEAN)) return { answer: options[top].value, unsure: true, fills };
    // Серая заливка: по яркости один кружок заметно темнее остальных. Только у надёжно найденного бланка
    if (far && g) {
      const rel = options.map((o) => grayRel(g, o.x + dx, o.y + dy, o.d / 2));
      const best = rel.indexOf(Math.min(...rel));
      if (rel[best] <= GRAY_ON && rel.every((v, i) => i === best || v - rel[best] >= GRAY_GAP)) return { answer: options[best].value, unsure: true, fills };
    }
    return { answer: null, unsure, fills };
  }
  if (on.length > 1) return { answer: 'multi', unsure: true, fills, candidates: on.map((i) => options[i].value) };
  return { answer: options[on[0]].value, unsure, fills };
}

/**
 * Положение печатной рамки клеток открытого ответа. Лист изогнут, и рамка уезжает от раскладки до ~1 мм; окно чтения
 * (на 0,9 мм внутрь клетки) тогда захватывает линию рамки, и пустая клетка выглядит «с цифрой». Перебираем сдвиг
 * всей строки клеток и берём тот, при котором больше всего точек на линиях рамки (границы клеток, верх и низ) тёмные.
 */
export function fitOpenFrame(at: At, boxes: Array<{ x: number; y: number; w: number; h: number }>): { dx: number; dy: number; here: number; s: number } {
  const n = boxes.length;
  if (!n) return { dx: 0, dy: 0, here: 0, s: 0 };
  const x0 = boxes[0].x, y0 = boxes[0].y, x1 = boxes[n - 1].x + boxes[n - 1].w, y1 = y0 + boxes[0].h;
  const vert: Array<[number, number]> = [], horiz: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const x = i < n ? boxes[i].x : x1;
    for (let y = y0 + 0.4; y <= y1 - 0.4; y += 0.25) vert.push([x, y]);
  }
  for (const y of [y0, y1]) for (let x = x0 + 0.4; x <= x1 - 0.4; x += 0.25) horiz.push([x, y]);
  const PERP = [-0.2, 0, 0.2];
  const score = (dx: number, dy: number) => {
    let hit = 0;
    for (const [x, y] of vert) { for (const o of PERP) if (at(x + dx + o, y + dy) > 0) { hit++; break; } }
    for (const [x, y] of horiz) { for (const o of PERP) if (at(x + dx, y + dy + o) > 0) { hit++; break; } }
    return hit / (vert.length + horiz.length);
  };
  const here = score(0, 0); // совпадение рамки без сдвига
  let best = { dx: 0, dy: 0, s: here };
  const scan = (n: number, step: number) => {
    for (let iy = -n; iy <= n; iy++) for (let ix = -n; ix <= n; ix++) {
      const dx = ix * step, dy = iy * step;
      // при равной оценке — меньший сдвиг
      const sc = score(dx, dy) - 0.004 * Math.hypot(dx, dy);
      if (sc > best.s + 1e-9) best = { dx, dy, s: sc };
    }
  };
  scan(10, 0.15);
  // Край листа прогнулся: клетки уехали на 3–4,6 мм (пачка batch-20, №5–7), перегородки попадали в окна, и пустые клетки
  // читались как «1». Ищем дальше, но меньше ширины клетки (6 мм) — на соседнюю клетку рамка не перескакивает
  if (best.s < OPEN_WIDE_IF) {
    const near = best;
    scan(16, 0.3);
    if (best.s < OPEN_WIDE_IF) best = near;
  }
  // линии рамки не нашлись (клетка пустая и без рамки в кадре, засветка) — оставляем как в раскладке
  return best.s >= 0.3 ? { ...best, here } : { dx: 0, dy: 0, here, s: best.s };
}

/** Ниже какой доли совпадения рамка строки клеток ищется дальним поиском (до 4,8 мм) и с какой дальний сдвиг принимается */
const OPEN_WIDE_IF = 0.8;

/** Рамка клетки: ниже какой доли совпадения место клетки считается неверным и выше какой — найденным заново */
const CELL_OFF = 0.5, CELL_SURE = 0.8;

/** Размер серой вырезки клетки для сети цифр */
export const CELL_W = 28, CELL_H = 32;
const CELL_PAD = 0.5; // мм вокруг клетки: цифра, вылезшая за рамку, остаётся целой

/**
 * Серая вырезка всей клетки открытого ответа (с рамкой и полем вокруг), растянутая до CELL_W×CELL_H.
 * Окно openBox режет 0,9 мм от рамки и переводит в чёрно-белое: крупная цифра обрезается, тонкая рвётся, бледная
 * пропадает. Сеть цифр читает эту вырезку целиком и сама не обращает внимания на рамку.
 */
export function cellGray(img: GrayImage, H: H3, b: { x: number; y: number; w: number; h: number }): Uint8Array {
  const out = new Uint8Array(CELL_W * CELL_H);
  const sx = (b.w + 2 * CELL_PAD) / CELL_W, sy = (b.h + 2 * CELL_PAD) / CELL_H;
  for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
    let s = 0;
    for (let k = 0; k < 4; k++) { // среднее по четырём точкам внутри пикселя вырезки
      const [fx, fy] = applyH(H, b.x - CELL_PAD + (x + 0.25 + 0.5 * (k & 1)) * sx, b.y - CELL_PAD + (y + 0.25 + 0.5 * (k >> 1)) * sy);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= img.w || y0 + 1 >= img.h) { s += 200; continue; }
      const ax = fx - x0, ay = fy - y0, i = y0 * img.w + x0;
      s += (img.data[i] * (1 - ax) + img.data[i + 1] * ax) * (1 - ay) + (img.data[i + img.w] * (1 - ax) + img.data[i + img.w + 1] * ax) * ay;
    }
    out[y * CELL_W + x] = Math.round(s / 4);
  }
  return out;
}

/**
 * Лишние знаки в строке клеток открытого ответа: точка, запятая, минус — мелкое тёмное пятно в нижней половине клеток
 * отдельно от цифр (на реальных бланках «11,2» и «1,4»). Сеть цифр смотрит клетки по одной и запятую пропускает, поэтому
 * ответ с таким знаком отдаётся учителю. Линии рамки уточняются по снимку и вырезаются полосой EX_BAND; цифра,
 * разрезанная линией, склеивается обратно. Не считаются: обрывки бледной цифры (вплотную к ней) и бледный карандаш
 * (светлее EX_DARK от бумаги). Возвращает номера клеток со знаком. На 696 открытых ответах прежних снимков: 7 настоящих
 * точек после числа найдены, ложных нет (без порога EX_DARK_MID было 5 — обрывки цифр перед другой цифрой).
 */
const EX_STEP = 0.15, EX_BAND = 0.45, EX_LINK = 2, EX_MIN_A = 7, EX_MIN_S = 0.4, EX_MAX_W = 1.8, EX_MAX_H = 2.2;
const EX_DIGIT_H = 2.4, EX_LOWER = 0.45, EX_APART = 0.45, EX_DARK = 0.6, EX_DARK_MID = 0.5;
export function openExtras(at: At, gray: Gray, boxes: Array<{ x: number; y: number; w: number; h: number }>): Set<number> {
  const step = EX_STEP, band = EX_BAND, last = boxes[boxes.length - 1];
  const X0 = boxes[0].x - 0.6, X1 = last.x + last.w + 0.6, Y0 = boxes[0].y - 1.8, Y1 = boxes[0].y + boxes[0].h + 1.8;
  const cols = Math.ceil((X1 - X0) / step), rows = Math.ceil((Y1 - Y0) / step), N = cols * rows;
  // линия рамки на снимке: сдвиг до ±0,6 мм, при котором на ней больше всего тёмного
  const fit = (pos: number, along: (t: number, p: number) => number, from: number, to: number) => {
    let best = pos, bs = -1;
    for (let d = -0.6; d <= 0.6001; d += 0.15) {
      let n = 0;
      for (let t = from; t <= to; t += 0.3) if (along(t, pos + d) > 0) n++;
      if (n > bs) { bs = n; best = pos + d; }
    }
    return best;
  };
  const XA = boxes[0].x, XB = last.x + last.w;
  const hl = [boxes[0].y, boxes[0].y + boxes[0].h].map((y) => fit(y, (t, p) => at(t, p), XA + 0.5, XB - 0.5));
  const vl = [...boxes.map((b) => b.x), XB].map((x) => fit(x, (t, p) => at(p, t), hl[0] + 0.5, hl[1] - 0.5));
  const ink = new Uint8Array(N), mask = new Uint8Array(N), gv = new Float32Array(N);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = X0 + c * step, y = Y0 + r * step, i = r * cols + c;
    const onLine = (hl.some((l) => Math.abs(y - l) <= band) && x >= X0 + 0.3 && x <= X1 - 0.3)
      || (y >= hl[0] - band && y <= hl[1] + band && vl.some((l) => Math.abs(x - l) <= band));
    mask[i] = onLine ? 1 : 0;
    if (!onLine && at(x, y) > 0) { ink[i] = 1; gv[i] = gray(x, y); }
  }
  const all: number[] = [];
  for (let r = 0; r < rows; r += 2) for (let c = 0; c < cols; c += 2) { const v = gray(X0 + c * step, Y0 + r * step); if (v >= 0) all.push(v); }
  all.sort((a, b) => a - b);
  const paper = all.length ? all[Math.floor(all.length * 0.8)] : 255;
  // связные пятна; соседство до EX_LINK шагов, чтобы тонкий штрих с разрывами остался одним пятном
  const lab = new Int32Array(N).fill(-1);
  let n = 0;
  const st: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!ink[i] || lab[i] >= 0) continue;
    lab[i] = n; st.push(i);
    while (st.length) {
      const p = st.pop()!, x = p % cols, y = (p / cols) | 0;
      for (let dy = -EX_LINK; dy <= EX_LINK; dy++) for (let dx = -EX_LINK; dx <= EX_LINK; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const q = ny * cols + nx;
        if (ink[q] && lab[q] < 0) { lab[q] = n; st.push(q); }
      }
    }
    n++;
  }
  const par = Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => (par[a] === a ? a : (par[a] = find(par[a])));
  const join = (a: number, b: number) => { par[find(a)] = find(b); };
  // штрих, разрезанный линией: по обе стороны её полосы на той же вертикали (горизонтали) есть чернила
  const maxRun = Math.ceil((2 * band) / step) + 2;
  const runs = (len: number, cnt: number, idx: (k: number, j: number) => number) => {
    for (let k = 0; k < cnt; k++) {
      let prev = -1, gap = 0;
      for (let j = 0; j < len; j++) {
        const i = idx(k, j);
        if (ink[i]) { if (prev >= 0 && gap > 0 && gap <= maxRun) join(lab[prev], lab[i]); prev = i; gap = 0; }
        else if (mask[i] && prev >= 0) gap++;
        else { prev = -1; gap = 0; }
      }
    }
  };
  runs(rows, cols, (c, r) => r * cols + c);
  runs(cols, rows, (r, c) => r * cols + c);
  // и наискось: края кусков у линии ближе 2·band + 0,3 мм, а между ними только линия или чернила
  const edge = new Map<number, number[]>();
  for (let i = 0; i < N; i++) {
    if (!ink[i]) continue;
    const x = i % cols, y = (i / cols) | 0;
    let m = false;
    for (let dy = -1; dy <= 1 && !m; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && mask[ny * cols + nx]) { m = true; break; }
    }
    if (m) { const a = edge.get(lab[i]); if (a) a.push(i); else edge.set(lab[i], [i]); }
  }
  const keys = [...edge.keys()], maxG = Math.ceil((2 * band + 0.3) / step);
  for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
    if (find(keys[a]) === find(keys[b])) continue;
    let ok = false;
    for (const p of edge.get(keys[a])!) {
      const px = p % cols, py = (p / cols) | 0;
      for (const q of edge.get(keys[b])!) {
        const qx = q % cols, qy = (q / cols) | 0, d = Math.max(Math.abs(px - qx), Math.abs(py - qy));
        if (d > maxG) continue;
        let through = true;
        for (let t = 1; t < d; t++) {
          const i = Math.round(py + ((qy - py) * t) / d) * cols + Math.round(px + ((qx - px) * t) / d);
          if (!mask[i] && !ink[i]) { through = false; break; }
        }
        if (through) { ok = true; break; }
      }
      if (ok) break;
    }
    if (ok) join(keys[a], keys[b]);
  }
  const g = new Map<number, { a: number; x0: number; x1: number; y0: number; y1: number; pts: number[] }>();
  for (let i = 0; i < N; i++) {
    if (lab[i] < 0) continue;
    const k = find(lab[i]), x = i % cols, y = (i / cols) | 0;
    const o = g.get(k);
    if (!o) { g.set(k, { a: 1, x0: x, x1: x, y0: y, y1: y, pts: [i] }); continue; }
    o.a++; o.pts.push(i);
    if (x < o.x0) o.x0 = x;
    if (x > o.x1) o.x1 = x;
    if (y < o.y0) o.y0 = y;
    if (y > o.y1) o.y1 = y;
  }
  const groups = [...g.values()].map((o) => ({ ...o, wmm: (o.x1 - o.x0 + 1) * step, hmm: (o.y1 - o.y0 + 1) * step, cx: X0 + ((o.x0 + o.x1) / 2) * step, cy: Y0 + ((o.y0 + o.y1) / 2) * step }));
  const out = new Set<number>();
  const top = boxes[0].y, bh = boxes[0].h;
  for (const o of groups) {
    if (o.hmm >= EX_DIGIT_H || o.a < EX_MIN_A || o.wmm > EX_MAX_W || o.hmm > EX_MAX_H || o.wmm < EX_MIN_S || o.hmm < EX_MIN_S) continue;
    if (o.cy < top + bh * EX_LOWER || o.cy > top + bh + 0.2) continue;
    let near = Infinity;
    for (const d of groups) if (d !== o) for (const p of o.pts) {
      const x = p % cols, y = (p / cols) | 0;
      for (const q of d.pts) { const dd = Math.hypot((q % cols) - x, ((q / cols) | 0) - y) * step; if (dd < near) near = dd; }
    }
    if (near < EX_APART) continue;
    // знак между цифрами чаще оказывается обрывком соседней цифры (флажок «5», хвост «2»): там нужен тёмный, как ручкой
    const dark = o.pts.reduce((s, p) => s + gv[p], 0) / o.pts.length / paper;
    const before = groups.some((d) => d.hmm >= EX_DIGIT_H && d.cx > o.cx);
    if (dark > (before ? EX_DARK_MID : EX_DARK)) continue;
    let cell = boxes.findIndex((b) => o.cx >= b.x && o.cx < b.x + b.w);
    if (cell < 0) cell = o.cx < boxes[0].x ? 0 : boxes.length - 1;
    out.add(cell);
  }
  return out;
}

function openBox(at: At, b: { x: number; y: number; w: number; h: number }): OpenBox {
  const inset = 0.9, step = 0.15;
  const x0 = b.x + inset, x1 = b.x + b.w - inset, y0 = b.y + inset, y1 = b.y + b.h - inset;
  const cols = Math.floor((x1 - x0) / step), rows = Math.floor((y1 - y0) / step);
  const bitmap = new Uint8Array(cols * rows);
  let on = 0, top = rows, bottom = -1, left = cols, right = -1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = at(x0 + c * step, y0 + r * step);
    if (v > 0) {
      bitmap[r * cols + c] = 1;
      on++;
      if (r < top) top = r;
      if (r > bottom) bottom = r;
      if (c < left) left = c;
      if (c > right) right = c;
    }
  }

  // Очистка типографской рамки клетки. Лист изогнут, поэтому рамка уезжает от раскладки до ~1 мм (и идёт чуть
  // наклонно) и попадает в окно, даже когда положение рамки уже найдено (fitOpenFrame). Убираем пятна, которые целиком
  // лежат в краевой полосе окна (1,2 мм) и тянутся почти на всю его высоту (ширину): это остаток линии рамки.
  const bandPx = Math.round(1.2 / step), minSpan = 0.8;
  // Но тонкая «1», написанная вплотную к линии клетки, выглядит так же: высокое пятно в краевой полосе. Отличие —
  // настоящая линия рамки при этом видна отдельно, снаружи окна, и между ней и пятном светлый зазор.
  // side: с какой стороны окна пятно; from…to — его протяжённость вдоль этой стороны (в точках окна).
  const frameApart = (side: 'L' | 'R' | 'T' | 'B', from: number, to: number): boolean => {
    let gap = false;
    for (let k = 1; k <= Math.round(1.5 / step); k++) {
      let dark = 0;
      for (let i = from; i <= to; i++) {
        const v = side === 'L' ? at(x0 - k * step, y0 + i * step)
          : side === 'R' ? at(x0 + (cols - 1 + k) * step, y0 + i * step)
            : side === 'T' ? at(x0 + i * step, y0 - k * step)
              : at(x0 + i * step, y0 + (rows - 1 + k) * step);
        if (v > 0) dark++;
      }
      const share = dark / (to - from + 1);
      if (share <= 0.2) gap = true;
      else if (gap && share >= 0.7) return true;
    }
    return false;
  };
  const seen = new Uint8Array(cols * rows);
  const stack: number[] = [];
  for (let i0 = 0; i0 < cols * rows; i0++) {
    if (!bitmap[i0] || seen[i0]) continue;
    const comp: number[] = [];
    let cx0 = cols, cx1 = -1, cy0 = rows, cy1 = -1;
    stack.push(i0);
    seen[i0] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      comp.push(p);
      const x = p % cols, y = (p / cols) | 0;
      if (x < cx0) cx0 = x;
      if (x > cx1) cx1 = x;
      if (y < cy0) cy0 = y;
      if (y > cy1) cy1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const q = ny * cols + nx;
        if (bitmap[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    const tall = (cy1 - cy0 + 1) >= rows * minSpan, wide = (cx1 - cx0 + 1) >= cols * minSpan;
    const inSide = cx1 < bandPx || cx0 >= cols - bandPx, inEnd = cy1 < bandPx || cy0 >= rows - bandPx;
    const isFrame = (tall && inSide && !frameApart(cx1 < bandPx ? 'L' : 'R', cy0, cy1)) || (wide && inEnd && !frameApart(cy1 < bandPx ? 'T' : 'B', cx0, cx1));
    if (isFrame) for (const p of comp) { bitmap[p] = 0; on--; }
  }

  // Пересчитываем габариты чернил после очистки рамки
  top = rows; bottom = -1; left = cols; right = -1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (bitmap[r * cols + c]) {
      if (r < top) top = r;
      if (r > bottom) bottom = r;
      if (c < left) left = c;
      if (c > right) right = c;
    }
  }

  // Цифра — рисунок высотой не меньше ~45 % клетки; точки и короткие чёрточки — случайные пятна
  const heightMm = bottom >= 0 ? (bottom - top + 1) * step : 0;
  const widthMm = right >= 0 ? (right - left + 1) * step : 0;
  const ink = cols * rows ? on / (cols * rows) : 0;
  return { ink, hasDigit: ink > 0.02 && heightMm >= 2.4, heightMm, widthMm, cols, rows, bitmap };
}

/**
 * Совпадают ли напечатанные кружки бланка с раскладкой: на контуре кружка должно быть тёмное,
 * чуть снаружи — светлое. Код бланка (4 квадратика) иногда случайно «сходится» и на неверной четвёрке
 * меток (например, из закрашенных кружков, когда настоящая метка закрыта пальцем или бликом) —
 * тогда ответы читались со сдвигом. Эта проверка такие четвёрки отсекает.
 */
export function ringScore(at: At, layout: OmrLayout): number {
  const per = ringParts(at, layout);
  return per.length ? per[per.length >> 1] : 0;
}
/** Оценка каждого кружка бланка по возрастанию (см. ringScore) */
function ringParts(at: At, layout: OmrLayout): number[] {
  return ringPartsOf(at, [layout.variant, ...layout.tests.map((t) => t.options), ...layout.matching.flatMap((m) => m.rows.map((r) => r.options))]);
}
function ringPartsOf(at: At, groups: OmrCircle[][]): number[] {
  const N = 16;
  const per: number[] = [];
  for (const g of groups) {
    // Ряд ищется со своим небольшим сдвигом: у изогнутого листа кружки лежат не там, где в раскладке, но рядом
    const { dx, dy } = refineRowOffset(g, at);
    for (const c of g) {
      const R = c.d / 2;
      let ring = 0, out = 0, tot = 0;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        let hit = 0, bad = false;
        for (const dr of [-0.35, -0.15, 0, 0.15]) {
          const v = at(c.x + dx + (R + dr) * ca, c.y + dy + (R + dr) * sa);
          if (v < 0) { bad = true; break; }
          if (v > 0) hit = 1;
        }
        const o = at(c.x + dx + (R + 0.6) * ca, c.y + dy + (R + 0.6) * sa);
        if (bad || o < 0) continue;
        tot++; ring += hit; out += o;
      }
      if (tot) per.push((ring - out) / tot);
    }
  }
  per.sort((p, q) => p - q);
  return per;
}
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

/**
 * Лист, сложенный пополам: у сгиба излом, половинки выгнуты, и по четырём меткам кружки за сгибом оказываются на 2–3 мм
 * в стороне, а столбцы одного задания на соответствие — с разным сдвигом. Общий сдвиг ряда тут не помогает, поэтому
 * место ищется по блокам (столбик тестов, таблица соответствия): у каждого столбца кружков свой сдвиг, соседние
 * столбцы расходятся не больше чем на SEAT_HOP шагов. Все строки блока сдвигаются вместе, поэтому на соседний ряд
 * или столбец блок не «перескакивает» (крайний ряд тогда остался бы без колец). Отдаёт раскладку с кружками на
 * найденных местах; годится она, только если кружки совпали везде (avg) и в каждом блоке отдельно (worst).
 */
function seatCircles(at: At, layout: OmrLayout): { seat: OmrLayout; avg: number; worst: number } {
  const byCols = new Map<string, OmrCircle[][]>();
  for (const t of layout.tests) {
    const key = t.options.map((o) => o.x).join(',');
    byCols.set(key, [...(byCols.get(key) ?? []), t.options]);
  }
  const blocks = [...byCols.values(), ...layout.matching.map((m) => m.rows.map((r) => r.options))];
  // Кружки повторяются через 5 мм, и при сдвиге больше половины шага столбцы блока садятся на соседние (ответы со
  // сдвигом на столбец). У таблицы соответствия есть рамка — её место однозначно, поиск столбцов идёт вокруг него
  const center = new Map<OmrCircle[][], { x: number; y: number }>();
  for (const m of layout.matching) center.set(blocks[byCols.size + layout.matching.indexOf(m)], fitFrame(at, m.frame));
  const n = 2 * SEAT_RANGE + 1, total = n * n;
  const moved = new Map<OmrCircle[], OmrCircle[]>();
  for (const rows of blocks) {
    // центр поиска — на той же сетке шагов, что и без рамки
    const f0 = center.get(rows), c0 = f0 ? { x: Math.round(f0.x / SEAT_STEP) * SEAT_STEP, y: Math.round(f0.y / SEAT_STEP) * SEAT_STEP } : { x: 0, y: 0 };
    const back: Int32Array[] = [];
    let cur = new Float64Array(0);
    rows[0].forEach((_, c) => {
      const next = new Float64Array(total), from = new Int32Array(total);
      for (let i = 0; i < total; i++) {
        const x = i % n, y = (i / n) | 0, rx = (x - SEAT_RANGE) * SEAT_STEP, ry = (y - SEAT_RANGE) * SEAT_STEP, dx = c0.x + rx, dy = c0.y + ry;
        let prev = 0;
        if (c) {
          prev = -Infinity;
          for (let yy = Math.max(0, y - SEAT_HOP); yy <= Math.min(n - 1, y + SEAT_HOP); yy++) for (let xx = Math.max(0, x - SEAT_HOP); xx <= Math.min(n - 1, x + SEAT_HOP); xx++) {
            const v = cur[yy * n + xx] - 0.02 * (Math.abs(xx - x) + Math.abs(yy - y));
            if (v > prev) { prev = v; from[i] = yy * n + xx; }
          }
        }
        // Чуть дороже дальние сдвиги: при равном совпадении кольца берутся ближние
        next[i] = prev + mean(rows.map((r) => circleRingMatch(at, r[c], dx, dy))) - 0.004 * Math.hypot(rx, ry);
      }
      back.push(from);
      cur = next;
    });
    let i = 0;
    for (let k = 1; k < total; k++) if (cur[k] > cur[i]) i = k;
    const shift: Array<{ dx: number; dy: number }> = [];
    for (let c = back.length - 1; c >= 0; c--) {
      shift[c] = { dx: c0.x + ((i % n) - SEAT_RANGE) * SEAT_STEP, dy: c0.y + (((i / n) | 0) - SEAT_RANGE) * SEAT_STEP };
      i = back[c][i];
    }
    for (const r of rows) moved.set(r, r.map((o, c) => ({ ...o, x: o.x + shift[c].dx, y: o.y + shift[c].dy })));
  }
  const to = (o: OmrCircle[]) => moved.get(o) ?? o;
  const seat: OmrLayout = {
    ...layout,
    tests: layout.tests.map((t) => ({ ...t, options: to(t.options) })),
    matching: layout.matching.map((m) => ({ ...m, rows: m.rows.map((r) => ({ ...r, options: to(r.options) })) })),
  };
  return { seat, avg: mean(ringParts(at, seat)), worst: Math.min(...blocks.map((rows) => mean(ringPartsOf(at, rows.map(to))))) };
}
/**
 * Сдвиг печатной рамки таблицы соответствия (до FRAME_RANGE мм): доля тёмных точек на её сторонах. Кружки внутри дают
 * на линии рамки лишь отдельные касания, поэтому место рамки однозначно. Боковые стороны считаются по худшей из двух:
 * иначе рамка, сдвинутая на соседнюю (верх и низ у них на одной линии), сходится одним краем. Не нашлась — сдвиг нулевой.
 */
function fitFrame(at: At, f: { x: number; y: number; w: number; h: number }): { x: number; y: number } {
  // стороны: левая, правая, верх, низ — точки и направление поперёк линии
  const sides: Array<{ pts: Array<[number, number]>; px: number; py: number }> = [
    { pts: [], px: 1, py: 0 }, { pts: [], px: 1, py: 0 }, { pts: [], px: 0, py: 1 }, { pts: [], px: 0, py: 1 },
  ];
  for (let y = f.y + 0.5; y <= f.y + f.h - 0.5; y += 0.25) { sides[0].pts.push([f.x, y]); sides[1].pts.push([f.x + f.w, y]); }
  for (let x = f.x + 0.5; x <= f.x + f.w - 0.5; x += 0.25) { sides[2].pts.push([x, f.y]); sides[3].pts.push([x, f.y + f.h]); }
  // stride — каждая какая точка стороны берётся (грубый поиск идёт по разреженным точкам: он вчетверо быстрее)
  const score = (dx: number, dy: number, stride: number) => {
    // у изогнутого листа стороны рамки расходятся до ~0,6 мм: каждая сторона ищется со своим небольшим сдвигом
    const share = sides.map(({ pts, px, py }) => Math.max(...SIDE_SHIFTS.map((t) => {
      let hit = 0, tot = 0;
      for (let i = 0; i < pts.length; i += stride) {
        const [x, y] = pts[i];
        tot++;
        for (const o of [-0.2, 0, 0.2]) if (at(x + dx + (o + t) * px, y + dy + (o + t) * py) > 0) { hit++; break; }
      }
      return hit / tot;
    })));
    return (2 * Math.min(share[0], share[1]) + share[2] + share[3]) / 4;
  };
  let best = { x: 0, y: 0, s: 0 };
  const scan = (cx: number, cy: number, rx: number, ry: number, step: number, stride: number) => {
    best = { ...best, s: score(best.x, best.y, stride) - 0.004 * Math.hypot(best.x, best.y) };
    for (let iy = -Math.round(ry / step); iy <= Math.round(ry / step); iy++) for (let ix = -Math.round(rx / step); ix <= Math.round(rx / step); ix++) {
      const dx = cx + ix * step, dy = cy + iy * step;
      // при равной оценке — меньший сдвиг
      const s = score(dx, dy, stride) - 0.004 * Math.hypot(dx, dy);
      if (s > best.s + 1e-9) best = { x: dx, y: dy, s };
    }
  };
  scan(0, 0, FRAME_RANGE, FRAME_RANGE / 2, 0.4, 4);
  scan(best.x, best.y, 0.4, 0.4, 0.1, 1);
  return best.s >= FRAME_SURE ? { x: best.x, y: best.y } : { x: 0, y: 0 };
}
/** Предел поиска рамки (мм), доля тёмных точек, с которой рамка считается найденной, и свои сдвиги сторон (мм): у листа,
 * согнутого «домиком» через таблицу, её стороны расходятся на ~2 мм (пачка batch-17, №10) */
const FRAME_RANGE = 6, FRAME_SURE = 0.7, SIDE_SHIFTS = [-1.2, -0.6, 0, 0.6, 1.2];

/** Поиск места блока вокруг рамки (или раскладки): шаг и предел сдвига (в шагах; до 3,2 мм), наибольшее расхождение соседних столбцов (в шагах) */
const SEAT_STEP = 0.4, SEAT_RANGE = 8, SEAT_HOP = 2;

/** Начиная с какого ringScore раскладка считается совпавшей со снимком */
export const RING_MIN = 0.5;
/**
 * Средняя оценка кружков, при которой четвёрка меток не вызывает сомнений. На реальных снимках у настоящей четвёрки
 * она 0,84–0,98, у «смешанной» с меткой нижнего листа стопки — 0,61–0,65; ниже порога включается запасной поиск.
 */
const RING_AVG_SURE = 0.75;

/**
 * Порог повторного чтения клетки открытого ответа. Бледный карандаш темнее бумаги всего на 15–30 %, строгая бинаризация
 * (0,8) его не видит, и клетка выглядит пустой. Клетку, где цифра не нашлась, перечитываем с этим порогом; клетки с
 * найденной цифрой не трогаем — их рисунок (по нему подсказывается цифра) остаётся прежним.
 */
const OPEN_SOFT_K = 0.88;

/** Пороги поиска меток: сначала строгий (метки почти чёрные), потом мягче — у тёмного стола или в тени краевая метка не всегда темнее 0,4 от среднего окна */
const MARKER_K = [0.4, 0.55, 0.7];

export interface OmrOptions {
  /** Допустимые коды бланка (у химии и физики одинаковая раскладка, а коды разные). По умолчанию — код раскладки. */
  codes?: number[];
}

interface Located { best: { score: number; mism: number; rot: number; H: H3; at: At; ring: Blob[]; fit: number; avg: number; seat?: OmrLayout } | null; shapeBad: boolean; anyMarkers: boolean; dstRing: number[][]; k: number; missingHint?: string }

/**
 * Какого угла бланка не видно. Три квадрата принимаются за метки, только если по ним бланк ложится на снимок: остальные
 * тёмные пятна (закрашенные кружки, квадратики кода) попадают на свои места в раскладке. Просто «похожей» тройки мало:
 * закрашенные кружки того же размера, что метки, и первая попавшаяся тройка обычно называла не тот угол.
 */
function findMissingHint(sq: Blob[], w: number, h: number, layout: OmrLayout): string | undefined {
  if (sq.length < 3 || sq.length > 140) return undefined;
  const lm = layout.markers; // TL, TR, BL, BR
  const LW = Math.hypot(lm[1].x - lm[0].x, lm[1].y - lm[0].y), LH = Math.hypot(lm[2].x - lm[0].x, lm[2].y - lm[0].y);
  const want = LW / LH, diagPerSide = Math.hypot(LW, LH) / lm[0].size;
  interface Triple { p: number; q: number; r: number; area: number }
  const triples: Triple[] = [];
  for (let p = 0; p < sq.length; p++) for (let q = 0; q < sq.length; q++) {
    // q — конец длинной стороны, r — короткой, обе выходят из p
    if (q === p) continue;
    const ux = sq[q].cx - sq[p].cx, uy = sq[q].cy - sq[p].cy, d1 = Math.hypot(ux, uy);
    if (d1 < w * 0.12) continue;
    for (let r = 0; r < sq.length; r++) {
      if (r === p || r === q) continue;
      const vx = sq[r].cx - sq[p].cx, vy = sq[r].cy - sq[p].cy, d2 = Math.hypot(vx, vy);
      if (d2 < h * 0.05 || d2 > d1 || Math.abs(Math.log(d1 / d2 / want)) > 0.38) continue;
      if (Math.abs(ux * vx + uy * vy) / (d1 * d2) > 0.25) continue;
      const areas = [sq[p].area, sq[q].area, sq[r].area];
      if (Math.max(...areas) > Math.min(...areas) * 2.6) continue;
      const rel = Math.hypot(d1, d2) / (Math.sqrt((areas[0] + areas[1] + areas[2]) / 3) * diagPerSide);
      if (rel < 0.7 || rel > 1.5) continue;
      triples.push({ p, q, r, area: d1 * d2 });
    }
  }
  triples.sort((a, b) => b.area - a.area);
  const spots = [...layout.variant, ...layout.tests.flatMap((t) => t.options), ...layout.matching.flatMap((m) => m.rows.flatMap((x) => x.options)), ...layout.codeCells.filter((c) => c.bit)];
  let best: { share: number; sx: number; sy: number } | null = null;
  for (const t of triples.slice(0, HINT_TRIPLES)) {
    const P = sq[t.p], Q = sq[t.q], R = sq[t.r];
    const ux = Q.cx - P.cx, uy = Q.cy - P.cy, vx = R.cx - P.cx, vy = R.cy - P.cy, det = ux * vy - uy * vx;
    if (!det) continue;
    // Угол p: по направлению обхода это левый верхний или правый нижний (det > 0), иначе правый верхний или левый нижний
    for (const c of det > 0 ? [0, 3] : [1, 2]) {
      const sx = c % 2 ? -1 : 1, sy = c > 1 ? -1 : 1;
      const at3: number[][] = [[0, 0], [LW * sx, 0], [0, LH * sy], [LW * sx, LH * sy]].map(([x, y]) => [lm[c].x + x, lm[c].y + y]);
      // Доля пятен внутри бланка, попавших на свои места, если четвёртый угол — в точке (fx, fy)
      const share = (fx: number, fy: number, near: number, min: number) => {
        const H = solveHomography([[P.cx, P.cy], [Q.cx, Q.cy], [R.cx, R.cy], [fx, fy]], at3);
        if (!H) return 0;
        let hit = 0, all = 0;
        const maxMiss = (1 - min) * sq.length;
        for (const b of sq) {
          if (b === P || b === Q || b === R) continue;
          const [X, Y] = applyH(H, b.cx, b.cy);
          if (X < lm[0].x || X > lm[3].x || Y < lm[0].y || Y > lm[3].y + 2) continue;
          all++;
          if (spots.some((o) => (o.x - X) * (o.x - X) + (o.y - Y) * (o.y - Y) < near * near)) hit++;
          else if (all - hit > maxMiss) return 0;
        }
        return all < HINT_MIN_SPOTS ? 0 : hit / all;
      };
      const fx = Q.cx + R.cx - P.cx, fy = Q.cy + R.cy - P.cy;
      if (share(fx, fy, 3.5, 0.5) < 0.5) continue;
      // Лист снят под углом — четвёртый угол не точно на параллелограмме: ищем его рядом
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        const x = fx + a * 0.03 * ux + b * 0.04 * vx, y = fy + a * 0.03 * uy + b * 0.04 * vy;
        const got = share(x, y, HINT_NEAR, HINT_SHARE);
        if (got >= HINT_SHARE && (!best || got > best.share)) best = { share: got, sx: x, sy: y };
      }
    }
  }
  if (!best) return undefined;
  const { sx, sy } = best;
  const cornerName = `${sy < h / 2 ? 'верхний' : 'нижний'} ${sx < w / 2 ? 'левый' : 'правый'}`;
  const outOfFrame = sx < 20 || sx > w - 20 || sy < 20 || sy > h - 20;
  return outOfFrame
    ? `Не виден ${cornerName} угол бланка: метка вышла за пределы кадра. Отодвиньте камеру чуть назад.`
    : `Не виден ${cornerName} угол бланка: метка перекрыта пальцем, бликом или тенью.`;
}
/** Подсказка «не виден угол»: сколько самых больших троек проверяем, допуск места пятна (мм), нужная доля и число пятен */
const HINT_TRIPLES = 80, HINT_NEAR = 2, HINT_SHARE = 0.9, HINT_MIN_SPOTS = 5;

/**
 * Сложенный лист: сколько четвёрок проверять и какими должны быть оценки кружков (в среднем и в худшем блоке), чтобы
 * принять. На 60 фото у настоящих четвёрок 0,89–0,97 и 0,76–0,94, у ложных (метка закрыта, взята с нижнего листа) худший блок до 0,67.
 */
const SEAT_TRIES = 4, SEAT_AVG = 0.8, SEAT_WORST = 0.72;

/** Ищет метки и поворот бланка: порог меток ослабляем, пока не сойдётся код бланка */
function locate(img: GrayImage, layout: OmrLayout, opts: OmrOptions): Located {
  const { w, h } = img;
  const win = Math.max(31, Math.round(w / 8) | 1);
  const lm = layout.markers; // TL, TR, BL, BR
  const want = Math.hypot(lm[1].x - lm[0].x, lm[1].y - lm[0].y) / Math.hypot(lm[2].x - lm[0].x, lm[2].y - lm[0].y);
  const bin = adaptiveBinary(img, win, 0.8);
  const dstRing: number[][] = [[lm[0].x, lm[0].y], [lm[1].x, lm[1].y], [lm[3].x, lm[3].y], [lm[2].x, lm[2].y]]; // по часовой
  const codes = opts.codes ?? [layout.code];
  const popcount = (n: number) => { let c = 0; for (; n; n >>= 1) c += n & 1; return c; };
  let best: Located['best'] = null;
  let shapeBad = false;
  let anyMarkers = false;
  let kUsed = MARKER_K[0];
  let missingHint: string | undefined;
  const found = () => !!best && best.mism === 0 && best.fit >= RING_MIN;
  const sure = () => found() && (best as NonNullable<Located['best']>).avg >= RING_AVG_SURE;
  const squares: Blob[][] = [];
  const squaresAt = (k: number) => components(adaptiveBinary(img, win, k), w, h).filter((c) => {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    return c.area >= w * h * 0.00007 && c.iso > 0.45 && c.solid > 0.8 && c.solid < 1.35 && Math.max(bw, bh) < w * 0.12;
  });
  // Четвёрки, у которых сошёлся код бланка: среди них ищется лист, сложенный пополам
  const coded = new Map<string, NonNullable<Located['best']>>();
  // Кандидатов несколько (в кадр может попасть соседняя полоска листа): выбираем того, у кого сходится код бланка
  const tryQuads = (cands: Corners[], k: number, shifts: number[] = [0]) => {
    for (const mk of cands) {
      const d = (a: Blob, b: Blob) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
      const got = (d(mk.TL, mk.TR) + d(mk.BL, mk.BR)) / (d(mk.TL, mk.BL) + d(mk.TR, mk.BR));
      // форма должна быть как у бланка, в любом из поворотов на 90°
      if (Math.min(got / want, want / got) < 0.6 && Math.min(got * want, 1 / (got * want)) < 0.6) { shapeBad = true; continue; }
      const ring = [mk.TL, mk.TR, mk.BR, mk.BL];
      for (let rot = 0; rot < 4; rot++) {
        const src = dstRing.map((_, i) => [ring[(i + rot) % 4].cx, ring[(i + rot) % 4].cy]);
        const H = solveHomography(dstRing, src);
        if (!H) continue;
        const at = sampler(bin, w, h, H);
        let bits = layout.codeCells.map((c) => squareFill(at, c.x, c.y, c.size));
        // Квадратики кода рядом, но не на месте: берём общий сдвиг, при котором тёмного в них больше всего
        if (shifts.length > 1 && bits[0] >= 0.15 && bits[0] < 0.9) {
          const sum = (b: number[]) => b.reduce((a, f) => a + f, 0);
          for (const dy of shifts) for (const dx of shifts) {
            const moved = layout.codeCells.map((c) => squareFill(at, c.x + dx, c.y + dy, c.size));
            if (sum(moved) > sum(bits) + 1e-9) bits = moved;
          }
        }
        const first = bits[0];
        const value = bits.slice(1).reduce((a, f) => (a << 1) | (f > 0.5 ? 1 : 0), 0);
        let mism = Math.min(...codes.map((c) => popcount(c ^ value)));
        if (first < 0.5) mism += 2;
        // Код сошёлся — проверяем, что и кружки бланка лежат на своих местах
        const per = mism === 0 ? ringParts(at, layout) : [];
        const fit = per.length ? per[per.length >> 1] : 0;
        const avg = mean(per);
        // Из четвёрок, прошедших проверку, берётся та, у которой на месте больше кружков (средняя оценка): у «смешанной»
        // четвёрки (три свои метки и метка нижнего листа стопки) медиана тоже высокая, а средняя заметно ниже
        const score = mism * 10 - first - (fit >= RING_MIN ? 100 + 10 * avg : 0) - fit;
        if (mism === 0) coded.set(ring.map((c) => `${c.cx | 0},${c.cy | 0}`).join(';') + rot, { score, mism, rot, H, at, ring, fit, avg });
        if (!best || score < best.score) { best = { score, mism, rot, H, at, ring, fit, avg }; kUsed = k; }
      }
    }
  };
  for (const k of MARKER_K) {
    const sqCandidates = squaresAt(k);
    squares.push(sqCandidates);
    const cands = findMarkers(adaptiveBinary(img, win, k), w, h, Math.max(want, 1 / want));
    if (!cands.length) {
      if (!missingHint) missingHint = findMissingHint(sqCandidates, w, h, layout);
      continue;
    }
    anyMarkers = true;
    tryQuads(cands, k);
    if (found()) break;
  }
  // Бланк не нашёлся среди самых крайних квадратов кадра (их заслонили метки соседних листов стопки) либо нашёлся
  // сомнительно: кружки совпали не все — возможно, одна из меток взята с нижнего листа
  if (!sure()) {
    const before = { best, kUsed, shapeBad };
    const diagPerSide = Math.hypot(lm[3].x - lm[0].x, lm[3].y - lm[0].y) / lm[0].size;
    for (let i = 0; i < squares.length && !sure(); i++) tryQuads(findMarkersWide(squares[i], Math.max(want, 1 / want), diagPerSide), MARKER_K[i]);
    for (const k of LAST_KS) if (!found()) tryQuads(findMarkersWide(squaresAt(k), Math.max(want, 1 / want), diagPerSide, true), k, CODE_SHIFTS);
    // Не помогло — итог и причина отказа остаются такими, какими были без запасного поиска
    if (found()) anyMarkers = true;
    else ({ best, kUsed, shapeBad } = before);
  }
  if (!sure() && coded.size) {
    // Кружки не сошлись — возможно, лист сложен пополам. Настоящая четвёрка — та, у которой они находятся по блокам
    let pick: Located['best'] = null;
    for (const c of [...coded.values()].sort((a, b) => b.avg - a.avg).slice(0, SEAT_TRIES)) {
      const { seat, avg, worst } = seatCircles(c.at, layout);
      if (avg >= SEAT_AVG && worst >= SEAT_WORST && (!pick || avg > pick.avg)) pick = { ...c, seat, avg, fit: Math.max(c.fit, RING_MIN) };
    }
    if (pick) { best = pick; anyMarkers = true; missingHint = undefined; }
  }
  if (!found() && !missingHint) {
    for (const k of MARKER_K) {
      const minArea = w * h * 0.00007;
      const sqCandidates = components(adaptiveBinary(img, win, k), w, h).filter((c) => {
        const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
        return c.area >= minArea && c.iso > 0.45 && c.solid > 0.8 && c.solid < 1.35 && Math.max(bw, bh) < w * 0.12;
      });
      missingHint = findMissingHint(sqCandidates, w, h, layout);
      if (missingHint) break;
    }
  }
  return { best, shapeBad, anyMarkers, dstRing, k: kUsed, missingHint };
}

/** Подходит ли раскладка к снимку по кружкам: средняя оценка высокая либо (лист изогнут) ряды находятся дальним поиском */
const ringsOk = (at: At, layout: OmrLayout, avg: number) => avg >= RING_AVG_SURE || ringsFar(at, layout) >= RINGS_FAR_MIN;

/** Прочитанный бланк: его место на снимке — чтобы искать рядом с ним другие */
export interface Place { toPhoto: number[]; layout: OmrLayout }

/**
 * Сколько бланков целиком видно на снимке, не считая уже прочитанного (seen), — до limit. Нужен только счёт: на
 * групповом фото обычный поиск берёт один бланк или отказывает, и проверяющий не узнаёт, что остальные не прочитаны.
 * Четвёрки собираются из пар «длинная сторона» подходящего для меток размера, настоящие отбирают код бланка и кружки.
 */
export function countBlanks(img: GrayImage, layouts: OmrLayout[], seen: Place | null, limit: number): number {
  const { w, h } = img;
  const win = Math.max(31, Math.round(w / 8) | 1);
  const places: Place[] = seen ? [seen] : [];
  const center = (p: Place) => applyH(p.toPhoto, p.layout.strip.w / 2, p.layout.strip.h / 2);
  const inSeen = (x: number, y: number) => {
    if (!seen) return false;
    const { strip } = seen.layout;
    const q = [[0, 0], [strip.w, 0], [strip.w, strip.h], [0, strip.h]].map(([a, b]) => applyH(seen.toPhoto, a, b));
    const turn = q.map((p, i) => { const n = q[(i + 1) % 4]; return (n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]); });
    return turn.every((t) => t >= 0) || turn.every((t) => t <= 0);
  };
  const dist = (a: Blob, b: Blob) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
  let bin: Uint8Array | null = null;
  for (const k of MANY_K) {
    const sq = components(adaptiveBinary(img, win, k), w, h).filter((c) => {
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      return c.area >= w * h * 0.00005 && c.iso > 0.35 && c.solid > 0.8 && c.solid < 1.35 && Math.max(bw, bh) < w * 0.12 && !inSeen(c.cx, c.cy);
    });
    if (sq.length < 4 || sq.length > 220) continue;
    bin ??= adaptiveBinary(img, win, 0.8);
    for (const layout of layouts) {
      const lm = layout.markers; // TL, TR, BL, BR
      const LW = lm[1].x - lm[0].x, LH = lm[2].y - lm[0].y;
      const dst = [[lm[0].x, lm[0].y], [lm[1].x, lm[1].y], [lm[3].x, lm[3].y], [lm[2].x, lm[2].y]];
      const sides: Array<{ a: Blob; b: Blob; d: number }> = [];
      for (const a of sq) for (const b of sq) {
        if (a === b || Math.max(a.area, b.area) > Math.min(a.area, b.area) * 2.6) continue;
        const d = dist(a, b), rel = d / ((Math.sqrt((a.area + b.area) / 2) * LW) / lm[0].size);
        if (rel > 0.75 && rel < 1.4) sides.push({ a, b, d });
      }
      for (const T of sides) for (const B of sides) {
        if (T.a === B.a || T.b === B.b || T.a === B.b || T.b === B.a || Math.abs(Math.log(T.d / B.d)) > 0.15) continue;
        const l = dist(T.a, B.a), r = dist(T.b, B.b);
        if (Math.abs(Math.log(l / r)) > 0.3 || Math.abs(Math.log(((T.d + B.d) * LH) / ((l + r) * LW))) > 0.35) continue;
        const ux = T.b.cx - T.a.cx, uy = T.b.cy - T.a.cy, vx = B.a.cx - T.a.cx, vy = B.a.cy - T.a.cy;
        if (ux * vy - uy * vx <= 0 || Math.abs(ux * vx + uy * vy) / (T.d * l) > 0.3) continue;
        const toPhoto = solveHomography(dst, [[T.a.cx, T.a.cy], [T.b.cx, T.b.cy], [B.b.cx, B.b.cy], [B.a.cx, B.a.cy]]);
        if (!toPhoto) continue;
        const [x, y] = center({ toPhoto, layout });
        if (places.some((p) => { const c = center(p); return Math.hypot(c[0] - x, c[1] - y) < 0.7 * Math.min(l, r); })) continue;
        const at = sampler(bin, w, h, toPhoto);
        const bits = layout.codeCells.map((c) => squareFill(at, c.x, c.y, c.size));
        if (bits[0] < 0.5 || bits.slice(1).reduce((v, f) => (v << 1) | (f > 0.5 ? 1 : 0), 0) !== layout.code) continue;
        const per = ringParts(at, layout);
        if (per[per.length >> 1] < RING_MIN || !ringsOk(at, layout, per.reduce((v, f) => v + f, 0) / per.length)) continue;
        places.push({ toPhoto, layout });
        if (places.length - (seen ? 1 : 0) >= limit) return limit;
      }
    }
  }
  return places.length - (seen ? 1 : 0);
}
/** Пороги меток при счёте бланков: на групповом фото метки мелкие и бледные, поэтому начинаем с самых мягких */
const MANY_K = [0.8, 0.7, 0.55];

/** Считывает одну полоску бланка. Если codeOk = false, снимок лучше не использовать. */
export function omrRead(img: GrayImage, layout: OmrLayout, opts: OmrOptions = {}): OmrResult {
  const { w, h } = img;
  const { best, shapeBad, anyMarkers, dstRing, missingHint } = locate(img, layout, opts);
  if (!anyMarkers) return missingHint ? { ok: false, reason: 'markers', missingHint } : { ok: false, reason: 'markers' };
  if (!best) return missingHint ? { ok: false, reason: shapeBad ? 'shape' : 'homography', missingHint } : { ok: false, reason: shapeBad ? 'shape' : 'homography' };
  const { at, ring } = best;
  const read = best.seat ?? layout; // лист сложен пополам — кружки читаются на найденных местах

  // Качество снимка: сколько пикселей приходится на мм бланка и насколько сильно он снят под углом
  const edge = (a: Blob, b: Blob) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
  const e = [edge(ring[0], ring[1]), edge(ring[1], ring[2]), edge(ring[2], ring[3]), edge(ring[3], ring[0])];
  const mmE = [0, 1, 2, 3].map((i) => Math.hypot(dstRing[(i + 1) % 4][0] - dstRing[i][0], dstRing[(i + 1) % 4][1] - dstRing[i][1]));
  const pxPerMm = e.reduce((a, v) => a + v, 0) / mmE.reduce((a, v) => a + v, 0);
  const skew = Math.max(Math.max(e[0], e[2]) / Math.min(e[0], e[2]), Math.max(e[1], e[3]) / Math.min(e[1], e[3]));

  // Средняя оценка кружков низкая: либо лист сильно изогнут (с дальним поиском кольца ряда находятся все), либо одна из
  // меток чужая (нижний лист стопки) — тогда ряды не сходятся и с дальним поиском, и ответы читались бы со сдвигом
  let soft: At | null = null;
  const atSoft = () => (soft ??= sampler(adaptiveBinary(img, Math.max(31, Math.round(w / 8) | 1), OPEN_SOFT_K), w, h, best.H));
  // Контуры кружков напечатаны бледно (кончается тонер): при строгом пороге кольца рвутся, и настоящая четвёрка меток
  // набирает лишь 0,75 (пачка batch-20, №36). Тогда кольца проверяются по мягкой бинаризации: у настоящей четвёрки
  // дальний поиск даёт 0,93, у четвёрки с чужой меткой — 0,47
  const codeOk = best.mism === 0 && best.fit >= RING_MIN && (ringsOk(at, layout, best.avg) || ringsFar(atSoft(), layout) >= RINGS_FAR_MIN);
  const toPhoto = best.H;
  const gray: Gray = (x, y) => {
    const [u, v] = applyH(best.H, x, y);
    const ix = Math.round(u), iy = Math.round(v);
    return ix < 0 || iy < 0 || ix >= w || iy >= h ? -1 : img.data[iy * w + ix];
  };
  return {
    ok: true,
    codeOk,
    ...(missingHint && !codeOk ? { missingHint } : {}),
    quality: { pxPerMm, skew, ring: best.fit },
    rotation: best.rot * 90,
    toPhoto: best.H,
    variant: pickOne(read.variant, at, codeOk, gray),
    tests: read.tests.map((t) => ({ q: t.q, ...pickOne(t.options, at, codeOk, gray) })),
    matching: read.matching.map((m) => ({ q: m.q, rows: m.rows.map((r) => ({ row: r.row, ...pickOne(r.options, at, codeOk, gray) })) })),
    open: layout.open.map((o) => {
      const { dx, dy } = fitOpenFrame(at, o.boxes);
      const extras = openExtras(at, gray, o.boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy })));
      return {
        q: o.q,
        boxes: o.boxes.map((b, j): OpenBox => {
          const box = readCell(b);
          return extras.has(j) ? { ...box, extra: true } : box;
        }),
      };
      function readCell(b: (typeof o.boxes)[number]): OpenBox {
          let cell = { ...b, x: b.x + dx, y: b.y + dy };
          // У загнутого края листа клетки одной строки уезжают по-разному: рамка этой клетки ищется отдельно
          const own = fitOpenFrame(at, [cell]);
          if (own.here < CELL_OFF && own.s > CELL_SURE) cell = { ...cell, x: cell.x + own.dx, y: cell.y + own.dy };
          const strict = openBox(at, cell);
          if (strict.hasDigit) return { ...strict, gray: cellGray(img, toPhoto, cell) };
          const faint = openBox(atSoft(), cell);
          return faint.hasDigit ? { ...faint, gray: cellGray(img, toPhoto, cell) } : strict;
      }
    }),
  };
}

/** Что «видит» распознавание: чёрно-белая картинка (по ней ищутся метки) и найденные метки — для подсказки пользователю, если снимок не прочитался */
export function omrDebug(img: GrayImage, layout: OmrLayout): { bin: Uint8Array; markers: Array<{ x: number; y: number }> } {
  const { w } = img;
  const win = Math.max(31, Math.round(w / 8) | 1);
  const { best, k } = locate(img, layout, {});
  const bin = adaptiveBinary(img, win, best ? k : MARKER_K[0]);
  return { bin, markers: best ? best.ring.map((m) => ({ x: m.cx, y: m.cy })) : [] };
}

/**
 * Чтение бланка, когда составу билета подходят несколько раскладок (биология и таджикский: у второго пять клеток
 * под открытый ответ). Раскладки с одинаковыми клетками читаются за один проход по списку кодов, с разными —
 * по очереди, пока код бланка не сойдётся. Если не сошёлся ни один, возвращается первый результат.
 */
export function omrReadAny(img: GrayImage, layouts: OmrLayout[]): { res: ReturnType<typeof omrRead>; layout: OmrLayout } {
  const groups = new Map<string, { layout: OmrLayout; codes: number[] }>();
  for (const l of layouts) {
    const sig = JSON.stringify([l.kind, l.open]);
    const g = groups.get(sig);
    if (g) g.codes.push(l.code);
    else groups.set(sig, { layout: l, codes: [l.code] });
  }
  let first: { res: ReturnType<typeof omrRead>; layout: OmrLayout } | null = null;
  for (const g of groups.values()) {
    const res = omrRead(img, g.layout, { codes: g.codes });
    if (res.ok && res.codeOk) return { res, layout: g.layout };
    first ??= { res, layout: g.layout };
  }
  if (!first) throw new Error('omrReadAny: нет раскладок');
  return first;
}
