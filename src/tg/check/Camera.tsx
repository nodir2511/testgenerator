import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { OMR_LAYOUTS } from '../../lib/omr/layouts.generated';
import { MAX_SIDE, loadGrayImage } from '../../lib/omr/image';
import { probeInBackground } from '../../lib/omr/omrClient';
import type { Sheet } from '../../lib/omr/process';
import { AIM_START, aimStep, aimText, snapCorners } from './aim';
import { AUTO_START, autoStep, autoTaken } from './autosnap';
import { LiveLegend, LiveOverlay, SheetOutline, type LiveView } from './LiveOverlay';
import type { Ok } from './logic';
import { SheetPhoto } from './pictures';
import { useBack, useNoVerticalSwipes } from './telegram';

/** Итог снимка для строки состояния в видоискателе */
export interface ShotNote { tone: 'ok' | 'warn' | 'error'; text: string }

/** Замерший кадр с итогом снимка: что нарисовать поверх него и какие кнопки дать. Что именно — решает хозяин камеры (session.ts) */
export interface Still {
  /** Кружки по снимку в полном размере */
  view: LiveView | null;
  tone: 'busy' | 'ok' | 'warn' | 'error';
  title: string;
  sub: string;
  /** Заголовок — балл: показать крупно */
  big: boolean;
  /** Касание кадра и кнопка съёмки не работают: идёт сохранение или оно не удалось */
  locked: boolean;
  actions: Array<{ label: string; run: () => void }>;
  /** Строка под кнопками незапертого кадра; без неё — «Положите следующий лист или коснитесь кадра» */
  hint?: string;
  /** Вопрос учителю по снимку — показывается вместо заголовка и кнопок */
  body?: ReactNode;
  /** Пока вопрос не решён, «Галерея» и «Готово» выключены: выход из вопроса — его собственные кнопки */
  modal?: boolean;
  /** Системная «Назад» при этом кадре (без неё — закрыть камеру) */
  back?: () => void;
}

const AUTO_KEY = 'omr_autosnap_v1';
const PROBE_SIDE = 1300;
const PROBE_PAUSE_MS = 120;
/** Столько причина неудачного снимка держится под рамкой, потом её сменяет живая подсказка */
const NOTE_MS = 6000;
const autoSaved = () => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } };

export const liveCameraSupported = () => typeof navigator.mediaDevices?.getUserMedia === 'function';

/**
 * Живой видоискатель: рамка по форме полоски, контур найденного листа и подсказка, что мешает снять (aim.ts), автоснимок;
 * после снимка кадр замирает с его итогом. Цветных кружков на живом видео нет: они появляются на снимке.
 */
