import { describe, it, expect } from 'vitest';
import { offlineView, deviceView, newDeviceNames, deviceToastText, mapAttemptRow, PHONE_ONLY_LABEL, NO_LATE_LABEL, lateToggleLabel } from '../src/lib/examView';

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
