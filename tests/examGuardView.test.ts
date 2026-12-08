import { describe, it, expect } from 'vitest';
import { offlineView, deviceView, newDeviceNames, deviceToastText, mapAttemptRow, PHONE_ONLY_LABEL, NO_LATE_LABEL, lateToggleLabel, windowNote, attemptDurationMs, fastFinishIds, rowAlerts, rowTone, splitAttention } from '../src/lib/examView';

const NOW = Date.parse('2026-12-08T10:00:00Z');
const ago = (sec: number) => new Date(NOW - sec * 1000).toISOString();
const link = { session_start_at: ago(600), duration_min: 30, closed_at: null, closes_at: new Date(NOW + 3_600_000).toISOString() };
const base = { id: 'a1', student_name: 'Алишер', tg_username: 'ali', tg_name: null, ticket: { ticket_number: 2 }, score: null, max_score: null, finished_at: null };

describe('таблица запуска: графа «Связь»', () => {
  it('сигналы шли без разрывов — пусто', () => {
    expect(offlineView({ offline_count: 0, offline_ms: 0, last_seen_at: ago(5) }, 'running', NOW)).toEqual({ text: '', now: false });
  });
  it('были разрывы — сколько раз и на сколько всего', () => {
    expect(offlineView({ offline_count: 2, offline_ms: 80_000, last_seen_at: ago(5) }, 'running', NOW).text).toBe('2 раза · всего 1 мин 20 с');
  });
  it('билет идёт, а сигнала нет дольше порога — «нет сигнала» со счётом времени', () => {
    const v = offlineView({ offline_count: 1, offline_ms: 60_000, last_seen_at: ago(75) }, 'running', NOW);
    expect(v).toEqual({ text: 'нет сигнала · 1:15 · уже было 1 раз', now: true });
  });
  it('ученик записан как ушедший со страницы — это графа «Уходил», а не «нет сигнала»', () => {
    expect(offlineView({ offline_count: 0, offline_ms: 0, last_seen_at: ago(200), away_since: ago(190) }, 'running', NOW)).toEqual({ text: '', now: false });
  });
  it('сданный билет: только итог, «нет сигнала» не показывается', () => {
    expect(offlineView({ offline_count: 1, offline_ms: 50_000, last_seen_at: ago(900) }, 'finished', NOW)).toEqual({ text: '1 раз · всего 50 с', now: false });
  });
  it('страница ещё ни разу не подала сигнал (старая версия страницы) — пусто', () => {
    expect(offlineView({ offline_count: 0, offline_ms: 0, last_seen_at: null }, 'running', NOW)).toEqual({ text: '', now: false });
  });
});

describe('таблица запуска: графа «Устройство»', () => {
  it('телефон без попыток с другого устройства — пусто', () => {
    expect(deviceView({ platform: 'android', device_conflicts: 0 })).toBe('');
    expect(deviceView({ platform: 'ios' })).toBe('');
    expect(deviceView({})).toBe('');
  });
  it('не телефон — «с компьютера»', () => {
    expect(deviceView({ platform: 'tdesktop' })).toBe('с компьютера');
    expect(deviceView({ platform: 'weba' })).toBe('с компьютера');
  });
  it('билет пытались открыть с другого устройства — сколько раз', () => {
    expect(deviceView({ platform: 'android', device_conflicts: 3 })).toBe('другое устройство: 3 раза');
    expect(deviceView({ platform: 'macos', device_conflicts: 1 })).toBe('с компьютера · другое устройство: 1 раз');
  });
  it('предупреждение — когда счётчик вырос; первый опрос только запоминает', () => {
    const rows = [{ id: 'a1', student_name: 'Алишер', device_conflicts: 2 }, { id: 'a2', student_name: 'Фарзона', device_conflicts: 0 }];
    expect(newDeviceNames(null, rows)).toEqual([]);
    expect(newDeviceNames(new Map([['a1', 1], ['a2', 0]]), rows)).toEqual(['Алишер']);
    expect(newDeviceNames(new Map([['a1', 2]]), rows)).toEqual([]);
    expect(deviceToastText(['Алишер'])).toBe('Билет пытались открыть с другого устройства: Алишер');
  });
});