export function Camera({ layouts, label, counts, last, onShot, onGallery, onClose, onUnavailable, still, onProbe, onTap, foot, armKey }: {
  layouts: string[];
  /** Какой бланк ждём */
  label: string;
  /** Сколько работ сохранено и сколько снимков в стопке; undefined — нужен один снимок (эталон) */
  counts?: { saved: number; stack: number };
  last?: Sheet;
  onShot: (frame: HTMLCanvasElement, auto: boolean) => Promise<ShotNote>;
  onGallery: () => void;
  onClose: () => void;
  onUnavailable: () => void;
  /** Не null — кадр заморожен на последнем снимке и показывает его итог */
  still?: Still | null;
  /** Каждая проба кадра, пока он заморожен в still (null — бланка в кадре нет): по ней хозяин решает, когда отмереть */
  onProbe?: (res: Ok | null) => void;
  /** Касание замершего кадра (если он не locked) */
  onTap?: () => void;
  /** Строка о последней сохранённой работе под живым кадром */
  foot?: { text: string; action: { label: string; run: () => void } } | null;
  /** Изменился — автоснимок взводится заново: лист сменили, не убирая из кадра */
  armKey?: number;
}) {
  const stillRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [reading, setReading] = useState(0);
  const [note, setNote] = useState<ShotNote | null>(null);
  const [auto, setAuto] = useState(autoSaved);
  // Рамка видоискателя — по форме последнего найденного бланка (у составов бывает несколько видов полоски)
  const [seenLayout, setSeenLayout] = useState<string | null>(null);
  // Что видно на живом кадре: подсказка и контур листа (w, h — размер кадра пробы, в его координатах углы)
  const [look, setLook] = useState({ s: AIM_START, w: 0, h: 0 });
  const aim = useRef(AIM_START);
  // Автоснимок взведён; false — лист уже снят и ещё лежит
  const [armed, setArmed] = useState(true);
  const [flash, setFlash] = useState(0);
  const state = useRef(AUTO_START);
  const alive = useRef(true);
  const cb = useRef({ onShot, onUnavailable, still, onProbe });
  cb.current = { onShot, onUnavailable, still, onProbe };
  useEffect(() => { state.current = AUTO_START; setArmed(true); }, [armKey]);
  useEffect(() => {
    if (!note?.text) return;
    const t = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [note]);
  useBack(() => (still?.back ?? onClose)());
  useNoVerticalSwipes();

  useEffect(() => {
    alive.current = true;
    let stream: MediaStream | null = null;
    let starting = false;
    const start = async () => {
      if (starting) return;
      if (!liveCameraSupported()) { cb.current.onUnavailable(); return; }
      starting = true;
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
        stream?.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = videoRef.current;
        if (v) { v.srcObject = s; await v.play().catch(() => {}); setReady(true); }
      } catch {
        if (alive.current) cb.current.onUnavailable();
      } finally { starting = false; }
    };
    void start();
    // Вернулись из другого приложения: система могла остановить камеру
    const onShow = () => { if (!document.hidden && stream && stream.getVideoTracks().every((t) => t.readyState === 'ended')) void start(); };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive.current = false;
      document.removeEventListener('visibilitychange', onShow);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const grab = (side?: number): HTMLCanvasElement | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const k = side ? Math.min(1, side / Math.max(v.videoWidth, v.videoHeight)) : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    return c;
  };

  const shoot = useCallback(async (byAuto: boolean) => {
    if (cb.current.still?.locked) return;
    const frame = grab();
    if (!frame) return;
    state.current = autoTaken(state.current);
    setArmed(false);
    aim.current = AIM_START;
    setLook({ s: AIM_START, w: 0, h: 0 });
    setNote(null);
    // Кадр замирает на снимке: учитель видит ровно то, что читается и сохраняется
    const cv = stillRef.current;
    if (cv) { cv.width = frame.width; cv.height = frame.height; cv.getContext('2d')?.drawImage(frame, 0, 0); }
    setFlash((n) => n + 1);
    setReading((n) => n + 1);
    try {
      const r = await cb.current.onShot(frame, byAuto);
      if (!alive.current) return;
      setNote(r);
      // Не прочиталось — тот же лист можно снова снимать автоматически
      if (byAuto && r.tone === 'error') { state.current = AUTO_START; setArmed(true); }
    } finally {
      if (alive.current) setReading((n) => n - 1);
    }
  }, []);

  // Пробы кадра для подсказки, контура и автоснимка: следующая начинается, когда закончена прежняя
  const busy = reading > 0;
  useEffect(() => {
    if (!ready || busy) return;
    let off = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const c = document.hidden ? null : grab(PROBE_SIDE);
        if (c) {
          const p = await probeInBackground(await loadGrayImage(c, PROBE_SIDE), layouts);
          if (off) return;
          const held = !!cb.current.still;
          const found = 'corners' in p ? p : null;
          const side = Math.max(c.width, c.height);
          // Снимок читается крупнее пробы: по нему и судим, не мелок ли лист
          const full = videoRef.current ? Math.max(videoRef.current.videoWidth, videoRef.current.videoHeight) : side;
          aim.current = aimStep(aim.current, p, Math.min(MAX_SIDE, full) / side);
          if (found) setSeenLayout(found.layout);
          // Кадр заморожен: подсказки не нужны, проба лишь говорит, лежит ли ещё тот же лист
          if (held) cb.current.onProbe?.(found?.res ?? null);
          else setLook({ s: aim.current, w: c.width, h: c.height });
          if (auto) {
            // Мелкий лист сам не снимается: такой снимок тут же получил бы замечание «снят слишком далеко»
            const r = autoStep(state.current, held ? found?.corners ?? null : snapCorners(aim.current), side);
            // При замершем кадре не снимаем, но следим, убрали ли лист: тогда следующий снимется сам
            state.current = held && r.snap ? { ...r.state, armed: true } : r.state;
            setArmed(state.current.armed);
            if (r.snap && !held) { void shoot(true); return; }
          }
        }
      } catch { /* проба не удалась — попробуем на следующем кадре */ }
      if (!off) timer = setTimeout(() => void tick(), PROBE_PAUSE_MS);
    };
    timer = setTimeout(() => void tick(), PROBE_PAUSE_MS);
    return () => { off = true; clearTimeout(timer); };
  }, [auto, ready, busy, layouts, shoot]);

  const strip = OMR_LAYOUTS[seenLayout && layouts.includes(seenLayout) ? seenLayout : layouts[0]]?.strip ?? { w: 210, h: 99 };
  const frozen = busy || !!still;
  const shown = frozen ? still?.view ?? null : null;
  const quad = frozen ? null : look.s.quad;
  const said = note?.text ? note : null;
  const toggleAuto = () => {
    const v = !auto;
    setAuto(v);
    try { localStorage.setItem(AUTO_KEY, v ? '1' : '0'); } catch { /* память недоступна */ }
  };

  return (
    <div className="ck-cam" role="dialog" aria-modal="true" aria-label="Съёмка бланка">
      <div className="ck-cam-top">
        <span>{label}</span>
        <button className="ck-cam-auto" role="switch" aria-checked={auto} onClick={toggleAuto}>Авто: {auto ? 'вкл' : 'выкл'}</button>
      </div>
      {shown ? <LiveLegend view={shown} compare /> : <div className="ck-live-legend" />}
      <div className="ck-cam-view" onClick={still && !still.locked ? onTap : undefined}>
        <video ref={videoRef} playsInline muted autoPlay />
        <canvas ref={stillRef} className={`ck-cam-still ${frozen ? '' : 'off'}`} aria-hidden="true" />
        {!frozen && <div className="ck-cam-frame" style={{ '--r': strip.h / strip.w } as CSSProperties}><i /><i /><i /><i /></div>}
        <LiveOverlay view={shown} />
        {quad && <SheetOutline quad={quad} w={look.w} h={look.h} far={look.s.aim.kind === 'far'} stale={look.s.stale} />}
        {flash > 0 && <div key={flash} className="ck-cam-flash" />}
        <div className="ck-cam-low">
          {!frozen && foot && (
            <div className="ck-cam-foot"><span>{foot.text}</span><button onClick={foot.action.run}>{foot.action.label}</button></div>
          )}
          {still?.body && !reading ? (
            <div className="ck-cam-ask" onClick={(e) => e.stopPropagation()}>{still.body}</div>
          ) : still && !reading ? (
            <div className={`ck-cam-result ${still.tone}`} role="status">
              <b className={still.big ? 'big' : ''}>{still.title}</b>
              {still.sub && <span>{still.sub}</span>}
              {still.actions.length > 0 && (
                <div className="ck-cam-acts">
                  {still.actions.map((a) => <button key={a.label} onClick={(e) => { e.stopPropagation(); a.run(); }}>{a.label}</button>)}
                </div>
              )}
              {!still.locked && <small>{still.hint ?? 'Положите следующий лист или коснитесь кадра'}</small>}
            </div>
          ) : (
            <div className={`ck-cam-note ${reading ? '' : said?.tone ?? ''}`} role="status">
              {reading ? 'Читаю…' : said?.text ?? (!ready ? 'Включаю камеру…' : aimText(look.s.aim, !auto ? 'manual' : armed ? 'auto' : 'taken'))}
            </div>
          )}
        </div>
      </div>
      <div className="ck-cam-bar">
        <button className="ck-cam-side" onClick={onGallery} disabled={!!still?.modal} aria-label="Выбрать из галереи"><ImageIcon size={24} aria-hidden="true" /><small>Галерея</small></button>
        <button className="ck-cam-shutter" onClick={() => void shoot(false)} disabled={!ready || busy || !!still?.locked} aria-label="Сделать снимок" />
        <button className="ck-cam-side" onClick={onClose} disabled={!!still?.modal}>
          {last && <SheetPhoto sheet={last} small />}
          <b>{counts ? 'Готово' : 'Закрыть'}</b>
          {counts && <small>сохранено {counts.saved}{counts.stack > 0 ? ` · в стопке ${counts.stack}` : ''}</small>}
        </button>
      </div>
    </div>
  );
}
