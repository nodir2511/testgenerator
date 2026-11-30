import { useEffect, useRef } from 'react';
import { coverMap, markPolygon, type LiveResult, type MarkTone } from './liveMarks';
import { ringOrder } from './aim';

/** Что показать поверх замершего кадра: отметки снимка */
export interface LiveView { result: LiveResult; toPhoto: number[]; w: number; h: number; stale: boolean }

// Цвета по белой бумаге, одинаковые в светлой и тёмной теме
const COLOR: Record<MarkTone, string> = { ok: '#16a34a', warn: '#f97316', bad: '#dc2626', read: '#2563eb' };
const PAD_MM = 0.5;
/** На столько шире рисуется пунктир верного варианта, если ученик отметил его вместе с другим: иначе он слился бы с красным кружком */
const WIDE_MM = 0.9;

function draw(cv: HTMLCanvasElement, v: LiveView | null) {
  const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!v) return;
  const map = coverMap(v.w, v.h, W, H);
  ctx.lineJoin = 'round';
  const labels: Array<{ text: string; p: Array<[number, number]> }> = [];
  for (const m of v.result.marks) {
    const p = markPolygon(m, v.toPhoto, map, PAD_MM + (m.wide ? WIDE_MM : 0));
    ctx.beginPath();
    p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    // Белая подложка отделяет цвет от чёрных линий бланка и от закрашенного кружка
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.stroke();
    // Не только цвет: сомнительное и верный ответ из ключа — пунктиром, неверное — перечёркнуто
    ctx.setLineDash(m.key ? [4, 4] : m.tone === 'warn' ? [6, 3] : []);
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR[m.tone];
    ctx.stroke();
    ctx.setLineDash([]);
    if (m.tone === 'bad') {
      const a = p[m.round ? 3 : 0], b = p[m.round ? 15 : 2];
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    if (m.label) labels.push({ text: m.label, p });
  }
  // Верное число открытого ответа — табличкой над клетками (под ними, если сверху нет места)
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { text, p } of labels) {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const bw = ctx.measureText(text).width + 12, bh = 20, cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const above = Math.min(...ys) - bh - 5;
    const y = above < 2 ? Math.max(...ys) + 5 : above;
    ctx.fillStyle = '#fff';
    ctx.fillRect(cx - bw / 2, y, bw, bh);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLOR.ok;
    ctx.strokeRect(cx - bw / 2, y, bw, bh);
    ctx.fillStyle = '#15803d';
    ctx.fillText(text, cx, y + bh / 2 + 0.5);
  }
}

export function LiveOverlay({ view }: { view: LiveView | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef(view);
  last.current = view;
  useEffect(() => { if (ref.current) draw(ref.current, view); }, [view]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => draw(cv, last.current));
    o.observe(cv);
    return () => o.disconnect();
  }, []);
  return <canvas ref={ref} className={`ck-live ${view?.stale ? 'stale' : ''}`} aria-hidden="true" />;
}

function drawOutline(cv: HTMLCanvasElement, o: { quad: Array<[number, number]>; w: number; h: number; far: boolean }) {
  const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const map = coverMap(o.w, o.h, W, H);
  ctx.beginPath();
  ringOrder(o.quad).forEach(([x, y], i) => { const a = x * map.k + map.dx, b = y * map.k + map.dy; if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); });
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.stroke();
  // Не только цвет: лист далеко — контур пунктиром
  ctx.setLineDash(o.far ? [10, 6] : []);
  ctx.lineWidth = 3;
  ctx.strokeStyle = o.far ? '#fbbf24' : '#34d399';
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Контур найденного листа поверх живого видео: quad — углы на кадре пробы размером w×h */
export function SheetOutline({ quad, w, h, far, stale }: { quad: Array<[number, number]>; w: number; h: number; far: boolean; stale: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef({ quad, w, h, far });
  last.current = { quad, w, h, far };
  useEffect(() => { if (ref.current) drawOutline(ref.current, { quad, w, h, far }); }, [quad, w, h, far]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => drawOutline(cv, last.current));
    o.observe(cv);
    return () => o.disconnect();
  }, []);
  return <canvas ref={ref} className={`ck-live ${stale ? 'stale' : ''}`} aria-hidden="true" />;
}

/** Легенда с числами: что значит каждый цвет и сколько таких ответов */
export function LiveLegend({ view, compare }: { view: LiveView | null; compare: boolean }) {
  const { counts, variant, problem } = view?.result ?? { counts: null, variant: null, problem: null };
  const checked = compare && !problem;
  const items: Array<[MarkTone, string]> = checked ? [['ok', 'верно'], ['warn', 'сомнения'], ['bad', 'неверно']] : [['read', 'прочитано'], ['warn', 'сомнения']];
  if (checked && counts?.read) items.push(['read', 'нет в ключе']);
  return (
    <div className="ck-live-legend">
      {problem ? <b className="problem">{problem}</b> : variant !== null && <b>Вариант {variant}</b>}
      {items.map(([t, text]) => <span key={t}><i style={{ background: COLOR[t] }} />{text}{counts ? ` ${counts[t]}` : ''}</span>)}
      {view?.result.marks.some((m) => m.key) && <span><i className="key" />верный ответ</span>}
    </div>
  );
}
