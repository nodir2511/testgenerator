import React, { useEffect, useRef, useState } from 'react';
import { EXAM_POLL_MS } from '../../supabase/functions/_shared/exam';
import { apiOpen, getServerOffset, isBlockedError, type LobbyResponse, type OpenResponse } from './api';
import { lobbyMinutesText, lobbyView, lobbyWaitText } from './examLogic';
import { examTexts } from './i18n';
import { LobbyScreen } from './LobbyScreen';
import { useWindowGuard } from './useWindowGuard';

const FAST_POLL_MS = 500; // цифры дошли до нуля, а сервер ещё отвечает «отсчёт»

/** Зал ожидания: опрос сервера; после «Начать» — «Скоро начнём…», затем отсчёт 3-2-1 по серверному времени. Когда сервер отдал билет (или закрыл), передаёт ответ наверх. Что на экране — LobbyScreen: огромный номер варианта, предупреждение только при нарушении. */
export function ExamLobby({ code, initial, onLeave, onBlocked }: {
  code: string; initial: LobbyResponse; onLeave: (v: OpenResponse) => void;
  /** Билет начался, но сервер его не отдаёт (другое устройство, только с телефона): наверху покажут причину */
  onBlocked: (e: unknown) => void;
}) {
  const [view, setView] = useState<LobbyResponse>(initial);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(Date.now());
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;

  const viewRef = useRef(view);
  viewRef.current = view;
  const lv = lobbyView(view, getServerOffset() ?? 0, now);
  const t = examTexts(view.lang);
  const minutesText = lobbyMinutesText(view, view.lang); // длительность выбрана при «Начать» — показываем, пока ждём старта
  const fastRef = useRef(false);
  fastRef.current = lv.kind === 'run'; // отсчёт по нашим часам закончился — спрашиваем билет чаще
  // Размер окна Telegram запоминается уже здесь: билет сравнит своё окно с тем, что было в зале. Окно уменьшили
  // ещё до старта (плавающее окно, экран пополам) — предупреждаем сразу, а преподаватель видит отметку в списке.
  // Других предупреждений в зале нет: пока ученик ничего не нарушил, на экране только номер варианта
  const winSmall = useWindowGuard(code, 0);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      let delay = fastRef.current ? FAST_POLL_MS : EXAM_POLL_MS;
      // идёт отсчёт: спросим сервер ровно к моменту старта, а не через полный интервал
      const startsAt = (viewRef.current.attempt as { startsAt?: string } | undefined)?.startsAt;
      if (viewRef.current.state === 'countdown' && startsAt) {
        const left = Date.parse(startsAt) - (Date.now() + (getServerOffset() ?? 0));
        if (Number.isFinite(left)) delay = Math.min(delay, Math.max(0, left) + 100);
      }
      timer = setTimeout(poll, delay);
    };
    const poll = async () => {
      try {
        const v = await apiOpen(code);
        if (!alive) return;
        setOffline(false);
        if (v.state === 'waiting' || v.state === 'countdown') setView(v);
        else { onLeaveRef.current(v); return; }
      } catch (e) {
        if (!alive) return;
        if (isBlockedError(e)) { onBlockedRef.current(e); return; }
        setOffline(true); // экран не сбрасываем, пробуем снова
      }
      if (alive) next();
    };
    next();
    return () => { alive = false; clearTimeout(timer); };
  }, [code]);

  return (
    <LobbyScreen
      title={view.title || t.ticket}
      label={t.yourVariant}
      variant={String(view.attempt?.ticketNumber ?? '—')}
      wait={lobbyWaitText(lv, view.lang)}
      minutes={minutesText}
      warn={winSmall ? t.winSmallLobby : ''}
      offline={offline ? t.offline : ''}
      countdown={lv.kind === 'countdown' ? lv.digit : null}
    />
  );
}
