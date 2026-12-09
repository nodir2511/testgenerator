import { describe, expect, it, vi } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';
import { omrRead, omrReadAny } from '../src/lib/omr/recognize';
import type { GrayImage } from '../src/lib/omr/types';

import { render } from './omrRender';

// Продолжение omr.test.ts в отдельном файле: vitest выполняет файлы параллельно, так весь прогон короче
vi.setConfig({ testTimeout: 60000 });

describe('распознавание бланка по снимку: стопка листов и закрытые углы', () => {
  // Реальные снимки: бланк лежит на стопке, в кадр попали соседние бланки. Их метки и квадратики кода ближе к углу
  // кадра, чем метка своего бланка, и вытесняли её из кандидатов — бланк отклонялся, хотя все четыре метки видны.
  it('соседние бланки в углу кадра: чужие метки дальше к углу, свой бланк всё равно читается', () => {
    const layout = OMR_LAYOUTS.taj;
    const { img, truth } = render(layout, 5, 2);
    const d = img.data as Float32Array;
    const paint = (x0: number, y0: number, x1: number, y1: number, v: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[y * img.w + x] = v; };
    // лист соседнего бланка в правом верхнем углу кадра и восемь чёрных квадратов на нём
    paint(img.w - 290, 10, img.w, 165, 235);
    for (const [cx, cy] of [[250, 45], [200, 45], [150, 45], [100, 45], [50, 45], [150, 115], [100, 115], [50, 115]]) paint(img.w - cx - 12, cy - 12, img.w - cx + 12, cy + 12, 15);
    const res = omrRead(img, layout);
    expect(res.ok && res.codeOk).toBe(true);
    if (!res.ok) return;
    expect(res.variant.answer).toBe(truth.variant);
    expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    expect(res.matching.map((m) => m.rows.map((r) => r.answer))).toEqual(truth.matching);
  });

  // Бланк лежит на стопке таких же: из-под него выглядывают метки нижних листов, рядом с каждой своей. Четвёрок с
  // подходящей формой получается много, своя — самая маленькая из них и раньше не попадала в число проверяемых.
  it('метки нижних листов стопки рядом со своими: читается верхний бланк', () => {
    const layout = OMR_LAYOUTS.taj;
    const { img, truth } = render(layout, 5, 0);
    const d = img.data as Float32Array;
    const paint = (x0: number, y0: number, x1: number, y1: number, v: number) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) d[y * img.w + x] = v; };
    // снимок без поворота: мм бланка → пиксели кадра (6 пикс/мм, поля 80 и 180); метка нижнего листа — на 12 мм наружу
    const m = layout.markers;
    const k = (m[1].x - m[0].x) / (m[2].y - m[0].y);
    m.forEach((c, i) => {
      const px = 80 + 6 * (c.x + (i % 2 ? 12 : -12)), py = 180 + 6 * (c.y + (i < 2 ? -12 : 12) / k);
      paint(px - 22, py - 22, px + 22, py + 22, 235);
      paint(px - 12, py - 12, px + 12, py + 12, 15);
    });
    const res = omrRead(img, layout);
    expect(res.ok && res.codeOk).toBe(true);
    if (!res.ok) return;
    expect(res.variant.answer).toBe(truth.variant);
    expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    expect(res.matching.map((m2) => m2.rows.map((r) => r.answer))).toEqual(truth.matching);
  });

  // Метка нижнего листа совсем рядом со своей (5 мм): четвёрка с ней тоже проходит проверку кода и кружков (кружки идут
  // с постоянным шагом и частично совпадают со сдвигом), а ответы читаются не там. Берётся четвёрка, где совпали все кружки.
  it('метка нижнего листа в 5 мм от своей: ответы читаются по своим меткам', () => {
    const layout = OMR_LAYOUTS.taj;
    const m = layout.markers;
    const k = (m[1].x - m[0].x) / (m[2].y - m[0].y);
    const decoys = m.map((c, i) => ({ x: c.x + (i % 2 ? 5 : -5), y: c.y + (i < 2 ? -5 : 5) / k }));
    const { img, truth } = render(layout, 5, 2, { draw: (stroke) => { for (const c of decoys) stroke(c.x - 0.01, c.y, c.x + 0.01, c.y, 4.2, 15); } });
    const res = omrRead(img, layout);
    expect(res.ok && res.codeOk).toBe(true);
    if (!res.ok) return;
    expect(res.variant.answer).toBe(truth.variant);
    expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    expect(res.matching.map((m2) => m2.rows.map((r) => r.answer))).toEqual(truth.matching);
  });

  // Своя метка закрыта, а рядом видна метка нижнего листа стопки: такая четвёрка проходила и код, и медиану кружков,
  // и ответы молча читались со сдвигом (проверено на фото №10 и №12 с закрашенной меткой).
  for (const [corner, dx, dy] of [[0, 12, 0], [0, -9, -7], [0, 10, 8], [1, -10, 0], [1, 8, -5], [1, -8, 6]] as const) {
    it(`своя метка ${corner} закрыта, рядом метка нижнего листа (${dx}; ${dy} мм): отказ или верные ответы`, () => {
      const base = OMR_LAYOUTS.taj;
      const markers = base.markers.map((m, i) => (i === corner ? { ...m, x: m.x + dx, y: m.y + dy } : m));
      const { img, truth } = render({ ...base, markers }, 5, 2);
      const res = omrRead(img, base);
      if (!res.ok || !res.codeOk) return;
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
      expect(res.matching.map((m2) => m2.rows.map((r) => r.answer))).toEqual(truth.matching);
    });
  }

  it('бланк таджикского — пять клеток под открытый ответ, раскладка выбирается по коду бланка', () => {
    expect(OMR_LAYOUTS.taj.open.map((o) => o.boxes.length)).toEqual([5, 5]);
    expect(OMR_LAYOUTS.bio.open.map((o) => o.boxes.length)).toEqual([4, 4]);
    // клетки не доходят до правой угловой метки и не налезают на рамку соответствия
    for (const o of OMR_LAYOUTS.taj.open) {
      expect(o.boxes[0].x).toBeGreaterThan(165);
      expect(o.boxes[4].x + o.boxes[4].w).toBeLessThan(199);
    }
    // «Биология ежедневный» (bioday) — третий вид бланка того же состава, со своими метками и кодом
    const pair = [OMR_LAYOUTS.bio, OMR_LAYOUTS.taj, OMR_LAYOUTS.bioday];
    for (const id of ['taj', 'bio', 'bioday'] as const) {
      const { img, truth } = render(OMR_LAYOUTS[id], 5, 2);
      const { res, layout } = omrReadAny(img, pair);
      expect(layout.id, id).toBe(id);
      expect(res.ok && res.codeOk, id).toBe(true);
      if (!res.ok) continue;
      expect(res.open.map((o) => o.boxes.length)).toEqual(id === 'taj' ? [5, 5] : [4, 4]);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    }
  });

  it('пустой стол без меток — отказ, а не случайные ответы', () => {
    const img: GrayImage = { w: 800, h: 500, data: new Uint8Array(800 * 500).fill(180) };
    expect(omrRead(img, OMR_LAYOUTS.chem)).toEqual({ ok: false, reason: 'markers' });
  });

  it('метки есть, но не от этого бланка: код не сходится', () => {
    const { img } = render(OMR_LAYOUTS.chemphys, 9, 0);
    const res = omrRead(img, OMR_LAYOUTS.chemphys, { codes: [6] });
    expect(res.ok && res.codeOk).toBe(false);
  });

  it('при закрытии одного угла даёт подсказку, какой именно угол не виден', () => {
    const layout = OMR_LAYOUTS.chem;
    const { img } = render(layout, 123, 0);
    const data = Float32Array.from(img.data as ArrayLike<number>);
    // Стираем нижний правый маркер (BR, индекс 3)
    const m = layout.markers[3];
    const dx = (m.x - layout.strip.w / 2) * 6, dy = (m.y - layout.strip.h / 2) * 6;
    const cx = img.w / 2 + dx, cy = img.h / 2 + dy;
    for (let y = Math.round(cy - 25); y < cy + 25; y++) {
      for (let x = Math.round(cx - 25); x < cx + 25; x++) {
        data[y * img.w + x] = 230;
      }
    }
    const res = omrRead({ w: img.w, h: img.h, data }, layout);
    const failed = !res.ok || !res.codeOk;
    expect(failed).toBe(true);
    expect(res.missingHint).toBeDefined();
    expect(res.missingHint).toMatch(/нижний правый|правый нижний/i);
  });

  // Реальные отказы (№30: верхний левый угол подогнут; №34: левые метки за кадром): подсказка называла нижний левый и
  // нижний правый угол, потому что бралась первая попавшаяся тройка квадратов, в том числе из закрашенных кружков.
  const names = ['верхний левый', 'верхний правый', 'нижний левый', 'нижний правый'];
  const erased = (idx: number[]) => {
    const layout = OMR_LAYOUTS.taj;
    const { img } = render(layout, 41, 0);
    const data = Float32Array.from(img.data as ArrayLike<number>);
    for (const n of idx) {
      const m = layout.markers[n];
      const cx = img.w / 2 + (m.x - layout.strip.w / 2) * 6, cy = img.h / 2 + (m.y - layout.strip.h / 2) * 6;
      for (let y = Math.round(cy - 16); y < cy + 16; y++) for (let x = Math.round(cx - 16); x < cx + 16; x++) data[y * img.w + x] = 230;
    }
    return omrRead({ w: img.w, h: img.h, data }, layout);
  };
  for (let n = 0; n < 4; n++) {
    it(`taj: закрыт ${names[n]} угол — назван именно он`, () => {
      const res = erased([n]);
      expect(res.ok && res.codeOk).toBe(false);
      expect(res.missingHint).toContain(`Не виден ${names[n]} угол`);
    });
  }
  it('taj: нет обеих левых меток — угол не называется наугад', () => {
    const res = erased([0, 2]);
    expect(res.ok && res.codeOk).toBe(false);
    expect(res.missingHint ?? '').not.toMatch(/прав/);
  });
});
