import { describe, expect, it, vi } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';
import { omrRead } from '../src/lib/omr/recognize';

import { render } from './omrRender';

const ids = Object.keys(OMR_LAYOUTS);

// Долгие тесты: распознавание целых снимков. Часть вынесена в omrStack.test.ts — vitest выполняет файлы параллельно
vi.setConfig({ testTimeout: 60000 });

describe('распознавание бланка по снимку', () => {
  it('в раскладках шесть бланков с ожидаемым числом заданий', () => {
    const size = (id: string) => [OMR_LAYOUTS[id].tests.length, OMR_LAYOUTS[id].matching.length, OMR_LAYOUTS[id].open.length].join('/');
    expect(ids.map((id) => `${id}:${size(id)}`).sort()).toEqual(['bio:20/4/2', 'bioday:20/4/2', 'chem:18/2/7', 'chemphys:8/2/2', 'phys:18/2/7', 'taj:20/4/2']);
  });

  for (const id of ids) {
    for (const [name, deg] of [['с наклоном 7°', 7], ['перевёрнутый на 180° и наклонённый', 180 - 6]] as const) {
      it(`${id}: все отметки считываются, снимок ${name}`, () => {
        const layout = OMR_LAYOUTS[id];
        const { img, truth } = render(layout, id.length * 31 + deg, deg);
        const res = omrRead(img, layout);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.codeOk).toBe(true);
        expect(res.variant.answer).toBe(truth.variant);
        expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
        expect(res.matching.map((m) => m.rows.map((r) => r.answer))).toEqual(truth.matching);
        expect(res.open.map((o) => o.boxes.filter((b) => b.hasDigit).length)).toEqual(truth.open);
      });
    }
  }

  // Реальные снимки (бланк химии/физики, рука держит полоску): бумага изогнута, печатные кружки и рамки клеток
  // лежат не там, где в раскладке, на 0,5–1 мм. Раньше такие бланки отбраковывались как «не тот бланк».
  for (const id of ids) {
    for (const bend of [0.6, 1.0]) {
      it(`${id}: изгиб листа до ${bend} мм — бланк принимается, отметки и клетки открытых читаются`, () => {
        const layout = OMR_LAYOUTS[id];
        const { img, truth } = render(layout, id.length * 17 + 3, 180 - 4, { bend });
        const res = omrRead(img, layout);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.codeOk).toBe(true);
        expect(res.variant.answer).toBe(truth.variant);
        expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
        expect(res.matching.map((m) => m.rows.map((r) => r.answer))).toEqual(truth.matching);
        // пустая клетка с изогнутой рамкой не считается цифрой
        expect(res.open.map((o) => o.boxes.filter((b) => b.hasDigit).length)).toEqual(truth.open);
      });
    }
  }

  // Реальные снимки таджикского (№29, 32, 36, 38 пачки batch-5): правый столбец тестов уехал на 1,2–2,1 мм, подстройка
  // ряда до него не дотягивалась, кольцо попадало в кружок — и чистый бланк получал «много неясных отметок».
  for (const id of ['taj', 'chem']) {
    it(`${id}: приподнятый край листа (сдвиг столбца 2 мм) — ответы без ложных сомнений`, () => {
      const layout = OMR_LAYOUTS[id];
      const { img, truth } = render(layout, 41, 180 - 4, { curl: 2 });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.variant.answer).toBe(truth.variant);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
      expect(res.matching.map((m) => m.rows.map((r) => r.answer))).toEqual(truth.matching);
      expect(res.tests.filter((t) => t.unsure).map((t) => t.q)).toEqual([]);
      expect(res.matching.flatMap((m) => m.rows.filter((r) => r.unsure).map((r) => `${m.q}${r.row}`))).toEqual([]);
      expect(qualityWarnings(res)).toEqual([]);
    });
  }

  it('изгиб листа не делает чужую раскладку «своей»: код и кружки другого бланка не сходятся', () => {
    const { img } = render(OMR_LAYOUTS.chemphys, 9, 180 - 4, { bend: 1.0 });
    for (const id of ids.filter((x) => x !== 'chemphys')) {
      const res = omrRead(img, OMR_LAYOUTS[id]);
      expect(res.ok && res.codeOk).toBe(false);
    }
  });

  it('химия и физика отличаются кодом бланка: свой код проходит, чужой — нет', () => {
    const { img } = render(OMR_LAYOUTS.chem, 5, 4);
    const own = omrRead(img, OMR_LAYOUTS.chem);
    const other = omrRead(img, OMR_LAYOUTS.phys);
    const both = omrRead(img, OMR_LAYOUTS.phys, { codes: [OMR_LAYOUTS.chem.code, OMR_LAYOUTS.phys.code] });
    expect(own.ok && own.codeOk).toBe(true);
    expect(other.ok && other.codeOk).toBe(false);
    expect(both.ok && both.codeOk).toBe(true);
  });

  it('бланк на тёмном столе вплотную к краю: метки светлее обычного, но находятся', () => {
    const layout = OMR_LAYOUTS.bio;
    const { img, truth } = render(layout, 77, 3);
    // Лист лежит на тёмной клавиатуре, а чёрные метки на снимке выходят серыми (экспозиция)
    const pad = 40, W = img.w + 2 * pad, H = img.h + 2 * pad;
    const data = new Uint8Array(W * H).fill(45);
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const v = img.data[y * img.w + x];
      data[(y + pad) * W + x + pad] = v < 60 ? Math.round(v * 0.4 + 100) : v;
    }
    const res = omrRead({ w: W, h: H, data }, layout);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.codeOk).toBe(true);
    expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
  });

  // Реальные снимки: метки отпечатаны серым, полоска лежит на тёмном столе, край листа в 1–2 мм от метки. Тёмный стол
  // в окне усреднения опускал среднее, и при пороге 0,8 метки не находились — бланк отклонялся, хотя виден целиком.
  for (const deg of [0, 3, 180 - 4]) {
    it(`серые метки, лист на тёмном столе вплотную к краю — бланк находится (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.chemphys;
      const { img, truth } = render(layout, 77, deg);
      const pad = 10, W = img.w + 2 * pad, H = img.h + 2 * pad;
      const data = new Uint8Array(W * H).fill(30);
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
        const v = img.data[y * img.w + x];
        data[(y + pad) * W + x + pad] = v < 60 ? Math.round(140 + v * 0.3) : v;
      }
      const res = omrRead({ w: W, h: H, data }, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    });
  }

  // Реальный бланк: ответы отмечены бледной редкой штриховкой карандашом — кружок закрашен на 0,2–0,4, остальные пусты.
  // Порог 0,4 не проходил ни один, и весь бланк читался пустым. Одна бледная отметка в пустом ряду — ответ с сомнением.
  for (const deg of [0, 3, 180 - 4]) {
    it(`бледная штриховка карандашом читается как ответ с сомнением (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.chemphys;
      const { img, truth } = render(layout, 81, deg, { hatch: 130 });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.variant.answer).toBe(truth.variant);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
      expect(res.matching.map((m) => m.rows.map((r) => (r.answer === null ? null : Number(r.answer))))).toEqual(truth.matching);
      // Пустые ряды остаются пустыми, а бледные ответы помечены сомнением — проверяющий их видит
      for (const t of res.tests) if (t.answer !== null && Math.max(...t.fills) < 0.4) expect(t.unsure).toBe(true);
    });
  }

  // Реальный бланк (пачка batch-20, №36): контуры кружков пропечатаны неровно, левая дуга почти цвета бумаги. При строгом
  // пороге кольца рвутся, настоящая четвёрка меток набирала 0,75 при пороге 0,75, и чёткий снимок отвергался как
  // «не тот бланк». Кольца перепроверяются по мягкой бинаризации — бланк принимается, ответы читаются
  for (const deg of [0, 3, 180 - 4]) {
    it(`бледный контур кружков не мешает принять бланк (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.chem;
      const { img, truth } = render(layout, 81, deg, { faintRing: 180 });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.variant.answer).toBe(truth.variant);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
      expect(res.matching.map((m) => m.rows.map((r) => (r.answer === null ? null : Number(r.answer))))).toEqual(truth.matching);
      // Чужая раскладка на том же снимке по-прежнему не принимается
      for (const id of ids.filter((x) => x !== 'chem' && x !== 'phys')) {
        const other = omrRead(img, OMR_LAYOUTS[id]);
        expect(other.ok && other.codeOk).toBe(false);
      }
    });
  }

  // Реальные бланки химии (пачка batch-20, №5–7): правый край листа прогнулся, и строка клеток открытого ответа уехала
  // на 3–4,6 мм — дальше подстройки рамки (1,5 мм). Перегородки клеток попадали в окна чтения, пустые клетки читались
  // как «1» (5 → «7111»), а цифра в первой клетке терялась. Рамка строки ищется дальше, если рядом не нашлась
  for (const deg of [0, 3, 180 - 4]) {
    it(`клетки открытого ответа на прогнувшемся листе читаются (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.chem;
      const { img, truth } = render(layout, 10, deg, { sag: 3 });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.open.map((o) => o.boxes.filter((b) => b.hasDigit).length)).toEqual(truth.open);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
    });
  }

  // Реальный бланк таджикского: кружки закрашены ровно и серо (темнее бумаги всего на 15–35 %). Двоичный порог видел из
  // них малую часть, и больше половины ответов читались пустыми. Пустые кружки по яркости 0,92–1,0 от бумаги, отмеченные
  // 0,64–0,85: в ряду без отметки по порогу ответом с сомнением берётся кружок, заметно темнее остальных.
  for (const deg of [0, 3, 180 - 4]) {
    it(`ровная серая заливка читается как ответ с сомнением (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.taj;
      const { img, truth } = render(layout, 81, deg, { shade: 200 });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.variant.answer).toBe(truth.variant);
      expect(res.tests.map((t) => t.answer)).toEqual(truth.tests);
      expect(res.matching.map((m) => m.rows.map((r) => (r.answer === null ? null : Number(r.answer))))).toEqual(truth.matching);
      for (const t of res.tests) if (t.answer !== null && Math.max(...t.fills) < 0.4) expect(t.unsure).toBe(true);
    });
  }

  // Реальный бланк таджикского: «1» написана тонко и вплотную к левой линии клетки. Очистка рамки принимала такой
  // штрих за остаток линии (высокий, в краевой полосе окна) и стирала — клетка выглядела пустой.
  for (const deg of [0, 3, 180 - 4]) {
    it(`тонкая единица у левого края клетки — цифра, а не остаток рамки (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.taj;
      const empty = render(layout, 5, deg).truth.open[0]; // первая пустая клетка первого открытого вопроса
      const b = layout.open[0].boxes[empty];
      const { img, truth } = render(layout, 5, deg, { draw: (stroke) => stroke(b.x + 1.7, b.y + 1.5, b.x + 1.05, b.y + 5.7, 0.45) });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.open[0].boxes.map((x) => x.hasDigit)).toEqual(layout.open[0].boxes.map((_, i) => i <= empty));
      expect(res.open[1].boxes.filter((x) => x.hasDigit).length).toBe(truth.open[1]);
    });
  }

  // Реальный бланк химии: ответ «11,2» — запятая внизу клетки рядом с цифрой. Клетки читаются по одной, и запятая
  // пропадала: засчитывалось «112». Мелкий тёмный знак отдельно от цифр отмечает клетку, ответ решает учитель.
  for (const deg of [0, 3, 180 - 4]) {
    it(`запятая в клетке открытого ответа отмечается (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.taj;
      const seed = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14].find((s) => render(layout, s, deg).truth.open[0] === 1)!;
      const b = layout.open[0].boxes[1]; // «1,2»: запятая в начале второй клетки
      const { img, truth } = render(layout, seed, deg, { draw: (stroke) => stroke(b.x + 1.9, b.y + b.h - 1.8, b.x + 1.6, b.y + b.h - 0.8, 0.55) });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.open[0].boxes.map((x) => !!x.extra)).toEqual(layout.open[0].boxes.map((_, i) => i === 1));
      expect(res.open[0].boxes.filter((x) => x.hasDigit).length).toBe(truth.open[0]);
      expect(res.open.slice(1).some((o) => o.boxes.some((x) => x.extra))).toBe(false);
    });
  }

  it('рукописные цифры без лишних знаков не отмечаются', () => {
    for (const layout of [OMR_LAYOUTS.taj, OMR_LAYOUTS.chemphys]) for (const seed of [1, 2, 3, 4]) {
      const res = omrRead(render(layout, seed, 2, { glyphs: true }).img, layout);
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.open.flatMap((o) => o.boxes).filter((x) => x.extra).length).toBe(0);
    }
  });

  // Реальный бланк: цифра написана бледным карандашом (темнее бумаги всего на четверть). Строгая бинаризация её не видела,
  // и клетка считалась пустой. Пустая клетка перечитывается с мягким порогом.
  for (const deg of [0, 3, 180 - 4]) {
    it(`цифра бледным карандашом в клетке находится (снимок под ${deg}°)`, () => {
      const layout = OMR_LAYOUTS.taj;
      const empty = render(layout, 5, deg).truth.open[0];
      const b = layout.open[0].boxes[empty];
      const four = [[0.7, 1], [0.7, 0], [0, 0.7], [1, 0.7]].map(([x, y]) => [b.x + 1.3 + x * 2.9, b.y + 1.4 + y * 4.2]);
      const { img, truth } = render(layout, 5, deg, { draw: (stroke) => { for (let k = 0; k + 1 < four.length; k++) stroke(four[k][0], four[k][1], four[k + 1][0], four[k + 1][1], 0.45, 175); } });
      const res = omrRead(img, layout);
      expect(res.ok && res.codeOk).toBe(true);
      if (!res.ok) return;
      expect(res.open[0].boxes.map((x) => x.hasDigit)).toEqual(layout.open[0].boxes.map((_, i) => i <= empty));
      expect(res.open[1].boxes.filter((x) => x.hasDigit).length).toBe(truth.open[1]);
    });
  }
});


import { qualityWarnings, answersFromResult } from '../src/lib/omr/answers';
import { scoreAnswers } from '../supabase/functions/_shared/omrScore';

describe('качество снимка и несколько отметок', () => {
  it('нормальный снимок без предупреждений, качество измеряется', () => {
    const layout = OMR_LAYOUTS.chem;
    const { img } = render(layout, 77, 5);
    const res = omrRead(img, layout);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.quality.pxPerMm).toBeGreaterThan(5);
    expect(res.quality.skew).toBeLessThan(1.1);
    expect(qualityWarnings(res)).toEqual([]);
  });

  it('далёкий снимок и перекос дают предупреждения', () => {
    const layout = OMR_LAYOUTS.chem;
    const { img } = render(layout, 78, 3);
    const res = omrRead(img, layout);
    if (!res.ok) throw new Error('не прочитано');
    expect(qualityWarnings({ ...res, quality: { pxPerMm: 3, skew: 1.4, ring: 1 } }).length).toBe(2);
  });

  it('много неуверенных отметок — предупреждение про блики', () => {
    const layout = OMR_LAYOUTS.chem;
    const { img } = render(layout, 79, 2);
    const res = omrRead(img, layout);
    if (!res.ok) throw new Error('не прочитано');
    const bad = { ...res, tests: res.tests.map((t, i) => (i < 4 ? { ...t, answer: 'multi' as const, unsure: true } : t)) };
    expect(qualityWarnings(bad).some((w) => w.includes('блики'))).toBe(true);
  });

  it('несколько отметок засчитываются как неверный ответ', () => {
    const layout = OMR_LAYOUTS.bio;
    const { img } = render(layout, 80, 2);
    const res = omrRead(img, layout);
    if (!res.ok) throw new Error('не прочитано');
    const key = { tests: res.tests.map(() => 'A'), matching: res.matching.map((m) => m.rows.map(() => '1')), open: res.open.map(() => null) };
    const a = answersFromResult({ ...res, tests: res.tests.map((t) => ({ ...t, answer: 'multi' as const, unsure: true })) });
    expect(a.tests.every((x) => x === null)).toBe(true);
    expect(scoreAnswers(key, a).tests.every((x) => x === false)).toBe(true);
  });
  it('на прочитанном снимке кружки бланка совпадают с раскладкой', () => {
    for (const id of ids) {
      const { img } = render(OMR_LAYOUTS[id], 91, 3);
      const res = omrRead(img, OMR_LAYOUTS[id]);
      if (!res.ok) throw new Error('не прочитано');
      expect(res.quality.ring).toBeGreaterThan(0.8);
    }
  });
});
