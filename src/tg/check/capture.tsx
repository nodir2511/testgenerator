import { useEffect, useReducer, useRef, useState, type ChangeEvent } from 'react';
import { Camera as CameraIcon, CircleHelp, Image as ImageIcon } from 'lucide-react';
import { BLANKS, scoreAnswers, type Answers } from '../../../supabase/functions/_shared/omrScore';
import { OMR_LAYOUTS } from '../../lib/omr/layouts.generated';
import { DECODE_TEXT, fileProblem } from '../../lib/omr/readPhoto';
import { debugPicture, loadGrayImage } from '../../lib/omr/image';
import type { DigitKnn } from '../../lib/omr/knn';
import { collectEnabled, guessOpen, type OpenHint } from '../../lib/omr/model';
import { readInBackground } from '../../lib/omr/omrClient';
import type { Sheet } from '../../lib/omr/process';
import { Ask } from './Ask';
import { fingerprint, otherSheet } from './autosnap';
import { Camera, liveCameraSupported, type ShotNote, type Still } from './Camera';
import { liveMarks } from './liveMarks';
import type { LiveView } from './LiveOverlay';
import { HowTo } from './pictures';
import { queueName, type Ok, type QItem } from './logic';
import { answerQuiz, askedSamples, buildQuiz, corrected, quizProgress, type Quiz } from './questions';
import type { Api } from './Results';
import type { Draft, KeySource, Saved } from './Review';
import { SESSION_START, footText, judge, savePayload, step, stillText, twinOf, unsaved } from './session';

export type Item = QItem<Sheet>;
/** photo — размер серого снимка: в его координатах res.toPhoto (sheet.img — уже выпрямленная полоска, у неё размер другой) */
export type PhotoResult = { res?: Ok; sheet?: Sheet; photo?: { w: number; h: number }; error?: string; debug?: string };
const OOPS = 'Не удалось обработать фото. Попробуйте ещё раз.';
const SAME_SHOT = 'Этот лист уже снят. Если это другая работа, нажмите кнопку съёмки.';
const NOT_SAVED = 'не удалось сохранить';
const NO_UNDO = 'Не удалось отменить. Работа осталась сохранённой.';
const NO_CAMERA = 'Камера недоступна. Разрешите Telegram доступ к камере или снимите обычной камерой телефона.';

/** Один путь для кадра видоискателя, снимка камеры телефона и фото из галереи */
export async function readPhoto(src: File | HTMLCanvasElement, layouts: string[]): Promise<PhotoResult> {
  const problem = src instanceof File ? fileProblem(src) : null;
  if (problem) return { error: problem };
  let img: Awaited<ReturnType<typeof loadGrayImage>>;
  try { img = await loadGrayImage(src); } catch { return { error: DECODE_TEXT }; }
  try {
    const r = await readInBackground(img, layouts);
    if (r.res) return { res: r.res, sheet: r.sheet, photo: { w: img.w, h: img.h } };
    return { error: r.error ?? OOPS, debug: r.debug ? debugPicture(r.debug, r.debug.bin, r.debug.markers) : undefined };
  } catch {
    return { error: OOPS };
  }
}

const blankLabel = (layouts: string[]) => BLANKS.find((b) => b.layouts.includes(layouts[0]))?.label ?? 'Бланк';

/** Подсказка при неудачном снимке: как программа «увидела» фото */
export function DebugPicture({ src }: { src: string }) {
  return (
    <details className="ck-debug">
      <summary>Что видит программа</summary>
      <img src={src} alt="Снимок в чёрно-белом виде с найденными метками" style={{ width: '100%', borderRadius: 8 }} />
      <p>Чёрное программа сочла тёмным, красные кружки — найденные угловые метки. Если кружков нет или они не на четырёх углах бланка, переснимите ровнее и при хорошем свете.</p>
    </details>
  );
}

const HOWTO_KEY = 'omr_howto_seen_v1';
/** Памятка раскрыта при первом заходе, дальше — по нажатию */
function HowToBlock({ layouts, started }: { layouts: string[]; started?: boolean }) {
  const [open, setOpen] = useState(() => {
    try {
      const first = localStorage.getItem(HOWTO_KEY) !== '1';
      localStorage.setItem(HOWTO_KEY, '1');
      return first;
    } catch { return true; }
  });
  useEffect(() => { if (started) setOpen(false); }, [started]); // снимки уже есть — место нужнее стопке
  return (
    <>
      <button className="ck-text" aria-expanded={open} onClick={() => setOpen(!open)}><CircleHelp size={18} aria-hidden="true" />Как снимать</button>
      {open && <HowTo layout={OMR_LAYOUTS[layouts[0]]} />}
    </>
  );
}