describe('строка таблицы запуска', () => {
  it('графы «Связь» и «Устройство» и кнопка «Разрешить другое устройство» — пока билет идёт и была попытка с другого устройства', () => {
    const r = mapAttemptRow({ ...base, platform: 'tdesktop', device_conflicts: 1, offline_count: 1, offline_ms: 50_000, last_seen_at: ago(3) }, NOW, link);
    expect(r.device).toBe('с компьютера · другое устройство: 1 раз');
    expect(r.offline).toBe('1 раз · всего 50 с');
    expect(r.offlineNow).toBe(false);
    expect(r.canResetDevice).toBe(true);
  });
  it('без попыток с другого устройства и у сданного билета кнопки нет', () => {
    expect(mapAttemptRow({ ...base, platform: 'android', device_conflicts: 0 }, NOW, link).canResetDevice).toBe(false);
    expect(mapAttemptRow({ ...base, finished_at: ago(60), score: 5, max_score: 10, device_conflicts: 2 }, NOW, link).canResetDevice).toBe(false);
  });
});

describe('галочки защиты в зале ожидания', () => {
  it('подписи', () => {
    expect(PHONE_ONLY_LABEL).toBe('Только с телефона');
    expect(NO_LATE_LABEL).toBe('После начала не пускать');
  });
  it('кнопка в таблице переключает вход опоздавших', () => {
    expect(lateToggleLabel(true)).toBe('Впускать опоздавших');
    expect(lateToggleLabel(false)).toBe('Закрыть вход опоздавшим');
  });
});

describe('таблица запуска: окно Telegram у ученика', () => {
  // Телефон 384×854 точек, Telegram в полном экране
  const full = { w: 384, h: 854, sw: 384, sh: 854, dpr: 2.81, a: 0, fs: 1, s: 0, mw: 384, mh: 854 };

  it('окно во весь экран — пусто', () => {
    expect(windowNote(full, 'android')).toBe('');
    expect(windowNote({ ...full, sw: 390, sh: 844, w: 390, h: 844 }, 'ios')).toBe('');
  });
  it('страница сама заметила, что окно стало меньше, чем было, — «окно уменьшено»', () => {
    expect(windowNote({ ...full, w: 270, h: 500, s: 1 }, 'android')).toBe('окно уменьшено');
  });
  it('окно уже экрана (его уменьшили ещё до входа, сравнить странице было не с чем) — доля ширины', () => {
    expect(windowNote({ ...full, w: 270, h: 800, mw: 270, mh: 800 }, 'android')).toBe('окно меньше экрана: ширина 70%');
  });
  it('экран пополам — доля высоты', () => {
    expect(windowNote({ ...full, h: 380, mh: 380 }, 'android')).toBe('окно меньше экрана: высота 44%');
  });
  it('и уже, и ниже — обе доли', () => {
    expect(windowNote({ ...full, w: 300, h: 500, mw: 300, mh: 500 }, 'android')).toBe('окно меньше экрана: ширина 78%, высота 59%');
  });
  it('Telegram без полного экрана (шапка, строка состояния, кнопки телефона) — не отметка', () => {
    expect(windowNote({ ...full, h: 700, fs: 0 }, 'android')).toBe('');
  });
  it('телефон лежит горизонтально: ширина окна сравнивается с длинной стороной экрана', () => {
    expect(windowNote({ ...full, w: 854, h: 330, sw: 854, sh: 384, a: 90 }, 'android')).toBe('');
    expect(windowNote({ ...full, w: 844, h: 340, sw: 390, sh: 844, a: 270 }, 'ios')).toBe(''); // iPhone всегда сообщает экран «стоя»
    expect(windowNote({ ...full, w: 420, h: 330, sw: 854, sh: 384, a: 90 }, 'android')).toBe('окно меньше экрана: ширина 49%');
  });
  it('поворот неизвестен — ориентация по форме окна', () => {
    expect(windowNote({ ...full, a: -1 }, 'android')).toBe('');
    expect(windowNote({ ...full, w: 854, h: 330, a: -1 }, 'android')).toBe('');
  });
  it('окно «больше экрана» — телефон сообщает экран в других единицах, такому замеру не верим', () => {
    expect(windowNote({ ...full, sw: 320, sh: 700 }, 'android')).toBe('');
    expect(windowNote({ ...full, w: 270, sw: 1080, sh: 2400 }, 'android')).toBe(''); // экран в «железных» точках — это не телефон по размеру
  });
  it('планшет, раскрытый складной телефон, компьютер — пусто: правило только для телефона', () => {
    expect(windowNote({ ...full, w: 500, h: 600, sw: 800, sh: 1280 }, 'android')).toBe('');
    expect(windowNote({ ...full, w: 270, h: 500 }, 'tdesktop')).toBe('');
    expect(windowNote({ ...full, w: 270, h: 500 }, null)).toBe('');
  });
  it('замера нет или в нём мусор — пусто', () => {
    expect(windowNote(null, 'android')).toBe('');
    expect(windowNote(undefined, 'android')).toBe('');
    expect(windowNote({}, 'android')).toBe('');
    expect(windowNote({ w: 270, h: 500 }, 'android')).toBe('');
    expect(windowNote('270x500' as never, 'android')).toBe('');
  });
});

