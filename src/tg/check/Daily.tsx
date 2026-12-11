import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileKey, Pencil, Send } from 'lucide-react';
import type { Composition, TicketKey } from '../../../supabase/functions/_shared/omrScore';
import { CustomEdit, type CustomKey } from './CustomKeys';
import { count } from './logic';
import type { KeySource, Saved } from './Review';
import { confirmDialog } from './telegram';
import type { Api } from './Results';

// Ежедневные тесты: каталог (предмет → «Интенсив»/«Стандарт» → время группы → раздел → тест) и экран теста.
// Ключ готов на сервере (daily_key), работы сохраняются с id теста и съёмки — по съёмке строится разбор.

export type GroupKind = 'intensive' | 'standard';
interface TreeTest { id: string; title: string; comp: Composition }
interface TreeSection { name: string; tests: TreeTest[] }
interface TreeSubject { id: string; name: string; groups: Array<{ kind: GroupKind; slots: Array<{ slot: string | null; sections: TreeSection[] }> }> }
interface Tree { subjects: TreeSubject[]; mine: string[] }

/** Явно выбранные шаги каталога; шаг с единственным выбором не хранится — он пропускается */
export interface DailyPath { subject?: string; kind?: GroupKind; slot?: string; section?: string }
/** Откуда открыт тест: для подписи на его экране */
export interface DailyMeta { kind?: GroupKind; slot?: string; section?: string }

export const GROUP_LABEL: Record<GroupKind, string> = { intensive: 'Интенсив', standard: 'Стандарт' };

/** Шаг назад в каталоге: снимается последний явный выбор; null — каталог закрывается */
export function dailyPathUp(p: DailyPath): DailyPath | null {
  if (p.section !== undefined) return { subject: p.subject, kind: p.kind, ...(p.slot !== undefined ? { slot: p.slot } : {}) };
  if (p.slot !== undefined) return { subject: p.subject, kind: p.kind };
  if (p.kind !== undefined) return { subject: p.subject };
  if (p.subject !== undefined) return {};
  return null;
}

// Дерево не меняется за время работы с разделом: при возврате в каталог список виден сразу, свежий приходит следом
let treeCache: Tree | null = null;

const testsIn = (s: TreeSubject) => s.groups.reduce((n, g) => n + g.slots.reduce((k, t) => k + t.sections.reduce((m, x) => m + x.tests.length, 0), 0), 0);
const slotLabel = (slot: string | null) => slot ?? 'Без времени';