/** Снимок на замершем кадре: по нему задаются вопросы и рисуются кружки */
interface Shot { res: Ok; hints: Array<OpenHint | null>; sheet?: Sheet; photo?: { w: number; h: number }; layout: string; print: string }
/**
 * Лист, который уходит на сервер: всё, что нужно, чтобы сохранить его или переложить в стопку.
 * draft — ответы учителя на вопросы: в стопке они не теряются; samples — цифры для обучения (только с открытых ответов, о которых спросили).
 */
interface Pending { item: Omit<Item, 'id'>; draft?: Draft; n: number; ticket: number; layout: string; answers: Answers; print: string; samples: () => Array<{ d: number; px: string }> }

/**
 * Съёмка: видоискатель (снимок за снимком) и галерея (много фото сразу); каждое фото читается сразу.
 * Снимок из видоискателя, прочитанный без сомнений, сохраняется сам; по остальным учитель отвечает на вопросы прямо в камере
 * (questions.ts — о чём спросить, session.ts — что происходит со снимком). В стопку идут фото из галереи и лист, который не удалось сохранить.
 */
export function QueueCapture({ api, src, done, loadDigits, queue, live, setLive, nextNumber, onAdd, onFail, onSaved, onUndone }: {
  api: Api;
  src: KeySource;
  /** Всё, что уже сохранено за эту съёмку: по отпечаткам ищется повтор листа */
  done: Saved[];
  loadDigits: () => Promise<DigitKnn>;
  queue: Item[];
  live: boolean;
  setLive: (v: boolean) => void;
  nextNumber: () => number;
  onAdd: (i: Omit<Item, 'id'>, draft?: Draft) => void;
  onFail: () => void;
  /** Лист сохранён из камеры: сам или после вопросов */
  onSaved: (r: Saved) => void;
  /** «Отменить» удалось: запись удалена */
  onUndone: (id: string) => void;
}) {
  const { layouts, keys } = src;
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(null);
  const [noLive, setNoLive] = useState(() => !liveCameraSupported());
  const [session, dispatch] = useReducer(step, SESSION_START);
  const [stillView, setStillView] = useState<LiveView | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [oops, setOops] = useState('');
  // Обработчики живут дольше одного рендера (ждут чтения и ответа сервера) — свежие значения берут отсюда
  const now = useRef({ session, done, live, onAdd });
  now.current = { session, done, live, onAdd };
  const alive = useRef(true);
  const pending = useRef<Pending | null>(null);
  const shot = useRef<Shot | null>(null);
  const undoing = useRef(false);

  async function process(files: File[]) {
    let failed = false;
    for (let i = 0; i < files.length; i++) {
      setProgress({ i: i + 1, n: files.length });
      const { photo: _, ...r } = await readPhoto(files[i], layouts);
      if (r.error) failed = true;
      const n = nextNumber();
      onAdd({ name: queueName(n), n, ...r });
    }
    setProgress(null);
    if (failed) onFail();
  }
  function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length) void process(files);
  }

  async function save() {
    const p = pending.current;
    if (!p) return;
    try {
      const r = await api<{ id: string; score: number; max: number }>('check_save', savePayload(src, p.layout, p.ticket, p.answers));
      const mine = pending.current === p;
      if (mine) pending.current = null;
      onSaved({ id: r.id, student: '', score: r.score, max: r.max, ticket: p.ticket, createdAt: new Date().toISOString(), n: p.n, print: p.print });
      if (mine) dispatch({ type: 'saved', id: r.id, score: r.score, max: r.max });
      if (collectEnabled()) {
        const samples = p.samples();
        if (samples.length) void api('digits_save', { samples, layout: p.layout }).catch(() => { /* сбор не мешает работе */ });
      }
    } catch (e) {
      onFail();
      // Камеру уже закрыли или снимают следующий лист — спросить «Повторить?» негде: лист уходит в стопку, а не пропадает
      if (!alive.current || !now.current.live || pending.current !== p) {
        if (pending.current === p) pending.current = null;
        now.current.onAdd(p.item, p.draft);
      } else dispatch({ type: 'saveFailed', note: (e as Error).message || 'Нет связи' });
    }
  }

  // reveal — показать верные ответы там, где ученик ошибся или не ответил: на кадре с итогом, но не пока идут вопросы
  const viewOf = (s: Shot, x: { res: Ok; hints: Array<OpenHint | null> }, reveal: boolean): LiveView | null =>
    (s.photo ? { result: liveMarks(x.res, OMR_LAYOUTS[s.layout], keys, x.hints, reveal), toPhoto: s.res.toPhoto, w: s.photo.w, h: s.photo.h, stale: false } : null);

  // Вопросов больше нет: лист уходит на сервер с ответами учителя. Номер выдаётся здесь — выброшенный снимок не оставляет дыры в номерах
  function commit(q: Quiz, asked: boolean) {
    const s = shot.current;
    // Сохранять не по чему (для варианта нет ключа): кадр не должен остаться замершим без кнопок
    if (!s || q.ticket === null || !keys[q.ticket]) { dispatch({ type: asked ? 'retake' : 'unread' }); return; }
    const n = nextNumber(), ticket = q.ticket;
    const draft: Draft | undefined = asked ? { answers: q.answers, variant: String(ticket), student: '', done: new Set(q.list.flatMap((x) => (x.kind === 'mark' ? [x.id] : []))) } : undefined;
    pending.current = { item: { name: queueName(n), n, res: s.res, sheet: s.sheet, why: NOT_SAVED }, draft, n, ticket, layout: s.layout, answers: q.answers, print: s.print, samples: () => askedSamples(s.res, s.hints, q) };
    const expect = scoreAnswers(keys[ticket], q.answers).score;
    // Кружки — уже по исправленным ответам: на экране то же, что сохранено
    setStillView(viewOf(s, asked ? corrected(s.res, s.hints, q) : s, true));
    if (asked) dispatch({ type: 'answered', n, ticket, expect });
    else dispatch({ type: 'clean', shot: { n, ticket, print: s.print }, expect });
    void save();
  }

  function onAnswer(v: string | null) {
    if (!quiz || now.current.session.phase !== 'ask') return;
    const next = answerQuiz(quiz, v);
    if (next.at < next.list.length) { setQuiz(next); return; }
    setQuiz(null);
    commit(next, true);
  }
  // «Переснять» (и системная «Назад»): снимок выброшен; «Не сохранять» на повторе: лист остаётся снятым, но не сохранённым
  const drop = (how: 'retake' | 'skip') => { setQuiz(null); pending.current = null; dispatch({ type: how }); };

  // Снимок из видоискателя: не прочитался — причина сразу в кадре; чистый — сохраняется сам; с сомнениями или повтор — вопросы учителю
  async function onShot(frame: HTMLCanvasElement, auto: boolean): Promise<ShotNote> {
    dispatch({ type: 'shoot' });
    setOops('');
    const { photo, ...r } = await readPhoto(frame, layouts);
    if (!r.res) { dispatch({ type: 'unread' }); onFail(); return { tone: 'error', text: r.error ?? OOPS }; }
    const res = r.res;
    const knn = await loadDigits().catch(() => null);
    const hints = res.open.map((o) => guessOpen(knn, o));
    const print = fingerprint(res);
    const q = buildQuiz(res, hints, keys, twinOf(now.current.done, print));
    const verdict = judge({ auto, print, lastPrint: now.current.session.lastPrint, questions: q.list.length });
    if (verdict === 'ignore') { dispatch({ type: 'ignored' }); return { tone: 'warn', text: SAME_SHOT }; }
    const s: Shot = { res, hints, sheet: r.sheet, photo, layout: r.sheet?.layout ?? layouts[0], print };
    shot.current = s;
    setStillView(viewOf(s, s, false));
    if (verdict === 'ask') {
      setQuiz(q);
      dispatch({ type: 'ask', print });
    } else commit(q, false);
    return { tone: 'ok', text: '' };
  }

  function undo(id: string) {
    if (undoing.current) return;
    undoing.current = true;
    api('check_delete', { id })
      .then(() => { setOops(''); onUndone(id); dispatch({ type: 'undone', id }); })
      .catch(() => { onFail(); setOops(NO_UNDO); })
      .finally(() => { undoing.current = false; });
  }

  // Камеру закрыли («Готово», «Назад»), а лист так и не сохранился — он уходит в стопку
  const flush = () => {
    const p = pending.current;
    if (!p || !unsaved(now.current.session)) return;
    pending.current = null;
    now.current.onAdd(p.item, p.draft);
  };
  useEffect(() => {
    if (live) return;
    flush();
    dispatch({ type: 'closed' });
    setStillView(null);
    setQuiz(null);
    setOops('');
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { alive.current = false; flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const text = live ? stillText(session) : null;
  const asking = live && session.phase === 'ask' && quiz ? quiz.list[quiz.at] : null;
  const leave = () => drop(asking?.kind === 'twin' ? 'skip' : 'retake');
  const still: Still | null = asking && quiz ? {
    view: stillView, tone: 'warn', title: '', sub: '', big: false, locked: true, actions: [], modal: true, back: leave,
    body: (
      <Ask
        key={asking.id}
        q={asking}
        head={`${src.title}${quiz.ticket === null ? '' : ` · вариант ${quiz.ticket}`}`}
        progress={quizProgress(quiz)}
        sheet={shot.current?.sheet}
        onAnswer={onAnswer}
        onRetake={() => drop('retake')}
        onSkip={() => drop('skip')}
      />
    ),
  } : text && {
    view: stillView, tone: text.tone, title: text.title, sub: oops || text.sub, big: !!session.saved, locked: text.locked, hint: text.hint,
    actions: text.buttons.map((b) => (
      b === 'undo' ? { label: 'Отменить', run: () => { if (session.saved) undo(session.saved.id); } }
        : b === 'retry' ? { label: 'Повторить', run: () => { dispatch({ type: 'retry' }); void save(); } }
          : { label: 'Переснять', run: () => drop('retake') }
    )),
  };
  const last = footText(session);
  const foot = last && { text: oops || last.text, action: { label: 'Отменить', run: () => undo(last.id) } };
  const onProbe = (res: Ok | null) => dispatch({ type: 'probe', seen: !res ? 'none' : shot.current && otherSheet(shot.current.res, res) ? 'other' : 'same' });
  const main = () => { if (noLive) cam.current?.click(); else setLive(true); };
  const lastItem = [...queue].reverse().find((i) => i.sheet);

  return (
    <>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={onFiles} />
      <input ref={gal} type="file" accept="image/*" multiple hidden onChange={onFiles} />
      {live && !noLive && (
        <Camera
          layouts={layouts}
          label={blankLabel(layouts)}
          counts={{ saved: done.length, stack: queue.filter((i) => i.res).length }}
          last={lastItem?.sheet}
          onShot={onShot}
          still={still}
          onProbe={onProbe}
          onTap={() => dispatch({ type: 'tap' })}
          foot={foot}
          armKey={session.arm}
          onGallery={() => { setLive(false); gal.current?.click(); }}
          onClose={() => setLive(false)}
          onUnavailable={() => { setLive(false); setNoLive(true); }}
        />
      )}
      {noLive && liveCameraSupported() && <div className="ck-note warn">{NO_CAMERA}</div>}
      <button className="tg-btn-primary" disabled={!!progress} onClick={main}><CameraIcon size={20} aria-hidden="true" />{progress ? `Читаю ${progress.i} из ${progress.n}…` : queue.length ? 'Снять ещё' : 'Снять бланки'}</button>
      <button className="tg-btn-secondary" disabled={!!progress} onClick={() => gal.current?.click()}><ImageIcon size={18} aria-hidden="true" />Выбрать из галереи</button>
      <HowToBlock layouts={layouts} started={queue.length > 0} />
    </>
  );
}

/** Одно фото эталона: снять или выбрать готовое из галереи; оба читаются одинаково (readPhoto) */
export function RefCapture({ layouts, from, onStart, onResult, onError }: { layouts: string[]; from?: 'camera' | 'gallery'; onStart: () => void; onResult: (r: PhotoResult & { res: Ok }) => void; onError: (m: string, debug?: string) => void }) {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [noLive, setNoLive] = useState(() => !liveCameraSupported());
  const [live, setLive] = useState(from === 'camera' && liveCameraSupported());
  // Выбор уже сделан на прошлом экране — сразу открываем. Если система не дала, остаются кнопки
  useEffect(() => { if (from === 'gallery') gal.current?.click(); else if (from === 'camera' && noLive) cam.current?.click(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    onStart();
    try {
      const r = await readPhoto(f, layouts);
      if (r.res) onResult({ ...r, res: r.res });
      else onError(r.error || OOPS, r.debug);
    } finally { setBusy(false); }
  }
  async function onShot(frame: HTMLCanvasElement): Promise<ShotNote> {
    onStart();
    const r = await readPhoto(frame, layouts);
    if (!r.res) return { tone: 'error', text: r.error ?? OOPS };
    setLive(false);
    onResult({ ...r, res: r.res });
    return { tone: 'ok', text: '' };
  }
  return (
    <>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e)} />
      {/* без capture: телефон предлагает галерею */}
      <input ref={gal} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} />
      {live && !noLive && (
        <Camera
          layouts={layouts}
          label={blankLabel(layouts)}
          onShot={onShot}
          onGallery={() => { setLive(false); gal.current?.click(); }}
          onClose={() => setLive(false)}
          onUnavailable={() => { setLive(false); setNoLive(true); }}
        />
      )}
      {noLive && liveCameraSupported() && <div className="ck-note warn">{NO_CAMERA}</div>}
      <button className="tg-btn-primary" disabled={busy} onClick={() => { if (noLive) cam.current?.click(); else setLive(true); }}><CameraIcon size={20} aria-hidden="true" />{busy ? 'Читаю…' : 'Снять эталон'}</button>
      <button className="tg-btn-secondary" disabled={busy} onClick={() => gal.current?.click()}><ImageIcon size={18} aria-hidden="true" />Выбрать из галереи</button>
      <HowToBlock layouts={layouts} />
    </>
  );
}