describe('строка таблицы запуска: окно Telegram', () => {
  const small = { w: 270, h: 500, sw: 384, sh: 854, dpr: 2.81, a: 0, fs: 0, s: 1, mw: 384, mh: 854 };
  it('билет идёт, окно уменьшено — отметка в графе «Устройство» и кнопка «Сбросить замер»', () => {
    const r = mapAttemptRow({ ...base, platform: 'android', client_info: small }, NOW, link);
    expect(r.device).toBe('окно уменьшено');
    expect(r.canResetWindow).toBe(true);
  });
  it('отметка об окне стоит рядом с остальными замечаниями об устройстве', () => {
    const r = mapAttemptRow({ ...base, platform: 'android', device_conflicts: 2, client_info: { ...small, s: 0 } }, NOW, link);
    expect(r.device).toBe('другое устройство: 2 раза · окно меньше экрана: ширина 70%, высота 59%');
    expect(r.canResetWindow).toBe(false);
  });
  it('билет сдан — отметка остаётся (в каком окне сдавал), кнопки нет', () => {
    const r = mapAttemptRow({ ...base, platform: 'android', client_info: small, finished_at: ago(60), score: 5, max_score: 10 }, NOW, link);
    expect(r.device).toBe('окно уменьшено');
    expect(r.canResetWindow).toBe(false);
  });
  it('замера нет (прежняя версия страницы) — как раньше', () => {
    const r = mapAttemptRow({ ...base, platform: 'android' }, NOW, link);
    expect(r.device).toBe('');
    expect(r.canResetWindow).toBe(false);
  });
});

describe('таблица запуска: время на билет и слишком быстрая сдача', () => {
  const START = ago(1800); // сессия началась 30 минут назад
  const done = (id: string, minutes: number, score: number, extra: Record<string, unknown> = {}) => ({
    ...base, id, started_at: ago(3600), finished_at: new Date(Date.parse(START) + minutes * 60_000).toISOString(), score, max_score: 20, ...extra,
  });

  it('время считается от начала сессии: в зал ожидания ученик вошёл раньше', () => {
    expect(attemptDurationMs(done('a', 12, 15), START)).toBe(12 * 60_000);
  });
  it('опоздавший: от его входа', () => {
    const late = { ...done('a', 12, 15), started_at: new Date(Date.parse(START) + 5 * 60_000).toISOString() };
    expect(attemptDurationMs(late, START)).toBe(7 * 60_000);
  });
  it('не сдан, сессия не начата или закрыт до начала — времени нет', () => {
    expect(attemptDurationMs({ ...base, started_at: ago(900), finished_at: null }, START)).toBeNull();
    expect(attemptDurationMs(done('a', 12, 15), null)).toBeNull();
    expect(attemptDurationMs({ ...base, started_at: ago(3600), finished_at: ago(2000) }, START)).toBeNull();
  });

  const klass = [done('a', 20, 12), done('b', 22, 15), done('c', 25, 9), done('d', 18, 16)];
  it('сдал вдвое быстрее обычного для класса и набрал не меньше половины баллов — «быстро»', () => {
    expect([...fastFinishIds([...klass, done('x', 6, 18)], START)]).toEqual(['x']);
  });
  it('быстро, но баллов мало — не отметка: сдал наугад или сдался', () => {
    expect(fastFinishIds([...klass, done('x', 6, 5)], START).size).toBe(0);
  });
  it('чуть быстрее остальных — не отметка', () => {
    expect(fastFinishIds([...klass, done('x', 12, 18)], START).size).toBe(0);
  });
  it('сдавших меньше четырёх — сравнивать не с чем', () => {
    expect(fastFinishIds([done('a', 20, 12), done('b', 22, 15), done('x', 3, 20)], START).size).toBe(0);
  });
  it('билет закрыло правило о выходах — это не сдача: ни в отметку, ни в «обычное время» не идёт', () => {
    const closed = (id: string) => done(id, 2, 14, { away_closed_at: ago(100) });
    expect(fastFinishIds([...klass, closed('x')], START).size).toBe(0);
    // три закрытых за 2 минуты не делают «обычным» временем 2 минуты
    expect([...fastFinishIds([...klass, closed('p'), closed('q'), closed('r'), done('x', 6, 18)], START)]).toEqual(['x']);
  });
  it('без баллов (ещё не подсчитаны) — не отметка', () => {
    expect(fastFinishIds([...klass, done('x', 6, 18, { score: null, max_score: null })], START).size).toBe(0);
  });

  it('в строке таблицы: «за 6 мин» и признак «быстро»', () => {
    const all = [...klass, done('x', 6, 18)];
    const lnk = { ...link, session_start_at: START };
    const fast = fastFinishIds(all, START);
    const x = mapAttemptRow(all[4], NOW, lnk, fast);
    expect(x.took).toBe('за 6 мин');
    expect(x.fast).toBe(true);
    const a = mapAttemptRow(all[0], NOW, lnk, fast);
    expect(a.took).toBe('за 20 мин');
    expect(a.fast).toBe(false);
  });
  it('идущий билет — времени на билет ещё нет', () => {
    const r = mapAttemptRow({ ...base, started_at: ago(600) }, NOW, link);
    expect(r.took).toBe('');
    expect(r.fast).toBe(false);
  });
});