export function DailyCatalog({ api, path = {}, onPath, onOpen, onError }: { api: Api; path?: DailyPath; onPath?: (p: DailyPath) => void; onOpen: (testId: string, meta: DailyMeta) => void; onError: (e: unknown) => void }) {
  const [tree, setTree] = useState<Tree | null>(treeCache);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    api<Tree>('daily_tree').then((r) => { treeCache = r; if (!off) setTree(r); }).catch((e) => { if (!off) { setFailed(true); onError(e); } });
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Назначенные предметы — первыми, внутри порядок сервера
  const subjects = useMemo(() => {
    if (!tree) return [];
    const mine = new Set(tree.mine);
    return [...tree.subjects.filter((s) => mine.has(s.id)), ...tree.subjects.filter((s) => !mine.has(s.id))];
  }, [tree]);
  const choose = (p: DailyPath) => onPath?.(p);

  const head = <h1>Ежедневные тесты</h1>;
  if (!tree) return <>{head}{!failed && <div className="ck-loading" aria-label="Загрузка"><i /><i /><i /></div>}</>;
  if (!subjects.length) return <>{head}<p className="ck-p">Вам пока не назначены предметы.</p></>;

  const subject = subjects.length === 1 ? subjects[0] : subjects.find((s) => s.id === path.subject);
  if (!subject) {
    return (
      <>
        {head}
        <p className="ck-p">Выберите предмет.</p>
        <div className="ck-list">
          {subjects.map((s) => {
            const n = testsIn(s);
            return (
              <button key={s.id} className="ck-item" onClick={() => choose({ subject: s.id })}>
                <span className="tg-grow">{s.name}<span className="ck-sub">{n ? count(n, 'тест', 'теста', 'тестов') : 'тестов пока нет'}</span></span>
                <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </>
    );
  }

  const crumbs: string[] = [subject.name];
  const sub = (p: Omit<DailyPath, 'subject'>): DailyPath => ({ subject: path.subject, ...p });
  if (!subject.groups.length) return <>{head}<p className="ck-p">{subject.name}</p><p className="ck-p">Ежедневных тестов по этому предмету пока нет.</p></>;

  const group = subject.groups.length === 1 ? subject.groups[0] : subject.groups.find((g) => g.kind === path.kind);
  if (!group) {
    return (
      <>
        {head}
        <p className="ck-p">{crumbs.join(' · ')}</p>
        <div className="ck-list">
          {subject.groups.map((g) => (
            <button key={g.kind} className="ck-item" onClick={() => choose(sub({ kind: g.kind }))}>
              <span className="tg-grow">{GROUP_LABEL[g.kind]}<span className="ck-sub">{g.slots.length > 1 ? count(g.slots.length, 'группа', 'группы', 'групп') : count(g.slots[0].sections.length, 'раздел', 'раздела', 'разделов')}</span></span>
              <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
            </button>
          ))}
        </div>
      </>
    );
  }
  // Одна группа у предмета (как у математики) — её название нигде не показываем
  if (subject.groups.length > 1) crumbs.push(GROUP_LABEL[group.kind]);
  const kindPart = subject.groups.length === 1 ? {} : { kind: path.kind };

  // Время группы (только у интенсивов с несколькими группами): единственный вариант пропускается
  const slot = group.slots.length === 1 ? group.slots[0] : group.slots.find((t) => (t.slot ?? '') === path.slot);
  if (!slot) {
    return (
      <>
        {head}
        <p className="ck-p">{crumbs.join(' · ')}</p>
        <div className="ck-list">
          {group.slots.map((t) => (
            <button key={t.slot ?? ''} className="ck-item" onClick={() => choose(sub({ ...kindPart, slot: t.slot ?? '' }))}>
              <span className="tg-grow">{slotLabel(t.slot)}<span className="ck-sub">{count(t.sections.length, 'раздел', 'раздела', 'разделов')}</span></span>
              <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
            </button>
          ))}
        </div>
      </>
    );
  }
  if (group.slots.length > 1) crumbs.push(slotLabel(slot.slot));
  const slotPart = group.slots.length === 1 ? kindPart : { ...kindPart, slot: path.slot };

  const section = slot.sections.length === 1 ? slot.sections[0] : slot.sections.find((x) => x.name === path.section);
  if (!section) {
    return (
      <>
        {head}
        <p className="ck-p">{crumbs.join(' · ')}</p>
        <div className="ck-list">
          {slot.sections.map((x) => (
            <button key={x.name} className="ck-item" onClick={() => choose(sub({ ...slotPart, section: x.name }))}>
              <span className="tg-grow">{x.name}<span className="ck-sub">{count(x.tests.length, 'тест', 'теста', 'тестов')}</span></span>
              <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
            </button>
          ))}
        </div>
      </>
    );
  }
  crumbs.push(section.name);

  return (
    <>
      {head}
      <p className="ck-p">{crumbs.join(' · ')}</p>
      <div className="ck-list">
        {section.tests.map((t) => (
          <button key={t.id} className="ck-item" onClick={() => onOpen(t.id, { ...(subject.groups.length > 1 ? { kind: group.kind } : {}), ...(slot.slot ? { slot: slot.slot } : {}), section: section.name })}>
            <span className="tg-grow">{t.title}<span className="ck-sub">{count(t.comp.test + t.comp.matching + t.comp.open, 'задание', 'задания', 'заданий')}</span></span>
            <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
          </button>
        ))}
      </div>
    </>
  );
}

interface DailyKey { title: string; subject: string; subjectId: string; comp: Composition; layouts: string[]; keys: Record<number, TicketKey>; canEdit: boolean }
interface DailySession { id: string; at: string; count: number; avg: number; max: number }
type Lang = 'ru' | 'tg' | 'both';
const LANGS: Array<[Lang, string]> = [['ru', 'Русский'], ['tg', 'Тоҷикӣ'], ['both', 'Оба']];

const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('ru-RU')}, ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
};
const num = (x: number) => String(x).replace('.', ',');
/** Id съёмки; на старых WebView без crypto.randomUUID — из случайных байтов в том же виде */
const newSessionId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export function DailyTest({ api, testId, meta, onCheck, onEditKey, onOpenSession, onSent, onError }: {
  api: Api; testId: string; meta?: DailyMeta;
  onCheck: (src: KeySource) => void; onEditKey: (src: KeySource) => void; onOpenSession: (sessionId: string) => void;
  onSent?: (text: string) => void; onError: (e: unknown) => void;
}) {
  const [key, setKey] = useState<DailyKey | null>(null);
  const [failed, setFailed] = useState(false);
  const [sessions, setSessions] = useState<DailySession[] | null>(null);
  const [pick, setPick] = useState<'test' | 'key' | null>(null);
  const [lang, setLang] = useState<Lang>('ru');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let off = false;
    api<DailyKey>('daily_key', { testId }).then((r) => { if (!off) setKey(r); }).catch((e) => { if (!off) { setFailed(true); onError(e); } });
    api<{ sessions: DailySession[] }>('daily_sessions', { testId }).then((r) => { if (!off) setSessions(r.sessions); }).catch(() => { if (!off) setSessions([]); });
    return () => { off = true; };
  }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!key) return failed ? null : <div className="ck-loading" aria-label="Загрузка"><i /><i /><i /></div>;

  const source = (sessionId?: string): KeySource => ({
    kind: 'daily', id: testId, dailyTestId: testId, ...(sessionId ? { sessionId } : {}),
    title: key.title, comp: key.comp, layouts: key.layouts, keys: key.keys, canEdit: key.canEdit, subjectId: key.subjectId,
  });
  const tasks = count(key.comp.test + key.comp.matching + key.comp.open, 'задание', 'задания', 'заданий');
  const subtitle = (meta?.section ? [meta.kind && GROUP_LABEL[meta.kind], meta.slot, meta.section, tasks] : [key.subject, tasks]).filter(Boolean).join(' · ');

  async function send() {
    if (!pick || sending) return;
    setSending(true);
    try {
      await api('daily_send', { testId, lang, what: pick });
      setPick(null);
      onSent?.(pick === 'key' ? 'Ключ отправлен в чат с ботом' : 'Файл отправлен в чат с ботом');
    } catch (e) { onError(e); } finally { setSending(false); }
  }

  return (
    <>
      <h1>{key.title}</h1>
      <p className="ck-p">{subtitle}</p>
      <button className="tg-btn-primary" onClick={() => onCheck(source(newSessionId()))}>Проверить</button>
      <button className="tg-btn-secondary" style={{ marginTop: 10 }} disabled={sending} onClick={() => setPick(pick === 'test' ? null : 'test')}><Send size={18} aria-hidden="true" />Скачать в Telegram</button>
      <div>
        <button className="ck-text" style={{ paddingLeft: 0 }} disabled={sending} onClick={() => setPick(pick === 'key' ? null : 'key')}><FileKey size={18} aria-hidden="true" />Ключ</button>
        {key.canEdit && <button className="ck-text" onClick={() => onEditKey(source())}><Pencil size={18} aria-hidden="true" />Изменить ключ</button>}
      </div>
      {pick && (
        <section aria-label="Язык файла">
          <h2 className="ck-section">{pick === 'key' ? 'Ключ: на каком языке?' : 'Тест: на каком языке?'}</h2>
          <div className="tg-seg">
            {LANGS.map(([v, l]) => <button key={v} type="button" className={lang === v ? 'on' : ''} onClick={() => setLang(v)}>{l}</button>)}
          </div>
          <div className="ck-pair">
            <button className="tg-btn-secondary" disabled={sending} onClick={() => setPick(null)}>Отмена</button>
            <button className="tg-btn-primary" disabled={sending} onClick={() => void send()}>{sending ? 'Отправляю…' : 'Отправить'}</button>
          </div>
        </section>
      )}
      <h2 className="ck-section">Прошлые проверки{!!sessions?.length && <small>{sessions.length}</small>}</h2>
      {!sessions && <div className="ck-loading" aria-label="Загрузка"><i /></div>}
      {sessions?.length === 0 && <p className="ck-p">Проверок по этому тесту ещё не было.</p>}
      {!!sessions?.length && (
        <div className="ck-list">
          {sessions.map((s) => (
            <button key={s.id} className="ck-item" onClick={() => onOpenSession(s.id)}>
              <span className="tg-grow">{dateTime(s.at)}<span className="ck-sub">{count(s.count, 'работа', 'работы', 'работ')}, средний {num(s.avg)} из {s.max}</span></span>
              <ChevronRight size={18} className="tg-chev" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export interface KeySaveResult { ok: true; keys: Record<number, TicketKey>; rescored: Array<{ id: string; score: number; max: number }> }

/**
 * Правка ключа ежедневного теста (только админы по предмету). Открыт из съёмки (есть src.sessionId) —
 * сервер пересчитывает работы этой съёмки, а перед этим учитель подтверждает пересчёт; с экрана теста — только ключ.
 */
export function DailyKeyEdit({ api, testId, src, done, onDirty, onSaved, onError }: {
  api: Api; testId: string; src?: KeySource; done: Saved[];
  onDirty: (dirty: boolean) => void; onSaved: (variant: number, res: KeySaveResult) => void; onError: (e: unknown) => void;
}) {
  const [c, setC] = useState<CustomKey | null>(() => (src ? { id: testId, name: src.title, comp: src.comp, layouts: src.layouts, keys: src.keys } : null));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (c) return;
    let off = false;
    api<DailyKey>('daily_key', { testId }).then((r) => { if (!off) setC({ id: testId, name: r.title, comp: r.comp, layouts: r.layouts, keys: r.keys }); }).catch((e) => { if (!off) { setFailed(true); onError(e); } });
    return () => { off = true; };
  }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return failed ? null : <div className="ck-loading" aria-label="Загрузка"><i /><i /><i /></div>;
  const sessionId = src?.sessionId;

  async function save(variant: number, key: TicketKey) {
    if (!c) return;
    const n = sessionId ? done.filter((d) => d.ticket === variant).length : 0;
    if (n && !(await confirmDialog(`Пересчитать ${count(n, 'работу', 'работы', 'работ')} этой проверки?`))) return;
    try {
      const res = await api<KeySaveResult>('daily_key_save', { testId, variant, key, ...(sessionId ? { sessionId } : {}) });
      setC({ ...c, keys: res.keys });
      onSaved(variant, res);
    } catch (e) { onError(e); }
  }

  return (
    <div className="ck-withdock">
      <CustomEdit
        c={c}
        mode="daily"
        startVariant={Number(Object.keys(c.keys).sort((a, b) => Number(a) - Number(b))[0]) || 1}
        onDirty={onDirty}
        onSave={save}
      />
    </div>
  );
}
