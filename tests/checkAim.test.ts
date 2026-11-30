import { describe, expect, it } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';
import { probeGray, type ProbeMiss, type ProbeOut } from '../src/lib/omr/process';
import { AIM_START, FAR_PX_MM, aimStep, aimText, ringOrder, snapCorners } from '../src/tg/check/aim';
import type { Ok } from '../src/tg/check/logic';
import { render } from './omrRender';

const Q: Array<[number, number]> = [[10, 10], [300, 12], [298, 150], [8, 148]];
const found = (pxPerMm: number): ProbeOut => ({ corners: Q, layout: 'chem', res: { quality: { pxPerMm } } as Ok });
const miss = (text = ''): ProbeMiss => ({ miss: text });
const OUT = 'Не виден нижний правый угол бланка: метка вышла за пределы кадра. Отодвиньте камеру чуть назад.';
const HID = 'Не виден верхний левый угол бланка: метка перекрыта пальцем, бликом или тенью.';

describe('наведение: что говорит проба кадра', () => {
  it('проба отдаёт углы листа или причину, почему листа нет', () => {
    const L = OMR_LAYOUTS.chem;
    const { img } = render(L, 123, 0);
    expect('corners' in probeGray(img, ['chem', 'phys'])).toBe(true);
    expect(probeGray({ w: 400, h: 300, data: new Uint8Array(120000).fill(180) }, ['chem'])).toEqual({ miss: '' });
    // Стёрта нижняя правая метка — проба называет именно этот угол (текст тот же, что в отказе снимка)
    const data = Float32Array.from(img.data as ArrayLike<number>);
    const m = L.markers[3], cx = img.w / 2 + (m.x - L.strip.w / 2) * 6, cy = img.h / 2 + (m.y - L.strip.h / 2) * 6;
    for (let y = Math.round(cy - 25); y < cy + 25; y++) for (let x = Math.round(cx - 25); x < cx + 25; x++) data[y * img.w + x] = 230;
    const p = probeGray({ w: img.w, h: img.h, data }, ['chem', 'phys']) as ProbeMiss;
    expect(p.miss).toMatch(/Не виден (нижний правый|правый нижний) угол/);
    expect(aimStep(AIM_START, p, 1).aim).toMatchObject({ kind: 'corner' });
  });

  it('лист найден: контур по его углам, автоснимку есть что снимать', () => {
    const s = aimStep(AIM_START, found(6), 1);
    expect(s).toMatchObject({ aim: { kind: 'found' }, quad: Q, stale: false });
    expect(snapCorners(s)).toBe(Q);
    expect(aimText(s.aim, 'auto')).toBe('Держите ровно');
    expect(aimText(s.aim, 'manual')).toBe('Лист в кадре — нажмите кнопку съёмки');
    expect(aimText(s.aim, 'taken')).toBe('Этот лист уже снят — положите следующий'); // автоснимок ждёт, пока лист сменят
  });

  it('лист далеко: снимок вышел бы ненадёжным — просим поднести ближе и сами не снимаем', () => {
    // Проба читает уменьшенный кадр: на снимке лист крупнее в scale раз
    expect(aimStep(AIM_START, found(3.3), 1.4).aim.kind).toBe('found'); // 4,62 на снимке
    const far = aimStep(AIM_START, found(3.1), 1.4); // 4,34 на снимке
    expect(3.1 * 1.4).toBeLessThan(FAR_PX_MM);
    expect(far).toMatchObject({ aim: { kind: 'far' }, quad: Q });
    expect(snapCorners(far)).toBeNull();
    expect(aimText(far.aim, 'taken')).toBe('Поднесите ближе');
    expect(FAR_PX_MM).toBeGreaterThan(4); // с запасом над порогом «снят слишком далеко» из qualityWarnings
  });

  it('одна неудачная проба подсказку не меняет: контур бледнеет, на второй лист считается ушедшим', () => {
    const on = aimStep(AIM_START, found(6), 1);
    const one = aimStep(on, miss(OUT), 1);
    expect(one).toMatchObject({ aim: { kind: 'found' }, quad: Q, stale: true });
    expect(snapCorners(one)).toBeNull();
    const two = aimStep(one, miss(OUT), 1);
    expect(two).toMatchObject({ aim: { kind: 'corner' }, quad: null, stale: false });
    expect(aimStep(one, found(6), 1)).toMatchObject({ aim: { kind: 'found' }, stale: false }); // лист вернулся
    expect(aimStep(aimStep(on, miss(), 1), miss(), 1).aim).toEqual({ kind: 'none' });
  });

  it('контур обходит углы по кругу, в каком бы порядке их ни дала проба', () => {
    // Площадь по формуле шнурков: у «бабочки» (углы крест-накрест) она почти нулевая
    const area = (q: Array<[number, number]>) => Math.abs(q.reduce((sum, [x, y], i) => { const [nx, ny] = q[(i + 1) % q.length]; return sum + x * ny - nx * y; }, 0)) / 2;
    const cross: Array<[number, number]> = [[10, 10], [300, 12], [8, 148], [298, 150]]; // верхние, потом нижние
    expect(area(cross)).toBeLessThan(1000);
    expect(area(ringOrder(cross))).toBeGreaterThan(39000);
    expect(area(ringOrder(Q))).toBeGreaterThan(39000);
    expect(ringOrder(cross)).toHaveLength(4);
  });

  it('листа нет: подсказка называет угол, когда он известен', () => {
    expect(aimText(AIM_START.aim, 'auto')).toBe('Наведите рамку на бланк');
    expect(aimText(aimStep(AIM_START, miss(OUT), 1).aim, 'auto')).toBe('Не виден нижний правый угол — отодвиньте камеру');
    expect(aimText(aimStep(AIM_START, miss(HID), 1).aim, 'manual')).toBe('Не виден верхний левый угол — метка чем-то закрыта');
    expect(aimText(aimStep(AIM_START, miss('Что-то другое'), 1).aim, 'auto')).toBe('Наведите рамку на бланк');
    // Между промахами подсказка обновляется сразу
    expect(aimStep(aimStep(AIM_START, miss(OUT), 1), miss(), 1).aim).toEqual({ kind: 'none' });
  });
});