describe('таблица запуска на телефоне: карточка ученика', () => {
  const calm = { away: '', awayNow: false, copy: '', offline: '', offlineNow: false, device: '' };

  it('замечаний нет — в карточке только имя и состояние, пустые графы не показываются', () => {
    expect(rowAlerts(calm)).toEqual([]);
    expect(rowTone(calm)).toBe('calm');
  });
  it('показывается только то, что есть, в порядке граф таблицы', () => {
    const r = { ...calm, away: '2 раза · всего 14 с', copy: '1 раз', device: 'окно меньше экрана: ширина 70%' };
    expect(rowAlerts(r)).toEqual([
      { key: 'away', label: 'Уходил', text: '2 раза · всего 14 с', now: false },
      { key: 'copy', label: 'Копировал', text: '1 раз', now: false },
      { key: 'device', label: 'Устройство', text: 'окно меньше экрана: ширина 70%', now: false },
    ]);
    expect(rowTone(r)).toBe('note');
  });
  it('ученик не на странице или пропал сигнал прямо сейчас — замечание и карточка выделены', () => {
    const away = { ...calm, away: 'не на странице · 0:14', awayNow: true };
    expect(rowAlerts(away)).toEqual([{ key: 'away', label: 'Уходил', text: 'не на странице · 0:14', now: true }]);
    expect(rowTone(away)).toBe('now');
    const lost = { ...calm, offline: 'нет сигнала · 1:15', offlineNow: true, copy: '1 раз' };
    expect(rowAlerts(lost).map((a) => [a.key, a.now])).toEqual([['copy', false], ['offline', true]]);
    expect(rowTone(lost)).toBe('now');
  });
  it('слишком быстрая сдача — карточка отмечена, хотя замечаний по графам нет', () => {
    expect(rowAlerts({ ...calm, fast: true })).toEqual([]);
    expect(rowTone({ ...calm, fast: true })).toBe('note');
    expect(rowTone({ ...calm, fast: false })).toBe('calm');
  });
});

describe('таблица запуска на телефоне: кто требует внимания, идёт первым', () => {
  const row = (id: string, awayNow = false, offlineNow = false) => ({ id, awayNow, offlineNow });
  it('ушедшие со страницы и пропавшие со связи — отдельной группой сверху, остальные в прежнем порядке', () => {
    const rows = [row('a'), row('b', true), row('c'), row('d', false, true), row('e')];
    const { now, rest } = splitAttention(rows);
    expect(now.map((r) => r.id)).toEqual(['b', 'd']);
    expect(rest.map((r) => r.id)).toEqual(['a', 'c', 'e']);
  });
  it('все на месте — группы нет', () => {
    const rows = [row('a'), row('b')];
    expect(splitAttention(rows)).toEqual({ now: [], rest: rows });
  });
});
