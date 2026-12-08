import { useEffect, useRef, useState } from 'react';
import { setWinSnapshot, tgApp } from './api';
import { isEditable } from './copyGuard';
import { createWindowGuard, guardApplies, loadWinMax, saveWinMax, winSnapshot, type WinSample, type WinStorage } from './windowGuard';

const storage = (): WinStorage | undefined => { try { return window.localStorage; } catch { return undefined; } };

/** Поворот экрана: 0, 90, 180, 270; null — телефон не сообщает */
const screenAngle = (): number | null => {
  const a = window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation;
  return typeof a === 'number' && Number.isFinite(a) ? ((Math.round(a) % 360) + 360) % 360 : null;
};

/** Область страницы: не меняется от увеличения пальцами (в отличие от innerWidth на iPhone) */
export const measureWindow = (): WinSample => ({
  w: document.documentElement.clientWidth, h: document.documentElement.clientHeight, angle: screenAngle(),
});

const CHECK_MS = 1000;

/**
 * Следит за размером окна Telegram, пока открыт зал ожидания или билет: помнит наибольший размер (на телефоне, по коду
 * билета), кладёт замер в запросы к серверу и возвращает true, когда окно стало меньше, чем было, — плавающее окно
 * или экран пополам. Правило действует только на телефоне (guardApplies). epoch — номер замера: вырос (преподаватель
 * вернул ученика в билет или сбросил замер) — замеры начинаются заново. onSettled — устоявшийся замер (для журнала).
 */
export function useWindowGuard(code: string, epoch: number, onSettled?: (s: WinSample) => void): boolean {
  const key = `${code}|${epoch}`;
  // «Уменьшено» помнит, к какому номеру замера относится: после сброса прежний ответ сразу перестаёт действовать
  const [state, setState] = useState({ key, small: false });
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  useEffect(() => {
    // Замер начинается заново (открылась страница или преподаватель сбросил замер): прежний снимок окна к нему не
    // относится и с запросами уходить не должен — иначе сброшенная отметка «окно уменьшено» вернулась бы на доску
    setWinSnapshot(null);
    const store = storage();
    const guard = createWindowGuard(loadWinMax(store, code, epoch));
    let saved = guard.max;
    const check = () => {
      // Открыта клавиатура — область страницы временно меньше: такой замер ничего не значит
      if (isEditable(document.activeElement)) return;
      const s = measureWindow();
      const scr = window.screen;
      const applies = guardApplies(tgApp()?.platform, scr?.width ?? 0, scr?.height ?? 0);
      if (!guard.sample(s, Date.now(), applies)) return;
      if (guard.max !== saved) { saved = guard.max; saveWinMax(store, code, epoch, saved); }
      const small = guard.small;
      setWinSnapshot(winSnapshot(s, { sw: scr?.width ?? 0, sh: scr?.height ?? 0, dpr: window.devicePixelRatio, fullscreen: tgApp()?.isFullscreen === true }, guard.max, small, epoch));
      setState((prev) => (prev.key === key && prev.small === small ? prev : { key, small }));
      onSettledRef.current?.(s);
    };
    check();
    // Событие изменения размера может не прийти (или прийти раньше, чем окно перестроится) — раз в секунду сверяемся сами
    const timer = window.setInterval(check, CHECK_MS);
    const orientation = window.screen?.orientation;
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    orientation?.addEventListener?.('change', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
      orientation?.removeEventListener?.('change', check);
    };
  }, [code, epoch, key]);

  return state.key === key && state.small;
}
