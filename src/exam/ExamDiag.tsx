import React, { useCallback, useEffect, useRef, useState } from 'react';
import { loadTelegramScript } from '../tg/telegramScript';
import { tgApp, type TgWebApp } from './api';
import './exam.css';

// Проверочная страница /tg/diag: что страница билета может узнать о разделённом экране и окнах поверх.
// Показывает размеры окна и экрана, их соотношение и журнал событий (фокус, видимость, размер, события Telegram).
// На сервер ничего не отправляет: отчёт копирует и пересылает сам человек. К билетам и ученикам отношения не имеет.

type TgDiag = TgWebApp & {
  platform?: string; version?: string; isActive?: boolean; isExpanded?: boolean;
  viewportHeight?: number; viewportStableHeight?: number;
};

interface WakeSentinel { release(): Promise<void>; addEventListener(type: 'release', cb: () => void): void }
interface WakeLockApi { request(type: 'screen'): Promise<WakeSentinel> }

interface Sizes { w: number; h: number; sw: number; sh: number; aw: number; ah: number; ow: number; oh: number; vw: number; vh: number; dpr: number }

const readSizes = (): Sizes => ({
  w: window.innerWidth, h: window.innerHeight,
  sw: window.screen.width, sh: window.screen.height,
  aw: window.screen.availWidth, ah: window.screen.availHeight,
  ow: window.outerWidth, oh: window.outerHeight,
  vw: Math.round(window.visualViewport?.width ?? 0), vh: Math.round(window.visualViewport?.height ?? 0),
  dpr: Math.round(window.devicePixelRatio * 100) / 100,
});

const pct = (a: number, b: number): number => (b > 0 ? Math.round((a / b) * 100) : 0);

/** Доля экрана, занятая окном: по ширине, по высоте и по площади (площадь не зависит от поворота телефона) */
export const screenShare = (s: Pick<Sizes, 'w' | 'h' | 'sw' | 'sh'>) => ({
  width: pct(s.w, s.sw), height: pct(s.h, s.sh), area: pct(s.w * s.h, s.sw * s.sh),
});

const sizeLine = (s: Sizes): string => {
  const r = screenShare(s);
  return `окно ${s.w}×${s.h}, экран ${s.sw}×${s.sh} → ширина ${r.width}%, высота ${r.height}%, площадь ${r.area}% `
    + `(avail ${s.aw}×${s.ah}, outer ${s.ow}×${s.oh}, visual ${s.vw}×${s.vh}, dpr ${s.dpr})`;
};

const focusLine = (): string => {
  const el = document.activeElement;
  return `фокус ${document.hasFocus() ? 'есть' : 'НЕТ'}, страница ${document.visibilityState === 'visible' ? 'видна' : 'СКРЫТА'}, курсор в ${el ? el.tagName.toLowerCase() : '—'}`;
};

const tgLine = (): string => {
  const tg = tgApp() as TgDiag | undefined;
  if (!tg || !tg.platform || tg.platform === 'unknown') return 'Telegram: страница открыта не как мини-приложение';
  return `Telegram ${tg.platform} ${tg.version ?? '?'}: активен ${tg.isActive ?? '?'}, полный экран ${tg.isFullscreen ?? '?'}, развёрнут ${tg.isExpanded ?? '?'}, `
    + `viewport ${Math.round(tg.viewportHeight ?? 0)} / stable ${Math.round(tg.viewportStableHeight ?? 0)}`;
};

const MARKS = ['Весь экран', 'Экран пополам', 'Нажал на второе окно и вернулся', 'Окно поверх билета', 'Помощник ИИ поверх', 'Клавиатура открыта'];
const TG_EVENTS = ['activated', 'deactivated', 'viewportChanged', 'fullscreenChanged', 'fullscreenFailed', 'safeAreaChanged'];
const TICK_MS = 250;
const LOG_MAX = 400;

