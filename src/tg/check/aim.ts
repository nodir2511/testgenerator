// Наведение камеры на бланк: что сказать учителю по пробе кадра и что обвести (чистая логика, проверяется тестами).
import type { ProbeMiss, ProbeOut } from '../../lib/omr/process';
import type { Corners } from './autosnap';

/** none — бланка в кадре нет; corner — не виден угол (text — готовая подсказка); far — бланк найден, но мелкий; found — можно снимать */
export type Aim = { kind: 'none' | 'far' | 'found' } | { kind: 'corner'; text: string };

export interface AimState {
  aim: Aim;
  /** Углы листа на кадре пробы — контур поверх видео; null — обводить нечего */
  quad: Corners | null;
  /** Последняя проба лист не нашла: контур показывается бледным, подсказка пока прежняя */
  stale: boolean;
}

export const AIM_START: AimState = { aim: { kind: 'none' }, quad: null, stale: false };

/**
 * Меньше стольких пикселей на миллиметр бланка на снимке — просим поднести ближе и сами не снимаем.
 * Порог «снят слишком далеко» у снимка — 4 (answers.qualityWarnings); запас 10 %, чтобы снимок у самой границы не получил это замечание.
 */
export const FAR_PX_MM = 4.4;

/** Из отказа распознавания («Не виден … угол бланка: метка вышла за пределы кадра…») — одна строка под рамкой */
function cornerText(miss: string): string | null {
  const m = /^Не виден (.+?) угол/.exec(miss);
  if (!m) return null;
  return `Не виден ${m[1]} угол — ${miss.includes('за пределы кадра') ? 'отодвиньте камеру' : 'метка чем-то закрыта'}`;
}

/**
 * Шаг после каждой пробы живого кадра. scale — во сколько раз снимок крупнее кадра пробы (проба читает уменьшенный кадр).
 * Лист только что был в кадре, а одна проба его не нашла, — подсказка не меняется: иначе она мигала бы на каждом смазанном кадре.
 */
export function aimStep(s: AimState, p: ProbeOut | ProbeMiss, scale: number): AimState {
  if ('corners' in p) {
    const far = p.res.quality.pxPerMm * scale < FAR_PX_MM;
    return { aim: { kind: far ? 'far' : 'found' }, quad: p.corners, stale: false };
  }
  if (s.quad && !s.stale) return { ...s, stale: true };
  const text = cornerText(p.miss);
  return { aim: text ? { kind: 'corner', text } : { kind: 'none' }, quad: null, stale: false };
}

/** Углы для автоснимка: только когда лист найден этой пробой и достаточно крупный */
export const snapCorners = (s: AimState): Corners | null => (s.aim.kind === 'found' && !s.stale ? s.quad : null);

/** Углы листа в порядке обхода по кругу: проба отдаёт их в порядке меток бланка, и контур через них вышел бы «бабочкой» */
export function ringOrder(quad: Corners): Corners {
  const cx = quad.reduce((s, p) => s + p[0], 0) / quad.length, cy = quad.reduce((s, p) => s + p[1], 0) / quad.length;
  return [...quad].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
}

/** auto — снимок сделается сам; manual — автоснимок выключен; taken — этот лист уже снят, автоснимок ждёт следующего */
export type SnapMode = 'auto' | 'manual' | 'taken';

export function aimText(a: Aim, mode: SnapMode): string {
  switch (a.kind) {
    case 'corner': return a.text;
    case 'far': return 'Поднесите ближе';
    case 'found': return mode === 'auto' ? 'Держите ровно' : mode === 'taken' ? 'Этот лист уже снят — положите следующий' : 'Лист в кадре — нажмите кнопку съёмки';
    default: return 'Наведите рамку на бланк';
  }
}