export default function ExamDiag() {
  const [sizes, setSizes] = useState<Sizes>(readSizes);
  const [focus, setFocus] = useState(focusLine);
  const [tgInfo, setTgInfo] = useState(tgLine);
  const [log, setLog] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  const t0 = useRef(Date.now());
  const reportRef = useRef<HTMLTextAreaElement>(null);

  const add = useCallback((text: string) => {
    const sec = ((Date.now() - t0.current) / 1000).toFixed(1).padStart(6, ' ');
    setLog((l) => [...l.slice(-(LOG_MAX - 1)), `${sec} с  ${text}`]);
  }, []);

  useEffect(() => {
    document.body.classList.add('exam-body');
    return () => document.body.classList.remove('exam-body');
  }, []);

  useEffect(() => {
    const refresh = () => { setSizes(readSizes()); setFocus(focusLine()); setTgInfo(tgLine()); };
    const ev = (name: string, withSize = false) => () => { add(withSize ? `${name}: ${sizeLine(readSizes())}` : `${name} (${focusLine()})`); refresh(); };

    add(`начало: ${sizeLine(readSizes())}`);
    add(focusLine());

    const onBlur = ev('окно: blur'), onFocus = ev('окно: focus');
    const onVisibility = ev('visibilitychange'), onPageHide = ev('pagehide'), onPageShow = ev('pageshow');
    const onResize = ev('resize', true), onVisualResize = ev('visualViewport resize', true);
    const onOrientation = ev('поворот', true);
    const onPointer = ev('нажатие на страницу');
    const onFocusIn = ev('focusin'), onFocusOut = ev('focusout');
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onVisualResize);
    window.addEventListener('orientationchange', onOrientation);
    window.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    // События могут не прийти, а состояние поменяться: раз в четверть секунды сверяем фокус и видимость.
    // Большой разрыв между тиками — страницу «заморозили» (свернули приложение)
    let hadFocus = document.hasFocus(), wasVisible = document.visibilityState, last = Date.now();
    const tick = window.setInterval(() => {
      const now = Date.now();
      if (now - last > TICK_MS * 6) add(`таймер стоял ${now - last} мс`);
      last = now;
      const f = document.hasFocus(), v = document.visibilityState;
      if (f !== hadFocus) { add(`hasFocus: ${hadFocus} → ${f} (без события)`); hadFocus = f; refresh(); }
      if (v !== wasVisible) { add(`visibilityState: ${wasVisible} → ${v} (без события)`); wasVisible = v; refresh(); }
    }, TICK_MS);

    // События Telegram есть только в мини-приложении
    let tg: TgDiag | undefined;
    const tgHandlers = TG_EVENTS.map((name) => [name, () => { add(`Telegram: ${name} — ${tgLine()}`); refresh(); }] as const);
    let alive = true;
    void loadTelegramScript().then(() => {
      if (!alive) return;
      tg = tgApp() as TgDiag | undefined;
      try { tg?.ready(); tg?.expand(); } catch { /* вне Telegram */ }
      for (const [name, cb] of tgHandlers) tg?.onEvent?.(name, cb);
      add(tgLine());
      refresh();
    });

    // Удержание экрана (чтобы он не гас во время билета): есть ли оно в этом приложении и выдаёт ли его телефон.
    // Вторая попытка — после первого нажатия: некоторые приложения выдают удержание только в ответ на действие человека
    const wl = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    let sentinel: WakeSentinel | undefined;
    const tryWake = (when: string) => {
      if (!wl || sentinel) return;
      wl.request('screen').then((s) => {
        if (!alive || sentinel) { void s.release().catch(() => undefined); return; }
        sentinel = s;
        add(`удержание экрана (${when}): ПОЛУЧЕНО — экран не должен гаснуть, пока страница открыта`);
        s.addEventListener('release', () => { sentinel = undefined; add('удержание экрана: снято телефоном'); });
      }, (e: unknown) => add(`удержание экрана (${when}): ОТКАЗ — ${(e as Error)?.name ?? ''} ${(e as Error)?.message ?? ''}`));
    };
    if (!wl) add('удержание экрана: в этом приложении такой возможности НЕТ');
    tryWake('при открытии');
    const onFirstTap = () => tryWake('после нажатия');
    window.addEventListener('pointerdown', onFirstTap, { capture: true, once: true });

    return () => {
      alive = false;
      void sentinel?.release().catch(() => undefined);
      window.removeEventListener('pointerdown', onFirstTap, true);
      window.clearInterval(tick);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onVisualResize);
      window.removeEventListener('orientationchange', onOrientation);
      window.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      for (const [name, cb] of tgHandlers) tg?.offEvent?.(name, cb);
    };
  }, [add]);

  const mark = (name: string) => add(`=== ОТМЕТКА «${name}»: ${sizeLine(readSizes())}; ${focusLine()}`);

  const fullscreen = () => {
    const tg = tgApp() as TgDiag | undefined;
    try {
      if (tg?.isVersionAtLeast?.('8.0')) { tg.requestFullscreen?.(); add('запрошен полный экран Telegram'); }
      else add('полный экран Telegram недоступен (не мини-приложение или старая версия)');
    } catch (e) { add(`полный экран: ошибка ${(e as Error).message}`); }
  };

  const report = [`Проверка экрана, ${new Date(t0.current).toISOString()}`, navigator.userAgent, tgInfo, '', ...log].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied('Отчёт скопирован — вставьте его в сообщение.');
    } catch {
      // В некоторых приложениях буфер обмена закрыт: выделяем текст, чтобы его можно было скопировать вручную
      reportRef.current?.focus();
      reportRef.current?.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      setCopied(ok ? 'Отчёт скопирован — вставьте его в сообщение.' : 'Не удалось скопировать сам: текст выделен, скопируйте его вручную или пришлите снимки экрана.');
    }
  };

  const r = screenShare(sizes);
  return (
    <div className="exam-app">
      <h1>Проверка экрана</h1>
      <div className="hint">Страница ничего не отправляет на сервер. Она показывает, что видит билет, когда экран делят или сверху появляется окно.</div>

      <div className="exam-card" role="status">
        <div><b>Окно:</b> {sizes.w}×{sizes.h} · <b>экран:</b> {sizes.sw}×{sizes.sh}</div>
        <div style={{ fontSize: 22, fontWeight: 800, margin: '6px 0' }}>Окно занимает {r.area}% экрана</div>
        <div className="hint">ширина {r.width}% · высота {r.height}%</div>
        <div className="hint" style={{ marginTop: 6 }}>{focus}</div>
        <div className="hint">{tgInfo}</div>
      </div>

      <div className="exam-card">
        <b>Что сделать</b>
        <ol style={{ margin: '8px 0 0', paddingLeft: 22, listStyle: 'decimal', display: 'grid', gap: 6 }}>
          <li>Откройте страницу на весь экран и нажмите «Весь экран».</li>
          <li>Разделите экран пополам и нажмите «Экран пополам».</li>
          <li>Нажмите на второе окно, подождите 5 секунд, вернитесь и нажмите «Нажал на второе окно и вернулся».</li>
          <li>Так же с плавающим окном и помощником ИИ, если они есть на телефоне.</li>
          <li>Нажмите на поле ниже, чтобы открылась клавиатура, и нажмите «Клавиатура открыта».</li>
          <li>Нажмите «Скопировать отчёт» и пришлите его.</li>
        </ol>
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {MARKS.map((m) => <button key={m} type="button" className="exam-btn ghost small" onClick={() => mark(m)}>{m}</button>)}
        </div>
        <input className="exam-input" style={{ width: '100%', marginTop: 12, boxSizing: 'border-box' }} inputMode="numeric" placeholder="Поле для проверки клавиатуры" />
        <button type="button" className="exam-btn ghost small full" style={{ marginTop: 8 }} onClick={fullscreen}>Полный экран, как в билете</button>
      </div>

      <div className="exam-card">
        <button type="button" className="exam-btn full" onClick={() => void copy()}>Скопировать отчёт</button>
        {copied && <div className="hint" role="status" style={{ marginTop: 8 }}>{copied}</div>}
        <textarea
          ref={reportRef} readOnly value={report} aria-label="Отчёт"
          style={{ width: '100%', height: 260, marginTop: 10, boxSizing: 'border-box', fontFamily: 'ui-monospace, monospace', fontSize: 11, lineHeight: 1.35, whiteSpace: 'pre', overflow: 'auto' }}
        />
      </div>
    </div>
  );
}
